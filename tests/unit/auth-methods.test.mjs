import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AUTH_METHOD_ORDER, OAUTH_PROVIDER_LABELS, isOAuthProvider, parseAuthMethods } from '../../src/lib/auth-methods.ts'
import { readFileSync } from 'node:fs'
import {
  NEW_PASSWORD_HINT,
  PASSWORD_MIN_LENGTH,
  confirmPasswordError,
  emailError,
  existingPasswordError,
  fullNameError,
  newPasswordError,
} from '../../src/lib/auth-validation.ts'
import { friendlyAuthError } from '../../src/lib/auth-errors.ts'

// D42: which sign-in methods a deployment offers, the form checks and the plain error messages.

test('Google only when nothing is switched on, and Google is always offered', () => {
  assert.deepEqual(parseAuthMethods(undefined), ['google'])
  assert.deepEqual(parseAuthMethods(''), ['google'])
  assert.deepEqual(parseAuthMethods('email'), ['google', 'email'])
})

test('methods come back in display order, de-duplicated, case and spaces ignored, unknown names dropped', () => {
  // D42 amendment (15 Dec 2026, changed assertion): linkedin_oidc is now an unknown name and is dropped
  assert.deepEqual(parseAuthMethods(' Email, linkedin_oidc ,APPLE,google,email,twitter'), ['google', 'email'])
})

// D42 amendment (15 December 2026, changed assertions): LinkedIn removed; Google and email remain.
test('D42 as amended 15 December 2026: Google, then email, with their labels', () => {
  assert.deepEqual(AUTH_METHOD_ORDER, ['google', 'email'])
  assert.deepEqual(OAUTH_PROVIDER_LABELS, { google: 'Google' })
  assert.deepEqual(parseAuthMethods('google,email'), ['google', 'email'])
  assert.equal(isOAuthProvider('google'), true)
  assert.equal(isOAuthProvider('email'), false)
})

test('Apple, Facebook and LinkedIn (either id) are never offered, even when a deployment still lists them', () => {
  assert.deepEqual(parseAuthMethods('facebook'), ['google'])
  assert.deepEqual(parseAuthMethods('apple'), ['google'])
  assert.deepEqual(parseAuthMethods('google,apple,facebook,email'), ['google', 'email'])
  assert.deepEqual(parseAuthMethods('google,apple,linkedin_oidc,email'), ['google', 'email'])
  assert.deepEqual(parseAuthMethods('linkedin'), ['google'])
  assert.deepEqual(parseAuthMethods('LinkedIn_OIDC'), ['google'])
})

test('malformed settings fall back safely to the methods that are named correctly, never to none', () => {
  assert.deepEqual(parseAuthMethods(null), ['google'])
  assert.deepEqual(parseAuthMethods(' , ,, '), ['google'])
  assert.deepEqual(parseAuthMethods('apple;email'), ['google'])
  assert.deepEqual(parseAuthMethods('"apple","email"'), ['google'])
})

test('email addresses', () => {
  assert.equal(emailError(''), 'Enter your email address.')
  assert.match(emailError('ada@') ?? '', /valid email/)
  assert.match(emailError('ada example.test') ?? '', /valid email/)
  assert.equal(emailError('  ada@example.test  '), null)
})

test('new passwords: 8 to 72 bytes', () => {
  assert.equal(newPasswordError(''), 'Enter a password.')
  assert.equal(newPasswordError('Abcdef1'), 'Use at least 8 characters.')
  assert.equal(newPasswordError('Abcdefg1'), null)
  assert.equal(newPasswordError('Aa1' + 'a'.repeat(69)), null)
  assert.equal(newPasswordError('a'.repeat(73)), 'Use at most 72 characters.')
  // 36 two-byte characters are 72 bytes; 37 are too many for bcrypt
  assert.equal(newPasswordError('Aa1' + 'é'.repeat(34)), null)
  assert.equal(newPasswordError('Aa1' + 'é'.repeat(35)), 'Use at most 72 characters.')
})

// UAT-D12, D46 (owner, 25 December 2026): the minimum stays 8 characters, not 12.
test('UAT-D12: the minimum is 8 characters; 8 and longer pass the length check', () => {
  assert.equal(PASSWORD_MIN_LENGTH, 8)
  assert.match(NEW_PASSWORD_HINT, /^At least 8 characters,/)
  for (const short of ['Abcdef1', 'Aa1', 'A1b']) assert.equal(newPasswordError(short), 'Use at least 8 characters.', short)
  for (const ok of ['Abcdefg1', 'Abcdef12', '12345Abc', 'Abcdefgh1', 'Abcdefghij1', 'Abcdefghij12', 'Correct Horse 9 battery']) {
    assert.equal(newPasswordError(ok), null, `${ok.length} characters`)
  }
})

test('UAT-D12: the other password rules are unchanged at 8 characters and above', () => {
  for (const weak of ['abcdefgh', 'ABCDEFG1', 'abcdefg1', 'Abcdefgh', '12345678', 'abcdefghijkl']) {
    assert.equal(newPasswordError(weak), 'Use upper-case and lower-case letters and at least one number.', weak)
  }
  assert.equal(newPasswordError('Aa1' + 'a'.repeat(70)), 'Use at most 72 characters.')
  assert.equal(newPasswordError(''), 'Enter a password.')
})

test('UAT-D12: the repository Auth configuration asks for the same minimum and character classes', () => {
  const auth = readFileSync(new URL('../../supabase/config.toml', import.meta.url), 'utf8')
  assert.match(auth, new RegExp(`^minimum_password_length = ${PASSWORD_MIN_LENGTH}$`, 'm'))
  assert.match(auth, /^password_requirements = "lower_upper_letters_digits"$/m)
})

test('confirmation, name and sign-in password', () => {
  assert.equal(confirmPasswordError('secret-1', ''), 'Enter the password again.')
  assert.equal(confirmPasswordError('secret-1', 'secret-2'), 'The passwords do not match.')
  assert.equal(confirmPasswordError('secret-1', 'secret-1'), null)
  assert.equal(fullNameError('   '), 'Enter your full name.')
  assert.equal(fullNameError('Ada Learner'), null)
  // Signing in reveals no password rule: any non-empty value is sent
  assert.equal(existingPasswordError('x'), null)
  assert.equal(existingPasswordError(''), 'Enter your password.')
})

test('error messages are plain and never confirm that an address has an account', () => {
  assert.match(friendlyAuthError('invalid_credentials', 'sign-in'), /email address or password is not right/)
  assert.match(friendlyAuthError('email_not_confirmed', 'sign-in'), /Confirm your email address/)
  const existing = friendlyAuthError('user_already_exists', 'sign-up')
  assert.equal(existing, friendlyAuthError('something_else', 'sign-up'))
  assert.doesNotMatch(existing, /already (registered|exists|in use)/i)
  assert.match(friendlyAuthError('over_email_send_rate_limit', 'sign-up'), /Too many attempts/)
  assert.match(friendlyAuthError('provider_disabled', 'provider'), /not available right now/)
  assert.match(friendlyAuthError(null, 'provider'), /couldn’t open that sign-in option/)
})

test('new passwords follow the free Supabase policy: lower-case, upper-case and a digit (7 December 2026)', () => {
  for (const weak of ['12345678', 'abcdefgh', 'ABCDEFGH', 'abcdefg1', 'ABCDEFG1', 'Abcdefgh']) {
    assert.equal(newPasswordError(weak), 'Use upper-case and lower-case letters and at least one number.', weak)
  }
  assert.equal(newPasswordError('Learning2026'), null)
})

