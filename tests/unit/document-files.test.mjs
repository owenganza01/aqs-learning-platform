import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addToQueue,
  batchSummary,
  checkDocument,
  contentMatches,
  DOCUMENT_ACCEPT,
  DOCUMENT_MESSAGES,
  documentContentType,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENTS_PER_BATCH,
  previewKind,
  typeLabel,
} from '../../src/live/components/DocumentUpload/document-files.ts'

// A10 (brief Part 9.3): per-file checks before upload, with the EXISTING limits (the course-files
// bucket's types, migration 0010; 1 byte to 100 MB, 0007), and the selection list.

const file = (name, size, type, lastModified = 1) => ({ name, size, type, lastModified })

// The course-files bucket's allowed_mime_types (0010), copied here so a widening shows up as a failure.
const BUCKET_TYPES = [
  'application/pdf', 'text/plain', 'text/csv', 'image/png', 'image/jpeg', 'image/webp',
  'application/zip', 'audio/mpeg', 'audio/mp4',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]

test('every type that can be stored is one the bucket accepts (never wider)', () => {
  for (const ext of DOCUMENT_ACCEPT.split(',')) {
    const stored = documentContentType(`x${ext}`, '')
    assert.ok(stored && BUCKET_TYPES.includes(stored), `${ext} -> ${stored}`)
  }
  assert.equal(MAX_DOCUMENT_BYTES, 104857600)
})

test('allowed files pass, with the content type to store and a short label', () => {
  assert.deepEqual(checkDocument(file('notes.pdf', 10, 'application/pdf')), { ok: true, contentType: 'application/pdf', label: 'PDF' })
  assert.equal(checkDocument(file('Plan.DOCX', 10, '')).ok, true)
  assert.equal(checkDocument(file('slides.pptx', MAX_DOCUMENT_BYTES, 'application/vnd.openxmlformats-officedocument.presentationml.presentation')).ok, true)
})

test('browser aliases of an allowed type are stored under the bucket name', () => {
  assert.equal(documentContentType('data.csv', 'application/vnd.ms-excel'), 'text/csv')
  assert.equal(documentContentType('pack.zip', 'application/x-zip-compressed'), 'application/zip')
  assert.equal(documentContentType('talk.m4a', 'audio/x-m4a'), 'audio/mp4')
  assert.equal(documentContentType('photo.jpeg', 'image/jpeg'), 'image/jpeg')
  assert.equal(documentContentType('notes.pdf', 'application/octet-stream'), 'application/pdf')
})

test('wrong types are refused: unknown extensions, and a type that disagrees with the extension', () => {
  for (const f of [file('run.exe', 10, 'application/x-msdownload'), file('page.html', 10, 'text/html'), file('notes.pdf', 10, 'text/html'),
    file('icon.svg', 10, 'image/svg+xml'), file('lecture.mp4', 10, 'video/mp4'), file('README', 10, '')]) {
    assert.deepEqual(checkDocument(f), { ok: false, cause: 'wrong-type', message: DOCUMENT_MESSAGES.wrongType }, f.name)
  }
})

test('empty, too large and badly named files are refused with their own message', () => {
  assert.deepEqual(checkDocument(file('empty.pdf', 0, 'application/pdf')), { ok: false, cause: 'empty', message: 'This file is empty. Choose another file.' })
  assert.deepEqual(checkDocument(file('big.pdf', MAX_DOCUMENT_BYTES + 1, 'application/pdf')), { ok: false, cause: 'too-large', message: 'Files can be at most 100 MB. Choose a smaller file.' })
  assert.equal(checkDocument(file(`${'x'.repeat(252)}.pdf`, 10, 'application/pdf')).cause, 'name')
  assert.equal(checkDocument(file('bad\u0007.pdf', 10, 'application/pdf')).cause, 'name')
})

test('preview is offered only where a browser can show the file', () => {
  assert.equal(previewKind('application/pdf'), 'pdf')
  assert.equal(previewKind('image/webp'), 'image')
  assert.equal(previewKind('application/zip'), null)
  assert.equal(previewKind('text/plain'), null)
  assert.equal(typeLabel('application/vnd.ms-excel', 'data.xls'), 'Excel')
  assert.equal(typeLabel('application/x-unknown'), 'File')
})

