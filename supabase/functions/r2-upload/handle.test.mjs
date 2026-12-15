// Unit tests for the r2-upload handler (0032). Fake database and R2; no network.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle } from './handle.ts'
import { UPLOAD_PART_BYTES } from '../_shared/r2.ts'

const COURSE = '11111111-1111-4111-8111-111111111111'
const MINE = '22222222-2222-4222-8222-222222222222'
const OTHER_ORG = '33333333-3333-4333-8333-333333333333'
const KEY = `videos/${COURSE}/${MINE}/v1`

function deps({ bytes = 95 * 1024 * 1024, stored = bytes, markError = null } = {}) {
  const calls = []
  return {
    calls,
    db: {
      // The database answers as the signed-in person: only MINE is theirs.
      uploadTarget: async (id) => (id === MINE ? { data: { r2Key: KEY, bytesTotal: bytes, contentType: 'video/mp4' }, error: null } : { data: null, error: { code: '42501', message: 'AQS: not permitted' } }),
      markUploaded: async (id, size) => { calls.push(['mark', id, size]); return { error: markError } },
      previewTarget: async (id) => (id === MINE ? { data: KEY, error: null } : { data: null, error: { code: '42501', message: 'AQS: not permitted' } }),
    },
    r2: {
      createMultipart: async (key) => { calls.push(['create', key]); return 'upload-123' },
      presignPart: async (key, uploadId, n) => { calls.push(['part', key, n]); return `https://acct.r2.cloudflarestorage.com/b/${key}?partNumber=${n}` },
      complete: async (key, uploadId, parts) => { calls.push(['complete', key, parts.length]) },
      abort: async (key) => { calls.push(['abort', key]) },
      size: async (key) => { calls.push(['size', key]); return stored },
      presignPreview: async (key) => { calls.push(['preview', key]); return `https://acct.r2.cloudflarestorage.com/b/${key}?X-Amz-Expires=900` },
    },
  }
}

test('start: the key comes from the database, never from the request', async () => {
  const d = deps()
  const r = await handle({ action: 'start', submission_id: MINE, key: 'videos/evil/other/v1', bucket: 'other' }, d)
  assert.equal(r.upload_id, 'upload-123'); assert.equal(r.part_size, UPLOAD_PART_BYTES); assert.equal(r.part_count, 10)
  assert.equal(r.parts.length, 10)
  assert.ok(d.calls.every((c) => c[1] === KEY), 'every R2 call used the database key')
})

test('another organisation’s submission, or an unknown one, gets the same refusal and touches nothing in R2', async () => {
  for (const id of [OTHER_ORG, '44444444-4444-4444-8444-444444444444']) {
    const d = deps()
    await assert.rejects(() => handle({ action: 'start', submission_id: id }, d), (e) => e.status === 403 && /permission/.test(e.message))
    await assert.rejects(() => handle({ action: 'preview', submission_id: id }, d), (e) => e.status === 403)
    assert.equal(d.calls.length, 0)
  }
})

test('parts: only part numbers that exist for this file, at most 50 per call, no repeats', async () => {
  const d = deps({ bytes: 500 * 1024 * 1024 })
  const r = await handle({ action: 'parts', submission_id: MINE, upload_id: 'upload-123', part_numbers: [11, 12, 50] }, d)
  assert.deepEqual(r.parts.map((p) => p.n), [11, 12, 50])
  for (const bad of [[0], [51], [1.5], [3, 3], Array.from({ length: 51 }, (_, i) => i + 1), []]) {
    await assert.rejects(() => handle({ action: 'parts', submission_id: MINE, upload_id: 'upload-123', part_numbers: bad }, d), (e) => e.status === 400, JSON.stringify(bad))
  }
})

test('an interrupted browser upload resumes: new links for the missing parts of the same upload', async () => {
  const d = deps({ bytes: 300 * 1024 * 1024 })
  const first = await handle({ action: 'start', submission_id: MINE }, d)
  assert.equal(first.part_count, 30)
  // the browser sent parts 1-10, lost its links, and asks for the rest of the same upload id
  const more = await handle({ action: 'parts', submission_id: MINE, upload_id: first.upload_id, part_numbers: [11, 12, 13] }, d)
  assert.equal(more.parts.length, 3)
  assert.equal(d.calls.filter((c) => c[0] === 'create').length, 1, 'no second multipart upload was started')
})

