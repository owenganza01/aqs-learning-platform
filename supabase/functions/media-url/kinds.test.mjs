// Unit tests for media-url request handling (CM2-2, D39; package part 6). Fake database and fake
// signer only. Access decisions (cross-organisation, organisation-only content and Platform Admins)
// are made by the database functions and covered by pgTAP 087; here the fake database answers the
// way those functions do, and the tests show that every refusal reaches the caller as 403 and that
// nothing is signed.
// Run: node --experimental-strip-types --test supabase/functions/media-url/kinds.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FunctionError } from '../_shared/core.ts'
import * as m from './kinds.ts'

const ID = '00000000-0000-4000-8000-0000000000b1'

const bytes = (...parts) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? Array.from(p, (c) => c.charCodeAt(0)) : p)))
const PDF = { contentType: 'application/pdf', bytes: bytes('%PDF-1.7\n') }

function fakeDeps(answer, start = PDF) {
  const calls = { rpc: [], signed: [], read: [] }
  return {
    calls,
    callerRpc: async (fn, args) => {
      calls.rpc.push({ fn, args })
      return answer(fn, args)
    },
    publicUrl: (bucket, path) => `https://storage.test/public/${bucket}/${path}`,
    signedUrl: async (bucket, path, seconds, download) => {
      calls.signed.push({ bucket, path, seconds, download })
      return `https://storage.test/sign/${bucket}/${path}?ttl=${seconds}${download ? '&download' : ''}`
    },
    readStart: async (bucket, path, length) => {
      calls.read.push({ bucket, path, length })
      return start
    },
    now: () => Date.parse('2026-11-04T10:00:00Z'),
  }
}
const ok = (row) => () => ({ data: [row], error: null })
const refused = () => ({ data: null, error: { code: '42501', message: 'AQS: not permitted' } })

test('existing kinds still go to media_access unchanged', () => {
  for (const kind of ['resource', 'video', 'thumbnail']) {
    assert.deepEqual(m.accessCall({ kind, id: ID }), { fn: 'media_access', args: { p_kind: kind, p_id: ID } })
  }
})

test('new kinds go to submission_media_access; download selects submission-download', () => {
  assert.deepEqual(m.accessCall({ kind: 'submission', id: ID }).args, { p_kind: 'submission', p_id: ID })
  assert.deepEqual(m.accessCall({ kind: 'submission', id: ID, download: false }).args, { p_kind: 'submission', p_id: ID })
  assert.deepEqual(m.accessCall({ kind: 'submission', id: ID, download: true }).args, { p_kind: 'submission-download', p_id: ID })
  for (const kind of ['submission-captions', 'lesson-captions', 'lesson-video-review']) {
    assert.deepEqual(m.accessCall({ kind, id: ID }), { fn: 'submission_media_access', args: { p_kind: kind, p_id: ID } })
  }
})

test('unknown kinds, the internal kind name, bad ids and misplaced download are refused', () => {
  for (const body of [
    { kind: 'submission-download', id: ID },
    { kind: 'captions', id: ID },
    { kind: 'video', id: 'not-a-uuid' },
    { kind: 'video', id: ID, download: true },
    { kind: 'submission', id: ID, download: 'yes' },
    {},
  ]) {
    assert.throws(() => m.accessCall(body), (e) => e instanceof FunctionError && e.status === 400, JSON.stringify(body))
  }
})

test('every new kind signs a 15-minute URL only after the database allows it', async () => {
  const deps = fakeDeps(ok({ bucket: 'course-video', object_path: 'org/course/lesson/captions-1.vtt', download: false }))
  const r = await m.mediaUrl({ kind: 'lesson-captions', id: ID }, deps)
  assert.equal(deps.calls.signed[0].seconds, 15 * 60)
  assert.equal(r.expiresAt, '2026-11-04T10:15:00.000Z')
  assert.equal(deps.calls.signed[0].download, false)
})

