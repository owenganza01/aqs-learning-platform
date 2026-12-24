import assert from 'node:assert/strict'
import { test } from 'node:test'
import { refusalText } from '../../src/live/refusal-text.ts'

/* WP-8: a refusal from the database reads as a sentence, without internal references. */

test('a refusal starts with a capital letter', () => {
  assert.equal(refusalText('every quiz lesson needs a quiz with at least one question'), 'Every quiz lesson needs a quiz with at least one question')
  assert.equal(refusalText('YouTube videos are allowed only in public courses'), 'YouTube videos are allowed only in public courses')
})

test('a decision reference at the end is left out; other brackets stay', () => {
  assert.equal(refusalText('remove the previews or make the course public (L3)'), 'Remove the previews or make the course public')
  assert.equal(refusalText('the upload failed (too large)'), 'The upload failed (too large)')
})

test('a message about a named field is not changed', () => {
  assert.equal(refusalText('email_domain: enter your domain'), 'email_domain: enter your domain')
  assert.equal(refusalText('website: enter a web address'), 'website: enter a web address')
  assert.equal(refusalText('certificate_path must be set'), 'certificate_path must be set')
})
