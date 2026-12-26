// Unit tests for the domain state label (P4, 4-5/4-6): src/live/domain-state.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { domainState } from '../../src/live/domain-state.ts'

test('domain state: not verified, joining off, paused, on', () => {
  assert.deepEqual(domainState({ verifiedAt: null, admissionEnabled: false, admissionPaused: false }), { label: 'Not verified', tone: 'warning' })
  assert.deepEqual(domainState({ verifiedAt: '2026-11-19', admissionEnabled: false, admissionPaused: false }), { label: 'Verified, joining is off', tone: 'neutral' })
  assert.deepEqual(domainState({ verifiedAt: '2026-11-19', admissionEnabled: true, admissionPaused: true }), { label: 'Joining is paused', tone: 'warning' })
  assert.deepEqual(domainState({ verifiedAt: '2026-11-19', admissionEnabled: true, admissionPaused: false }), { label: 'People can join', tone: 'success' })
})