test('complete: every part, in order, with a plausible ETag; otherwise nothing is completed', async () => {
  const d = deps({ bytes: 25 * 1024 * 1024 })
  const good = [1, 2, 3].map((n) => ({ n, etag: `"etag${n}"` }))
  assert.deepEqual(await handle({ action: 'complete', submission_id: MINE, upload_id: 'upload-123', parts: good }, d), { ok: true })
  for (const bad of [good.slice(0, 2), [good[1], good[0], good[2]], [{ n: 1, etag: 'x y' }, good[1], good[2]]]) {
    await assert.rejects(() => handle({ action: 'complete', submission_id: MINE, upload_id: 'upload-123', parts: bad }, d), (e) => e.status === 400)
  }
  assert.equal(d.calls.filter((c) => c[0] === 'complete').length, 1)
})

test('abort and preview use the database key; preview links last 15 minutes', async () => {
  const d = deps()
  assert.deepEqual(await handle({ action: 'abort', submission_id: MINE, upload_id: 'upload-123' }, d), { ok: true })
  const p = await handle({ action: 'preview', submission_id: MINE }, d)
  assert.equal(p.expires_in, 900); assert.match(p.url, /X-Amz-Expires=900/)
  assert.ok(d.calls.every((c) => c[1] === KEY))
})

test('bad input is refused before the database is asked', async () => {
  const d = deps()
  let asked = 0
  d.db.uploadTarget = async () => { asked++; return { data: null, error: { code: '42501' } } }
  for (const body of [{}, { action: 'start' }, { action: 'start', submission_id: 'x' }, { action: 'drop', submission_id: MINE },
    { action: 'parts', submission_id: MINE, upload_id: 'bad id', part_numbers: [1] }]) {
    await assert.rejects(() => handle(body, d), (e) => e.status === 400, JSON.stringify(body))
  }
  assert.equal(asked, 0)
})

test('a database key that is not an AQS video key is never used', async () => {
  const d = deps()
  d.db.uploadTarget = async () => ({ data: { r2Key: '../../other-bucket/x', bytesTotal: 10, contentType: 'video/mp4' }, error: null })
  await assert.rejects(() => handle({ action: 'start', submission_id: MINE }, d), (e) => e.status === 503)
  assert.equal(d.calls.length, 0)
})

test('complete: the size R2 reports is recorded through the database, which checks it against the declared size', async () => {
  const bytes = 25 * 1024 * 1024
  const good = [1, 2, 3].map((n) => ({ n, etag: `"etag${n}"` }))
  const d = deps({ bytes })
  await handle({ action: 'complete', submission_id: MINE, upload_id: 'upload-123', parts: good }, d)
  assert.deepEqual(d.calls.filter((c) => c[0] === 'size' || c[0] === 'mark'), [['size', KEY], ['mark', MINE, bytes]])

  const missing = deps({ bytes, stored: null })
  await assert.rejects(() => handle({ action: 'complete', submission_id: MINE, upload_id: 'upload-123', parts: good }, missing), (e) => e.status === 503)
  assert.equal(missing.calls.filter((c) => c[0] === 'mark').length, 0, 'nothing is recorded when R2 does not have the file')

  const wrong = deps({ bytes, stored: bytes - 1, markError: { code: '22023', message: 'AQS: the stored file is not the size that was declared; upload it again' } })
  await assert.rejects(() => handle({ action: 'complete', submission_id: MINE, upload_id: 'upload-123', parts: good }, wrong),
    (e) => e.status === 400 && /not the size that was declared/.test(e.message))
})

test('complete repeated after the browser stopped: accepted only when R2 already holds the whole file', async () => {
  const bytes = 25 * 1024 * 1024
  const good = [1, 2, 3].map((n) => ({ n, etag: `"etag${n}"` }))
  const gone = (stored) => {
    const d = deps({ bytes, stored })
    d.r2.complete = async () => { throw Object.assign(new Error('NoSuchUpload'), { status: 503 }) }
    return d
  }
  const done = gone(bytes)
  assert.deepEqual(await handle({ action: 'complete', submission_id: MINE, upload_id: 'upload-123', parts: good }, done), { ok: true })
  assert.deepEqual(done.calls.find((c) => c[0] === 'mark'), ['mark', MINE, bytes])
  for (const stored of [null, bytes - 1]) {
    const d = gone(stored)
    await assert.rejects(() => handle({ action: 'complete', submission_id: MINE, upload_id: 'upload-123', parts: good }, d), /NoSuchUpload/)
    assert.equal(d.calls.filter((c) => c[0] === 'mark').length, 0)
  }
})
