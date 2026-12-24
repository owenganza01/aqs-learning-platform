// Unit tests for src/live/data/quiz-save.ts (WP-4): saving a question again after a part-way failure.
// Run: npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resumeOptions } from '../../src/live/data/quiz-save.ts'

const draft = (id, label) => ({ id, label, isCorrect: false })
const run = (drafts, current, original, added = []) => {
  const { options, remove } = resumeOptions(drafts, current, { original: new Set(original), added: new Set(added) })
  return { ids: options.map((o) => o.id), remove }
}

test('an option added before the failure is recognised, not added again', () => {
  const current = [{ id: 'a', label: 'Left' }, { id: 'n', label: 'Up' }]
  assert.deepEqual(run([draft('a', 'Left'), draft(null, ' Up '), draft(null, 'Down')], current, ['a'], ['n']), { ids: ['a', 'n', null], remove: [] })
})

test('it is recognised by its text when the answer to the call was lost', () => {
  assert.deepEqual(run([draft('a', 'Left'), draft(null, 'Up')], [{ id: 'a', label: 'Left' }, { id: 'n', label: 'Up' }], ['a']), { ids: ['a', 'n'], remove: [] })
})

test('two new options with the same text match two different rows', () => {
  assert.deepEqual(run([draft(null, 'Up'), draft(null, 'Up')], [{ id: 'n', label: 'Up' }], [], ['n']), { ids: ['n', null], remove: [] })
})

test('text changed since the failure renames the added option', () => {
  assert.deepEqual(run([draft('a', 'Left'), draft(null, 'Upwards')], [{ id: 'a', label: 'Left' }, { id: 'n', label: 'Up' }], ['a'], ['n']), { ids: ['a', 'n'], remove: [] })
})

test('an option removed from the form is deleted once, and not again if it is already gone', () => {
  assert.deepEqual(run([draft('a', 'Left')], [{ id: 'a', label: 'Left' }, { id: 'b', label: 'Right' }], ['a', 'b']).remove, ['b'])
  assert.deepEqual(run([draft('a', 'Left')], [{ id: 'a', label: 'Left' }], ['a', 'b']).remove, [])
  assert.deepEqual(run([draft('a', 'Left')], [{ id: 'a', label: 'Left' }, { id: 'n', label: 'Up' }], ['a'], ['n']).remove, ['n'])
})

test("a removed option's text can be typed again without reusing the removed option", () => {
  assert.deepEqual(run([draft('a', 'Left'), draft(null, 'Right')], [{ id: 'a', label: 'Left' }, { id: 'b', label: 'Right' }], ['a', 'b']), { ids: ['a', null], remove: ['b'] })
})

test("a colleague's option is left alone", () => {
  assert.deepEqual(run([draft('a', 'Left')], [{ id: 'a', label: 'Left' }, { id: 'z', label: 'Theirs' }], ['a']), { ids: ['a'], remove: [] })
})
