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

// UAT-D06 (audit of 24 December 2026): every decision reference is left out, wherever it stands, and the
// spacing is tidied. Real messages from the migrations.
test('D06: references of every form are left out, and the sentence is capitalised', () => {
  const cases = [
    ['this course is waiting for approval; withdraw the proposal to edit it (Q-07-3)', 'This course is waiting for approval; withdraw the proposal to edit it'],
    ['this learner is already enrolled in this course (Q-08-4)', 'This learner is already enrolled in this course'],
    ['courses are assigned to learners of this organization only (Q-08-4)', 'Courses are assigned to learners of this organization only'],
    ['a due date must be in the future', 'A due date must be in the future'],
    ['only Platform Admins review videos (D39).', 'Only Platform Admins review videos.'],
    ['nothing to approve (Q-07-1, P3)', 'Nothing to approve'],
    ['a lesson needs text (P5) before it can be proposed (L3)', 'A lesson needs text before it can be proposed'],
    ['nobody can assign a platform course (D38 #13)', 'Nobody can assign a platform course'],
    ['enter a display name', 'Enter a display name'],
  ]
  for (const [raw, shown] of cases) assert.equal(refusalText(raw), shown, raw)
})

test('D06: ordinary words in brackets, dates and field names are kept', () => {
  assert.equal(refusalText('enter the date as (YYYY-MM-DD)'), 'Enter the date as (YYYY-MM-DD)')
  assert.equal(refusalText('upload a PDF (up to 10 MB)'), 'Upload a PDF (up to 10 MB)')
  assert.equal(refusalText('email_domain: enter your domain (P5)'), 'email_domain: enter your domain')
  assert.equal(refusalText(''), '')
})
