// Unit tests for reading the start of a stored file (media-url). Fake fetch only.
// Run: node --experimental-strip-types --test supabase/functions/media-url/read-start.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FunctionError } from '../_shared/core.ts'
import { readStart } from './read-start.ts'

const URL_ = 'https://storage.test/sign/course-files/c/r/notes.pdf'
const answer = (body, init) => async (url, options) => {
  answer.last = { url, range: options.headers.Range }
  return new Response(body, init)
}

test('asks for the first bytes only and returns them with the stored type', async () => {
  const start = await readStart(URL_, 8, answer('%PDF-1.7', { status: 206, headers: { 'content-type': 'application/pdf' } }))
  assert.deepEqual(answer.last, { url: URL_, range: 'bytes=0-7' })
  assert.equal(new TextDecoder().decode(start.bytes), '%PDF-1.7')
  assert.equal(start.contentType, 'application/pdf')
})

test('stops after the first bytes when the whole file is sent, in several parts', async () => {
  let sent = 0
  let cancelled = false
  const body = new ReadableStream({
    pull(c) { sent += 1; c.enqueue(new Uint8Array(5).fill(sent)) },
    cancel() { cancelled = true },
  }, { highWaterMark: 0 })
  const start = await readStart(URL_, 8, answer(body, { status: 200 }))
  assert.deepEqual([...start.bytes], [1, 1, 1, 1, 1, 2, 2, 2])
  assert.equal(sent, 2)
  assert.equal(cancelled, true)
})

test('a file shorter than asked for is returned as it is', async () => {
  const start = await readStart(URL_, 8192, answer('Hi', { status: 206 }))
  assert.equal(start.bytes.length, 2)
})

test('a missing file is null; an error, or no answer, is "unavailable" and never a pass', async () => {
  assert.equal(await readStart(URL_, 8, answer('{}', { status: 404 })), null)
  assert.equal(await readStart(URL_, 8, answer('{}', { status: 400 })), null)
  const isUnavailable = (e) => e instanceof FunctionError && e.status === 503
  await assert.rejects(readStart(URL_, 8, answer('x', { status: 500 })), isUnavailable)
  await assert.rejects(readStart(URL_, 8, async () => { throw new TypeError('network') }), isUnavailable)
})
