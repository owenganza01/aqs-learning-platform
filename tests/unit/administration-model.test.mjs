// Unit tests for the small rules behind the administration pages (redesign, 26 December 2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { closestPageSize } from '../../src/live/certificate-model.ts'
import { learnerState } from '../../src/live/pages/teach/learners/learner-state.ts'

test('a picture gets the page size nearest to its own shape', () => {
  assert.equal(closestPageSize(842, 595), 'a4-landscape')
  assert.equal(closestPageSize(2480, 3508), 'a4-portrait')
  assert.equal(closestPageSize(3300, 2550), 'letter-landscape')
  assert.equal(closestPageSize(17, 22), 'letter-portrait')
})

test('a learner is in one state: completed first, then overdue, then started or not', () => {
  assert.equal(learnerState({ completed: true, overdue: true, started: true }), 'completed')
  assert.equal(learnerState({ completed: false, overdue: true, started: false }), 'overdue')
  assert.equal(learnerState({ completed: false, overdue: false, started: true }), 'in_progress')
  assert.equal(learnerState({ completed: false, overdue: false, started: false }), 'not_started')
})