test('the selection: checked per file, no duplicates, at most 20 at a time', () => {
  let n = 0
  const key = () => `k${(n += 1)}`
  const first = addToQueue([], [file('a.pdf', 5, 'application/pdf'), file('b.exe', 5, ''), file('a.pdf', 5, 'application/pdf')], key)
  assert.deepEqual(first.queue.map((q) => [q.file.name, q.state.phase]), [['a.pdf', 'ready'], ['b.exe', 'invalid']])
  assert.equal(first.leftOut, 0)
  const many = Array.from({ length: 25 }, (_, i) => file(`f${i}.pdf`, 5, 'application/pdf'))
  const second = addToQueue(first.queue, many, key)
  assert.equal(second.queue.length, MAX_DOCUMENTS_PER_BATCH)
  assert.equal(second.leftOut, 25 - (MAX_DOCUMENTS_PER_BATCH - 2))
  assert.equal(new Set(second.queue.map((q) => q.key)).size, second.queue.length)
})

test('the batch summary says what arrived and what did not', () => {
  assert.equal(batchSummary(3, 0), '3 files uploaded.')
  assert.equal(batchSummary(1, 0), '1 file uploaded.')
  assert.equal(batchSummary(0, 1), '1 file could not be uploaded. Retry or remove it.')
  assert.equal(batchSummary(2, 2), '2 files uploaded. 2 files could not be uploaded. Retry or remove them.')
})

// UAT-D04 (audit of 24 December 2026): the first bytes must match the type, so a renamed program is refused.
const bytes = (...parts) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? Array.from(p, (c) => c.charCodeAt(0)) : p)))
const MZ = bytes('MZ', [0x90, 0x00, 0x03, 0x00])
const ELF = bytes([0x7f, 0x45, 0x4c, 0x46, 0x02])
const SAMPLES = {
  'application/pdf': bytes('%PDF-1.7\n'),
  'image/png': bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
  'image/jpeg': bytes([0xff, 0xd8, 0xff, 0xe0]),
  'image/webp': bytes('RIFF', [0x24, 0, 0, 0], 'WEBPVP8 '),
  'application/zip': bytes('PK', [0x03, 0x04, 0x14]),
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': bytes('PK', [0x03, 0x04]),
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': bytes('PK', [0x03, 0x04]),
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': bytes('PK', [0x03, 0x04]),
  'application/msword': bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  'application/vnd.ms-excel': bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  'application/vnd.ms-powerpoint': bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  'audio/mpeg': bytes('ID3', [0x04, 0x00]),
  'audio/mp4': bytes([0, 0, 0, 0x20], 'ftypM4A '),
  'text/plain': bytes('Notes for week one.\n'),
  'text/csv': bytes('name,score\nZZ,1\n'),
}

test('D04: each allowed type is accepted with its own signature', () => {
  for (const [type, head] of Object.entries(SAMPLES)) assert.equal(contentMatches(type, head), true, type)
  assert.equal(contentMatches('audio/mpeg', bytes([0xff, 0xfb, 0x90])), true, 'an MP3 without an ID3 tag (frame sync)')
  assert.equal(contentMatches('application/pdf', bytes('\r\n%PDF-1.4')), true, 'a short preamble before the PDF header')
  assert.equal(contentMatches('application/zip', bytes('PK', [0x05, 0x06])), true, 'an empty ZIP')
})

test('D04: a renamed program, a web page or another type is refused for every allowed type', () => {
  for (const type of Object.keys(SAMPLES)) {
    assert.equal(contentMatches(type, MZ), false, `${type}: Windows program`)
    assert.equal(contentMatches(type, ELF), false, `${type}: Linux program`)
    assert.equal(contentMatches(type, new Uint8Array(0)), false, `${type}: no bytes`)
  }
  assert.equal(contentMatches('application/pdf', bytes('<!doctype html><script>')), false)
  assert.equal(contentMatches('application/pdf', bytes(' '.repeat(1100), '%PDF-1.4')), false, 'a PDF header far from the start')
  assert.equal(contentMatches('image/png', SAMPLES['image/jpeg']), false)
  assert.equal(contentMatches('image/jpeg', SAMPLES['image/png']), false)
  assert.equal(contentMatches('image/webp', bytes('RIFF', [0, 0, 0, 0], 'WAVE')), false, 'a WAV file is RIFF but not WebP')
  assert.equal(contentMatches('application/msword', SAMPLES['application/zip']), false)
  assert.equal(contentMatches('application/vnd.openxmlformats-officedocument.wordprocessingml.document', SAMPLES['application/msword']), false)
  assert.equal(contentMatches('text/plain', bytes('abc', [0], 'def')), false, 'text with a NUL byte is binary')
  assert.equal(contentMatches('text/csv', SAMPLES['image/png']), false)
  assert.equal(contentMatches('application/x-msdownload', MZ), false, 'a type that is not allowed never matches')
})
