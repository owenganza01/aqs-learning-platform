import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tidyMessage } from '../../src/live/messages.ts'

// UAT-D06 (audit of 24 December 2026): database messages reach people without internal decision codes,
// with tidy spacing and a capital first letter. Real messages from the migrations.

test('D06: decision codes are removed and the first letter is a capital', () => {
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
  for (const [raw, shown] of cases) assert.equal(tidyMessage(raw), shown, raw)
})

test('D06: ordinary words in brackets, dates and numbers are kept', () => {
  assert.equal(tidyMessage('enter the date as (YYYY-MM-DD)'), 'Enter the date as (YYYY-MM-DD)')
  assert.equal(tidyMessage('the pass mark must be between 1 and 100 (percent)'), 'The pass mark must be between 1 and 100 (percent)')
  assert.equal(tidyMessage('upload a PDF (up to 10 MB)'), 'Upload a PDF (up to 10 MB)')
  assert.equal(tidyMessage('Already capitalised.'), 'Already capitalised.')
  assert.equal(tidyMessage(''), '')
})
