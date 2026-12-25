import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recoveryTokens } from '../../src/lib/recovery-link.ts'

/* A password link sent from the Supabase dashboard returns to the home page with its session after `#`. */

test('a recovery link gives its session', () => {
  assert.deepEqual(recoveryTokens('#access_token=a.b.c&expires_in=3600&refresh_token=r1&token_type=bearer&type=recovery'), { accessToken: 'a.b.c', refreshToken: 'r1' })
})

test('no other kind of link does', () => {
  for (const type of ['magiclink', 'invite', 'signup', 'email_change', '']) {
    assert.equal(recoveryTokens(`#access_token=a.b.c&refresh_token=r1&type=${type}`), null, type)
  }
  assert.equal(recoveryTokens('#access_token=a.b.c&refresh_token=r1'), null)
})

test('an incomplete link, an error or an ordinary page address does not', () => {
  assert.equal(recoveryTokens('#access_token=a.b.c&type=recovery'), null)
  assert.equal(recoveryTokens('#refresh_token=r1&type=recovery'), null)
  assert.equal(recoveryTokens('#error=access_denied&error_code=otp_expired'), null)
  assert.equal(recoveryTokens('#main-content'), null)
  assert.equal(recoveryTokens(''), null)
})
