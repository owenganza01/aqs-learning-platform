import assert from 'node:assert/strict'
import { test } from 'node:test'
import { anyOfContains, likePattern } from '../../src/live/data/search-filter.ts'

test('likePattern keeps %, _ and \\ literal', () => {
  assert.equal(likePattern('100%'), '%100\\%%')
  assert.equal(likePattern('a_b\\c'), '%a\\_b\\\\c%')
})

test('anyOfContains asks for the words in any of the columns', () => {
  assert.equal(anyOfContains(['title', 'summary'], 'email'), 'title.ilike."%email%",summary.ilike."%email%"')
})

test('what a person types can never add a condition of its own', () => {
  // Commas, brackets, dots and quotes have a meaning in the request; inside the quotes they are only text.
  assert.equal(anyOfContains(['title'], 'x",status.eq.draft,(title'), 'title.ilike."%x\\",status.eq.draft,(title%"')
  assert.equal(anyOfContains(['title'], '100%\\'), 'title.ilike."%100\\\\%\\\\\\\\%"')
})
