// Unit tests for src/live/kept-data.ts (WP-3): what a returning person may see before the refresh.
// Run: npm run test:unit
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dropKept, forgetKept, keep, keptGeneration, noteCall, readKept } from '../../src/live/kept-data.ts'

beforeEach(() => forgetKept())

test('data is kept for the person who loaded it, and for nobody else', () => {
  keep('ann', 'courses', [1], keptGeneration())
  assert.deepEqual(readKept('ann', 'courses')?.data, [1])
  assert.equal(readKept('ben', 'courses'), null)
  keep('ben', 'other', [2], keptGeneration())
  assert.equal(readKept('ann', 'courses'), null)
  assert.equal(readKept('ben', 'courses'), null)
})

test('data older than five minutes is not shown', () => {
  keep('ann', 'courses', [1], keptGeneration(), 1_000)
  assert.ok(readKept('ann', 'courses', 1_000 + 299_999))
  assert.equal(readKept('ann', 'courses', 1_000 + 300_000), null)
})

test('a change forgets everything; a known read forgets nothing', () => {
  keep('ann', 'courses', [1], keptGeneration())
  noteCall('platform_report')
  assert.ok(readKept('ann', 'courses'))
  noteCall('archive_course')
  assert.equal(readKept('ann', 'courses'), null)
})

test('asking what waits on the courses is a read', () => {
  keep('ann', 'courses', [1], keptGeneration())
  noteCall('course_tasks')
  assert.ok(readKept('ann', 'courses'))
})

test('an unknown call counts as a change', () => {
  keep('ann', 'courses', [1], keptGeneration())
  noteCall('a_function_added_later')
  assert.equal(readKept('ann', 'courses'), null)
})

test('an answer that a change overtook is not kept', () => {
  const started = keptGeneration()
  noteCall('enrol_in_course')
  keep('ann', 'courses', ['before the change'], started)
  assert.equal(readKept('ann', 'courses'), null)
})

test('one entry can be dropped on its own', () => {
  keep('ann', 'a', 1, keptGeneration())
  keep('ann', 'b', 2, keptGeneration())
  dropKept('a')
  assert.equal(readKept('ann', 'a'), null)
  assert.ok(readKept('ann', 'b'))
})

test('code that calls a database function directly, with any name, reports it', () => {
  const files = readdirSync('src/live', { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f))
  assert.ok(files.length > 50)
  for (const file of files) {
    const text = readFileSync(`src/live/${file}`, 'utf8')
    const direct = text.match(/client\(\)\s*\.rpc\(fn\b/g)?.length ?? 0
    const reported = text.match(/noteCall\(fn\)/g)?.length ?? 0
    assert.equal(reported, direct, file)
  }
})
