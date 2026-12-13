// Unit tests for one youtube-upload run (0032): claim, advance, stop on quota, R2 cleanup. Fakes only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runOnce, toJob } from './runner.ts'
import { QuotaError } from './worker.ts'

const AQS = 'UCaqsAQSaqsAQSaqsAQSaqs1'
const SESSION = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=s1'
const COURSE = '11111111-1111-4111-8111-111111111111'
const row = (n, extra = {}) => ({
  job_id: `job-${n}`, submission_id: `2222222${n}-2222-4222-8222-222222222222`, state: 'queued', session_uri: null, bytes_sent: 0,
  youtube_id: null, attempts: 0, r2_key: `videos/${COURSE}/2222222${n}-2222-4222-8222-222222222222/v2`, bytes_total: 20, content_type: 'video/mp4',
  title: `Lecture ${n}`, ...extra,
})

function harness({ jobs = [row(1)], status = { channelId: AQS, privacyStatus: 'unlisted', uploadStatus: 'processed', processing: 'succeeded' }, cleanup = [], quota = false } = {}) {
  const log = []
  let t = 0
  const queue = [...jobs]
  return {
    log,
    deps: {
      worker: 'w-test', now: () => (t += 10), budgetMs: 10_000, maxJobs: 3, chunkBytes: 256 * 1024, aqsChannelId: AQS,
      db: {
        claim: async () => queue.shift() ?? null,
        saveProgress: async (...a) => log.push(['progress', a[2], a[3] ? 'session' : null, a[4], a[5]]),
        recordReady: async (...a) => log.push(['ready', a[2], a[4]]),
        recordFailure: async (...a) => log.push(['failure', a[2], a[3]]),
        markR2Deleted: async (j) => log.push(['r2-deleted', j]),
        cleanupBatch: async () => cleanup,
        markCleaned: async (s) => log.push(['cleaned', s]),
      },
      r2: { read: async (k, s, e) => new Uint8Array(e - s + 1), remove: async (k) => log.push(['remove', k]) },
      youtube: {
        findByMarker: async () => null,
        createSession: async () => { if (quota) throw new QuotaError('quotaExceeded'); return SESSION },
        queryOffset: async () => ({ kind: 'incomplete', received: 0 }),
        putChunk: async () => ({ kind: 'complete', videoId: 'abcdefghijk' }),
        status: async () => status,
      },
    },
  }
}

test('the version in the marker comes from the database key, and a bad key is never used', () => {
  assert.equal(toJob(row(1)).version, 2)
  assert.throws(() => toJob(row(1, { r2_key: 'videos/../x/v1' })))
})

test('a queued job is uploaded, confirmed, recorded ready, and only then its R2 copy is deleted', async () => {
  const h = harness()
  const s = await runOnce(h.deps)
  assert.deepEqual(s.jobs, [{ outcome: 'ready' }])
  const kinds = h.log.map((l) => l[0])
  assert.ok(kinds.indexOf('ready') < kinds.indexOf('remove') && kinds.indexOf('remove') < kinds.indexOf('r2-deleted'), kinds.join(','))
  assert.deepEqual(h.log.find((l) => l[0] === 'progress' && l[1] === 'processing'), ['progress', 'processing', null, 20, 'abcdefghijk'],
    'the session address is never saved with the processing state')
})

test('a video that is not Unlisted fails the job and keeps the R2 copy', async () => {
  const h = harness({ status: { channelId: AQS, privacyStatus: 'private', uploadStatus: 'processed', processing: 'succeeded' } })
  const s = await runOnce(h.deps)
  assert.equal(s.jobs[0].outcome, 'failed')
  assert.equal(s.jobs[0].retryable, false)
  assert.match(s.jobs[0].reason, /private, not unlisted/)
  assert.ok(!h.log.some((l) => l[0] === 'remove' || l[0] === 'r2-deleted'), 'nothing was deleted')
})

test('the daily YouTube limit stops the run; later jobs are not touched', async () => {
  const h = harness({ jobs: [row(1), row(2)], quota: true })
  const s = await runOnce(h.deps)
  assert.equal(s.jobs.length, 1)
  assert.match(s.stopped, /daily upload limit/)
})

test('R2 files the database lists as due are deleted and recorded; nothing else is', async () => {
  const due = [{ submission_id: 'sub-x', r2_key: `videos/${COURSE}/33333333-3333-4333-8333-333333333333/v1`, reason: 'rejected' }]
  const h = harness({ jobs: [], cleanup: due })
  const s = await runOnce(h.deps)
  assert.equal(s.cleaned, 1)
  assert.deepEqual(h.log, [['remove', due[0].r2_key], ['cleaned', 'sub-x']])
})

test('the summary never carries a session address or an object key', async () => {
  const text = JSON.stringify(await runOnce(harness().deps))
  assert.ok(!text.includes('googleapis') && !text.includes('videos/'), text)
})

test('with no usable channel connection (no jobs claimed), due R2 files are still cleaned up', async () => {
  const due = [{ submission_id: 'sub-y', r2_key: `videos/${COURSE}/44444444-4444-4444-8444-444444444444/v1`, reason: 'withdrawn' }]
  const h = harness({ jobs: [row(1)], cleanup: due })
  const s = await runOnce({ ...h.deps, maxJobs: 0 })
  assert.deepEqual(s.jobs, [], 'no job was claimed')
  assert.equal(s.cleaned, 1)
  assert.ok(!h.log.some((l) => l[0] === 'progress' || l[0] === 'ready'))
})
