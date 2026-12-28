import assert from 'node:assert/strict'
import { test } from 'node:test'
import { anyOfContains, closestFirst, likePattern, searchWords } from '../../src/live/data/search-filter.ts'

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

test('searchWords looks for each word on its own, once', () => {
  assert.deepEqual(searchWords('  cyber   awareness '), ['cyber', 'awareness'])
  assert.deepEqual(searchWords('Data data DATA privacy'), ['Data', 'privacy'])
  assert.deepEqual(searchWords(''), [])
})

test('searchWords leaves out the punctuation around a word, not inside it', () => {
  assert.deepEqual(searchWords('"health, safety"?'), ['health', 'safety'])
  assert.deepEqual(searchWords('anti-bribery (ISO 9001:2015) 100%'), ['anti-bribery', 'ISO', '9001:2015', '100%'])
  // Nothing but punctuation is still a search: it must not quietly show every course.
  assert.deepEqual(searchWords(' ?! '), ['?!'])
})

test('searchWords keeps a long paste to eight words', () => {
  assert.equal(searchWords('a b c d e f g h i j').length, 8)
})

test('searchWords looks for the singular, which is also inside the plural', () => {
  // "email" is in "Emails" as well as in "Email", so nothing that was found before is lost.
  assert.deepEqual(searchWords('scam emails'), ['scam', 'email'])
  assert.deepEqual(searchWords('email Emails'), ['email'])
  // Too short to shorten, or not a plural.
  assert.deepEqual(searchWords('is gas class business'), ['is', 'gas', 'class', 'business'])
})

test('closestFirst puts the courses with most of the words first and keeps the order of equals', () => {
  const texts = { a: 'Safety at work', b: 'Phishing email at WORK', c: 'Work and email', d: 'Budgets' }
  const order = (words) => closestFirst(Object.keys(texts), (id) => texts[id], words)
  assert.deepEqual(order(['scam', 'email', 'work']), ['b', 'c', 'a', 'd'])
})
