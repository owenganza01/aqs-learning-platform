// Unit tests for the youtube-upload worker (DRAFT for 0032). Fake R2, fake YouTube, fake database; no network.
// Run: node --experimental-strip-types --test supabase/functions/youtube-upload/worker.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AuthError, CHUNK_UNIT, cleanReason, DEFAULT_CHUNK_BYTES, marker, PermanentError, QuotaError, runJob, TransientError } from './worker.ts'

const MB = 1024 * 1024
const CHANNEL = 'UC_AQS_CHANNEL_ID_000000'

function world({ size = 20 * MB, chunk = DEFAULT_CHUNK_BYTES, budgetMs = 1e9 } = {}) {
  let clock = 0
  const r2 = new Map([['videos/k', size]])
  const yt = { sessions: new Map(), videos: new Map(), created: 0, chunks: [], failChunkAt: null, quotaAt: null, authAt: null, expireAfter: null }
  const db = { progress: [], failures: [], ready: [], deleted: 0 }
  const job = { id: 'job-1', submissionId: '22222222-2222-4222-8222-222222222222', version: 1, r2Key: 'videos/k', bytesTotal: size, contentType: 'video/mp4',
    title: 'ZZ lesson video', state: 'queued', sessionUri: null, bytesSent: 0, youtubeId: null, attempts: 0, r2Deleted: false }
  const apply = (patch) => Object.assign(job, patch)
  const deps = {
    now: () => clock,
    budgetMs,
    chunkBytes: chunk,
    aqsChannelId: CHANNEL,
    r2: {
      read: async (key, start, end) => {
        if (!r2.has(key)) throw new Error('missing object')
        clock += 1000
        return new Uint8Array(end - start + 1)
      },
      remove: async (key) => { r2.delete(key); db.deleted++ },
    },
    youtube: {
      findByMarker: async (m) => [...yt.videos.values()].filter((v) => v.marker === m).map((v) => v.id).reverse(), // newest first
      createSession: async (meta) => {
        yt.created++
        const uri = `session-${yt.created}`
        yt.sessions.set(uri, { received: 0, total: meta.bytesTotal, marker: meta.description.split('\n').pop(), alive: true })
        return uri
      },
      queryOffset: async (uri) => {
        const s = yt.sessions.get(uri)
        if (!s || !s.alive) return { kind: 'expired' }
        if (s.videoId) return { kind: 'complete', videoId: s.videoId }
        return { kind: 'incomplete', received: s.received }
      },
      putChunk: async (uri, bytes, start, total) => {
        const n = yt.chunks.length
        if (yt.quotaAt === n) { yt.quotaAt = null; throw new QuotaError('quota') }
        if (yt.authAt === n) { yt.authAt = null; throw new AuthError('auth') }
        const s = yt.sessions.get(uri)
        if (!s || !s.alive) return { kind: 'expired' }
        assert.equal(start, s.received, 'never re-sends or skips bytes')
        if (start + bytes.length < total) assert.equal(bytes.length % CHUNK_UNIT, 0, 'chunks are multiples of 256 KiB')
        yt.chunks.push({ uri, start, len: bytes.length })
        if (yt.failChunkAt === n) { yt.failChunkAt = null; s.received = start + bytes.length; throw new TransientError('connection reset after the server stored the chunk') }
        s.received = start + bytes.length
        if (yt.expireAfter !== null && yt.chunks.length >= yt.expireAfter) { s.alive = false; yt.expireAfter = null }
        if (s.received === total) {
          const id = `vid${String(yt.videos.size + 1).padStart(8, '0')}`
          s.videoId = id
          yt.videos.set(id, { id, marker: s.marker, processing: 'processing', privacy: 'unlisted', channel: CHANNEL })
          return { kind: 'complete', videoId: id }
        }
        return { kind: 'incomplete', received: s.received }
      },
      status: async (id) => {
        const v = yt.videos.get(id)
        return v ? { channelId: v.channel, privacyStatus: v.privacy, uploadStatus: v.processing === 'succeeded' ? 'processed' : 'uploaded', processing: v.processing } : null
      },
    },
    db: {
      saveProgress: async (_id, patch) => { db.progress.push(patch); apply(patch) },
      recordReady: async (_id, videoId) => { db.ready.push(videoId); apply({ state: 'ready', youtubeId: videoId }) },
      recordFailure: async (_id, f) => { db.failures.push(f); apply({ attempts: job.attempts + 1, ...(f.retryable ? {} : { state: 'failed' }) }) },
      markR2Deleted: async () => apply({ r2Deleted: true }),
    },
  }
  return { job, deps, yt, db, r2, finishProcessing: (patch = {}) => { for (const v of yt.videos.values()) Object.assign(v, { processing: 'succeeded', ...patch }) } }
}