test('the submission download is signed as a download', async () => {
  const deps = fakeDeps(ok({ bucket: 'course-video', object_path: 'o/c/l/submission-1.mp4', download: true }))
  await m.mediaUrl({ kind: 'submission', id: ID, download: true }, deps)
  assert.equal(deps.calls.rpc[0].args.p_kind, 'submission-download')
  assert.equal(deps.calls.signed[0].download, true)
})

test('refused across organisations and for organisation-only content to Platform Admins: 403, nothing signed', async () => {
  // submission_media_access raises 42501 for staff or admins of another organisation, and for a
  // Platform Admin on an organisation-only course (0019; pgTAP 087).
  for (const kind of ['submission', 'submission-captions', 'lesson-captions', 'lesson-video-review']) {
    const deps = fakeDeps(refused)
    await assert.rejects(m.mediaUrl({ kind, id: ID }, deps), (e) => e instanceof FunctionError && e.status === 403, kind)
    assert.equal(deps.calls.signed.length, 0, kind)
  }
  const download = fakeDeps(refused)
  await assert.rejects(m.mediaUrl({ kind: 'submission', id: ID, download: true }, download), (e) => e.status === 403)
  assert.equal(download.calls.signed.length, 0)
})

test('no row returned is a refusal, and an unsignable object is not found', async () => {
  const empty = fakeDeps(() => ({ data: [], error: null }))
  await assert.rejects(m.mediaUrl({ kind: 'video', id: ID }, empty), (e) => e.status === 403)
  const gone = fakeDeps(ok({ bucket: 'course-video', object_path: 'x', download: false }))
  gone.signedUrl = async () => null
  await assert.rejects(m.mediaUrl({ kind: 'submission', id: ID }, gone), (e) => e.status === 404)
})

test('bad input never reaches the database (and so never needs a session)', async () => {
  const deps = fakeDeps(ok({ bucket: 'course-video', object_path: 'x', download: false }))
  await assert.rejects(m.mediaUrl({ kind: 'nope', id: ID }, deps), (e) => e.status === 400)
  assert.equal(deps.calls.rpc.length, 0)
})

test('thumbnails keep their public URL', async () => {
  const deps = fakeDeps(ok({ bucket: 'course-thumbnails', object_path: 'c/t.png', download: false }))
  const r = await m.mediaUrl({ kind: 'thumbnail', id: ID }, deps)
  assert.equal(r.url, 'https://storage.test/public/course-thumbnails/c/t.png')
  assert.equal(deps.calls.signed.length, 0)
})

test('A10: a lesson file asked for with download: false is signed to be shown, after the same access check', async () => {
  assert.deepEqual(m.accessCall({ kind: 'resource', id: ID, download: false }), { fn: 'media_access', args: { p_kind: 'resource', p_id: ID } })
  const deps = fakeDeps(ok({ bucket: 'course-files', object_path: 'c/r/notes.pdf', download: true }))
  const r = await m.mediaUrl({ kind: 'resource', id: ID, download: false }, deps)
  assert.equal(deps.calls.signed[0].download, false)
  assert.equal(deps.calls.signed[0].seconds, 15 * 60)
  assert.equal(r.expiresAt, '2026-11-04T10:15:00.000Z')
})

test('A10: without the flag a lesson file is still signed as a download', async () => {
  const deps = fakeDeps(ok({ bucket: 'course-files', object_path: 'c/r/notes.pdf', download: true }))
  await m.mediaUrl({ kind: 'resource', id: ID }, deps)
  assert.equal(deps.calls.signed[0].download, true)
})

test('A10: a lesson file the database refuses (not downloadable, another organisation) is never signed, shown or saved', async () => {
  const deps = fakeDeps(refused)
  await assert.rejects(m.mediaUrl({ kind: 'resource', id: ID, download: false }, deps), (e) => e instanceof FunctionError && e.status === 403)
  assert.equal(deps.calls.signed.length, 0)
})

