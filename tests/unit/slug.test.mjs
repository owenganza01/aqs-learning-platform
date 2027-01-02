import { test } from 'node:test'
import assert from 'node:assert/strict'
import { slugify, suggestSlug } from '../../src/live/slug.ts'

// The form of the database rules: organizations_slug_check and courses_slug_check.
const VALID = /^[a-z0-9]+(-[a-z0-9]+)*$/

test('an address that is cut at a hyphen does not end with one (issue 30)', () => {
  const name = `${'a'.repeat(62)} training`
  assert.equal(suggestSlug(name), 'a'.repeat(62))
  const title = `${'b'.repeat(79)} course`
  assert.equal(slugify(title), 'b'.repeat(79))
  assert.match(suggestSlug('Kigali Centre for Occupational Health Safety and Environmental - Training'), VALID)
})

test('a name that is long enough is only cut', () => {
  assert.equal(suggestSlug('c'.repeat(70)), 'c'.repeat(63))
  assert.equal(slugify('c'.repeat(90)), 'c'.repeat(80))
})

test('short names, accents and signs still give a valid address', () => {
  assert.equal(suggestSlug('HR'), 'hr-workspace')
  assert.equal(suggestSlug('安全'), 'org-workspace')
  assert.equal(suggestSlug('  École Supérieure, Kigali! '), 'ecole-superieure-kigali')
  assert.equal(suggestSlug('Nova™ Safety'), 'novatm-safety')
  assert.equal(slugify(''), '')
})