test('happy path: uploaded as Unlisted, then ready; R2 deleted only after processing succeeded', async () => {
  const w = world()
  assert.deepEqual(await runJob(w.job, w.deps), { kind: 'processing', videoId: 'vid00000001' })
  assert.equal(w.r2.size, 1, 'R2 file kept while YouTube is processing')
  assert.deepEqual(await runJob(w.job, w.deps), { kind: 'processing', videoId: 'vid00000001' })
  assert.equal(w.r2.size, 1)
  w.finishProcessing()
  assert.deepEqual(await runJob(w.job, w.deps), { kind: 'ready', videoId: 'vid00000001' })
  assert.equal(w.r2.size, 0); assert.equal(w.db.deleted, 1); assert.equal(w.job.r2Deleted, true)
  assert.deepEqual(w.db.ready, ['vid00000001'])
  assert.equal(w.yt.created, 1)
})

test('interrupted upload: the run fails mid-file, the next run resumes from YouTube\'s byte count, no byte is sent twice', async () => {
  const w = world({ size: 40 * MB })
  w.yt.failChunkAt = 2
  const first = await runJob(w.job, w.deps)
  assert.equal(first.kind, 'failed'); assert.equal(first.retryable, true)
  assert.equal(w.db.failures[0].retryAfterMinutes, 1, 'back-off starts at 1 minute')
  assert.equal(w.r2.size, 1, 'R2 file kept after a failure')
  const second = await runJob(w.job, w.deps)
  assert.equal(second.kind, 'processing')
  assert.equal(w.yt.created, 1, 'the same session is resumed')
  const sent = w.yt.chunks.reduce((n, c) => n + c.len, 0)
  assert.equal(sent, 40 * MB, 'exactly the file size was sent')
})

test('large file (500 MB): uploaded across several runs within the time budget, progress saved after every chunk', async () => {
  const w = world({ size: 500 * MB, budgetMs: 20_000 })
  let runs = 0
  let outcome
  do { outcome = await runJob(w.job, w.deps); runs++ } while (outcome.kind === 'progress' && runs < 100)
  assert.equal(outcome.kind, 'processing')
  assert.ok(runs > 1, `needed several runs (${runs})`)
  assert.equal(w.yt.chunks.reduce((n, c) => n + c.len, 0), 500 * MB)
  assert.equal(w.yt.chunks.length, Math.ceil((500 * MB) / DEFAULT_CHUNK_BYTES))
  assert.equal(w.yt.created, 1)
})

test('duplicate prevention: after a lost session the existing video is adopted, not uploaded again', async () => {
  const w = world()
  await runJob(w.job, w.deps) // uploaded; video exists with the marker
  // Simulate a crash before the result was saved: the job still looks like it is uploading, and YouTube forgot the session.
  Object.assign(w.job, { state: 'uploading', youtubeId: null })
  for (const s of w.yt.sessions.values()) s.alive = false
  const r = await runJob(w.job, w.deps)
  assert.deepEqual(r, { kind: 'processing', videoId: 'vid00000001' })
  assert.equal(w.yt.created, 1, 'no second upload session'); assert.equal(w.yt.videos.size, 1, 'no duplicate video')
  assert.equal([...w.yt.videos.values()][0].marker, marker(w.job))
})

test('duplicate prevention: a crash after the last chunk is completed from the session, not re-uploaded', async () => {
  const w = world()
  await runJob(w.job, w.deps)
  Object.assign(w.job, { state: 'uploading', youtubeId: null }) // result never saved; session still alive
  assert.deepEqual(await runJob(w.job, w.deps), { kind: 'processing', videoId: 'vid00000001' })
  assert.equal(w.yt.videos.size, 1)
})

test('expired session mid-upload with no video yet: a new session starts from byte 0', async () => {
  const w = world({ size: 24 * MB })
  w.yt.expireAfter = 1
  assert.equal((await runJob(w.job, w.deps)).kind, 'processing')
  assert.equal(w.yt.created, 2); assert.equal(w.yt.videos.size, 1)
})