test('A10: download is still refused on other kinds, and a lesson file accepts only download: false', () => {
  for (const body of [
    { kind: 'resource', id: ID, download: true },
    { kind: 'resource', id: ID, download: 'no' },
    { kind: 'thumbnail', id: ID, download: false },
    { kind: 'lesson-captions', id: ID, download: false },
  ]) {
    assert.throws(() => m.accessCall(body), (e) => e instanceof FunctionError && e.status === 400, JSON.stringify(body))
  }
})

// The server checks a course file before it hands out a link: an upload can avoid the page's own check.
const file = (name) => ok({ bucket: 'course-files', object_path: `c/r/${name}`, download: true })
const isMismatch = (e) => e instanceof FunctionError && e.kind === 'rule' && e.status === 409 && /doesn't match its type/.test(e.message)

test('a course file that is what its name says is signed, after reading only its first bytes', async () => {
  const good = [
    ['notes.pdf', PDF],
    ['NOTES.PDF', PDF],
    ['plan.docx', { contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: bytes('PK', [3, 4]) }],
    ['scores.csv', { contentType: 'text/csv', bytes: bytes('name,score\n') }],
    ['read me.txt', { contentType: 'text/plain;charset=UTF-8', bytes: bytes('Hello') }],
  ]
  for (const [name, start] of good) {
    const deps = fakeDeps(file(name), start)
    await m.mediaUrl({ kind: 'resource', id: ID }, deps)
    assert.deepEqual(deps.calls.read, [{ bucket: 'course-files', path: `c/r/${name}`, length: 8192 }], name)
    assert.equal(deps.calls.signed.length, 1, name)
  }
})

test('a course file that is not what its name says gets no link, shown or saved', async () => {
  const program = bytes('MZ', [0x90, 0, 3, 0])
  const bad = [
    ['notes.pdf', { contentType: 'application/pdf', bytes: program }, 'a renamed program'],
    ['notes.pdf', { contentType: 'application/pdf', bytes: bytes('<!doctype html><script>') }, 'a renamed web page'],
    ['notes.pdf', { contentType: 'image/png', bytes: PDF.bytes }, 'stored under another type'],
    ['setup.exe', { contentType: 'application/pdf', bytes: PDF.bytes }, 'a file name that is not allowed'],
    ['run.bat', { contentType: 'text/plain', bytes: bytes('del *.*') }, 'a script stored as text'],
    ['noextension', PDF, 'no file type in the name'],
    ['notes.txt', { contentType: 'text/plain', bytes: new Uint8Array(0) }, 'an empty file'],
  ]
  for (const [name, start, why] of bad) {
    for (const body of [{ kind: 'resource', id: ID }, { kind: 'resource', id: ID, download: false }]) {
      const deps = fakeDeps(file(name), start)
      await assert.rejects(m.mediaUrl(body, deps), isMismatch, why)
      assert.equal(deps.calls.signed.length, 0, why)
    }
  }
})

test('a course file that is missing is not found, and one that cannot be read gets no link', async () => {
  const gone = fakeDeps(file('notes.pdf'), null)
  await assert.rejects(m.mediaUrl({ kind: 'resource', id: ID }, gone), (e) => e.status === 404)
  assert.equal(gone.calls.signed.length, 0)
  const down = fakeDeps(file('notes.pdf'))
  down.readStart = async () => { throw new FunctionError('unavailable', 'x') }
  await assert.rejects(m.mediaUrl({ kind: 'resource', id: ID }, down), (e) => e.status === 503)
  assert.equal(down.calls.signed.length, 0)
})

test('a file is read only after access is allowed, and other kinds are not read', async () => {
  const no = fakeDeps(refused)
  await assert.rejects(m.mediaUrl({ kind: 'resource', id: ID }, no), (e) => e.status === 403)
  assert.equal(no.calls.read.length, 0)
  const video = fakeDeps(ok({ bucket: 'course-video', object_path: 'c/l/v.mp4', download: false }))
  await m.mediaUrl({ kind: 'video', id: ID }, video)
  assert.equal(video.calls.read.length, 0)
})
