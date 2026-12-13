import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { isAllowedLocalKey, isAllowedSessionKey } from '../../e2e-live/storage-allowlist.ts'

// Task 5-7: the list of allowed browser-storage keys must match what the installed sign-in library really
// writes. The browser test mocks Supabase, so it never runs the library's real sign-in code; this test does.
// On 8 December 2026 the real staging site kept `...-flow-<id>-code-verifier` and `...-flows-code-verifier`
// keys that the first version of the list did not allow.
const require = createRequire(import.meta.url)
const helpers = require('@supabase/auth-js/dist/main/lib/helpers.js')
const { PKCE_MAX_CONCURRENT_FLOWS } = require('@supabase/auth-js/dist/main/lib/constants.js')

const STORAGE_KEY = 'sb-txpaszokduxewyojrnmq-auth-token'

function memoryStorage() {
  const items = new Map()
  return {
    items,
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  }
}

test('every key the sign-in library writes for sign-ins in progress is on the allowed list', async () => {
  const storage = memoryStorage()
  // More sign-ins than the library keeps, so the oldest are evicted as well.
  for (let i = 0; i < PKCE_MAX_CONCURRENT_FLOWS + 2; i += 1) {
    await helpers.storePKCEVerifier(storage, STORAGE_KEY, `flow${i}AbCd-12_x`, `verifier-${i}`)
  }
  const keys = [...storage.items.keys()]
  assert.ok(keys.includes(`${STORAGE_KEY}-code-verifier`), 'the library still writes the older fixed key')
  assert.ok(keys.some((key) => key.includes('-flow-')), 'the library writes one key per sign-in in progress')
  assert.ok(keys.includes(`${STORAGE_KEY}-flows-code-verifier`), 'the library writes the list of sign-ins in progress')
  for (const key of keys) assert.ok(isAllowedLocalKey(key), `not on the allowed list: ${key}`)
})

test('the session key itself is allowed', () => {
  assert.ok(isAllowedLocalKey(STORAGE_KEY))
})

test('the list stays exact: other keys are refused', () => {
  for (const key of [
    'sb-txpaszokduxewyojrnmq-auth-token-extra',
    'sb-txpaszokduxewyojrnmq-auth-token-flow-a.b-code-verifier',
    'sb-txpaszokduxewyojrnmq-auth-token-flow--code-verifier-x',
    'sb-txpaszokduxewyojrnmq-auth-token-flow-abc-code-verifier', // shorter than the library allows
    `sb-txpaszokduxewyojrnmq-auth-token-flow-${'a'.repeat(65)}-code-verifier`, // longer than the library allows
    'aqs.video-position',
    'video-position:lesson-1',
    'analytics_id',
    'sb-other-project.example-auth-token',
  ]) {
    assert.equal(isAllowedLocalKey(key), false, `should not be allowed: ${key}`)
  }
  assert.ok(isAllowedSessionKey('aqs.invite-token'))
  assert.equal(isAllowedSessionKey('aqs.invite-token-2'), false)
})