test('quota and channel sign-in problems stop the run, keep R2, and say when to retry', async () => {
  const q = world(); q.yt.quotaAt = 0
  const r = await runJob(q.job, q.deps)
  assert.deepEqual([r.kind, r.retryable, r.stopRun], ['failed', true, true])
  assert.equal(q.db.failures[0].retryAfterMinutes, 24 * 60); assert.equal(q.r2.size, 1)
  const a = world(); a.yt.authAt = 0
  const ra = await runJob(a.job, a.deps)
  assert.equal(ra.stopRun, true); assert.match(ra.reason, /Platform Admin/); assert.equal(a.r2.size, 1)
})

test('cleanup is refused unless the video is processed, Unlisted and on the AQS channel', async () => {
  for (const [patch, why] of [[{ processing: 'failed' }, /processing failed/], [{ privacy: 'public' }, /public, not unlisted/], [{ channel: 'UC_OTHER' }, /not on the AQS channel/]]) {
    const w = world()
    await runJob(w.job, w.deps)
    w.finishProcessing(patch)
    const r = await runJob(w.job, w.deps)
    assert.equal(r.kind, 'failed'); assert.equal(r.retryable, false); assert.match(r.reason, why)
    assert.equal(w.r2.size, 1, 'R2 file kept so the upload can be retried'); assert.equal(w.db.deleted, 0); assert.deepEqual(w.db.ready, [])
  }
})

test('cleanup is idempotent: a ready job whose R2 file is already gone is not deleted twice', async () => {
  const w = world()
  await runJob(w.job, w.deps); w.finishProcessing(); await runJob(w.job, w.deps)
  assert.equal(w.db.deleted, 1)
  assert.deepEqual(await runJob(w.job, w.deps), { kind: 'cleaned' })
  assert.equal(w.db.deleted, 1)
  // A ready job whose deletion failed earlier is cleaned on the next run.
  const v = world(); await runJob(v.job, v.deps); v.finishProcessing()
  v.deps.r2.remove = async () => { throw new TransientError('R2 unavailable') }
  const r = await runJob(v.job, v.deps)
  assert.equal(r.kind, 'failed'); assert.equal(v.job.state, 'ready'); assert.equal(v.job.r2Deleted, false)
  v.deps.r2.remove = async (key) => { v.r2.delete(key); v.db.deleted++ }
  assert.deepEqual(await runJob(v.job, v.deps), { kind: 'cleaned' }); assert.equal(v.r2.size, 0)
})

test('a failed job is never retried or cleaned automatically', async () => {
  const w = world()
  w.job.state = 'failed'
  const r = await runJob(w.job, w.deps)
  assert.equal(r.kind, 'failed'); assert.equal(w.yt.created, 0); assert.equal(w.r2.size, 1)
})

test('error text never carries the session address or a token', async () => {
  const dirty = 'bad request at https://www.googleapis.com/upload/youtube/v3/videos?upload_id=SECRETSESSION with ya29AbCdEfGhIjKlMnOpQrStUvWxYz0123456789\nline two'
  const clean = cleanReason(dirty)
  assert.ok(!/googleapis|SECRETSESSION|ya29/.test(clean), clean)
  assert.ok(!clean.includes('\n'))
  const w = world()
  w.deps.youtube.createSession = async () => { throw new PermanentError(dirty) }
  const r = await runJob(w.job, w.deps)
  assert.equal(r.kind, 'failed'); assert.ok(!/googleapis|SECRETSESSION/.test(w.db.failures[0].reason))
})

test('retry after YouTube failed the video: the failed copy is not adopted again, a fresh one is uploaded once', async () => {
  const w = world()
  await runJob(w.job, w.deps) // uploaded; YouTube then fails processing
  w.finishProcessing({ processing: 'failed' })
  const failed = await runJob(w.job, w.deps)
  assert.equal(failed.kind, 'failed'); assert.equal(failed.retryable, false)
  // A Platform Admin retries: the database requeues the job from scratch.
  Object.assign(w.job, { state: 'queued', sessionUri: null, bytesSent: 0, youtubeId: null, attempts: 0 })
  const again = await runJob(w.job, w.deps)
  assert.equal(again.kind, 'processing'); assert.equal(again.videoId, 'vid00000002')
  assert.equal(w.yt.created, 2, 'one new upload')
  // A crash after the second upload: the good copy is adopted, never a third upload.
  Object.assign(w.job, { state: 'uploading', youtubeId: null, sessionUri: null })
  const resumed = await runJob(w.job, w.deps)
  assert.equal(resumed.videoId, 'vid00000002'); assert.equal(w.yt.created, 2)
  assert.equal(w.r2.size, 1, 'the R2 file is still kept')
})
