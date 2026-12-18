// Unit tests for the Auth configuration checks: their guards and how they judge each server answer
// (no network). Run: node --test tests/api/auth-config-checks.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
const m = await import('./auth-config-checks.mjs')

const SITE = 'https://aqs-learning-staging.onrender.com'
const ok = { AQS_STAGING_API_URL: 'https://abcdefghijklmnopqrst.supabase.co', AQS_STAGING_PUBLISHABLE_KEY: 'sb_publishable_x', AQS_STAGING_SITE_URL: SITE }

test('guards: staging only, publishable key only, a bare https site origin', () => {
  assert.equal(m.checkInputs(ok), null)
  assert.match(m.checkInputs({ ...ok, AQS_STAGING_API_URL: 'https://eeoofujuouquhnxkpffs.supabase.co' }), /legacy/)
  assert.match(m.checkInputs({ ...ok, AQS_STAGING_PUBLISHABLE_KEY: 'sb_secret_x' }), /publishable/)
  assert.match(m.checkInputs({ ...ok, AQS_STAGING_SITE_URL: undefined }), /SITE_URL/)
  assert.match(m.checkInputs({ ...ok, AQS_STAGING_SITE_URL: 'http://aqs-learning-staging.onrender.com' }), /https origin/)
  assert.match(m.checkInputs({ ...ok, AQS_STAGING_SITE_URL: `${SITE}/auth/callback` }), /https origin/)
})

test('the probe address can never receive mail and the probe passwords are weak in exactly one way', () => {
  assert.match(m.PROBE_EMAIL, /@example\.invalid$/)
  assert.equal(m.SHORT_PASSWORD.length, 7)
  assert.match(m.SHORT_PASSWORD, /[a-z]/); assert.match(m.SHORT_PASSWORD, /[A-Z]/); assert.match(m.SHORT_PASSWORD, /[0-9]/)
  assert.equal(m.NO_CLASS_PASSWORD.length, 8)
  assert.doesNotMatch(m.NO_CLASS_PASSWORD, /[A-Z0-9]/)
})

const settings = { external: { email: true, google: true, linkedin_oidc: false, phone: false, anonymous_users: false },
  disable_signup: false, mailer_autoconfirm: false, saml_enabled: false }

test('settings: the staging answer of 18 Dec passes', () => {
  assert.ok(m.evaluateSettings(settings).every((r) => r.ok))
})

test('settings: LinkedIn or any third provider fails (SEC-17, D42)', () => {
  const r = m.evaluateSettings({ ...settings, external: { ...settings.external, linkedin_oidc: true } })
  assert.equal(r[0].ok, false)
  assert.equal(m.evaluateSettings({ ...settings, external: { ...settings.external, phone: true } })[0].ok, false)
  assert.equal(m.evaluateSettings({ ...settings, external: { email: true } })[0].ok, false)
})

test('settings: "Confirm email" off fails (email identities would count as verified at once)', () => {
  assert.equal(m.evaluateSettings({ ...settings, mailer_autoconfirm: true })[1].ok, false)
  assert.equal(m.evaluateSettings({ ...settings, mailer_autoconfirm: undefined })[1].ok, false)
})

test('settings: a missing or error answer fails every check', () => {
  assert.ok(m.evaluateSettings(null).every((r) => !r.ok))
  assert.ok(m.evaluateSettings({ message: 'No API key found in request' }).every((r) => !r.ok))
})

test('anonymous sign-up: refused passes, a session fails', () => {
  assert.equal(m.evaluateAnonymous({ status: 422, json: { error_code: 'anonymous_provider_disabled' } }).ok, true)
  assert.equal(m.evaluateAnonymous({ status: 200, json: { access_token: 'x' } }).ok, false)
})

test('password policy: the right weak_password reason passes; acceptance or another reason fails', () => {
  const weak = (reason) => ({ status: 422, json: { error_code: 'weak_password', weak_password: { reasons: [reason] } } })
  assert.equal(m.evaluatePassword(weak('length'), 'length', 'x').ok, true)
  assert.equal(m.evaluatePassword(weak('characters'), 'length', 'x').ok, false)
  assert.equal(m.evaluatePassword({ status: 200, json: { id: 'u' } }, 'length', 'x').ok, false)
  assert.equal(m.evaluatePassword({ status: 429, json: { error_code: 'over_request_rate_limit' } }, 'length', 'x').ok, false)
})

test('password policy: a CAPTCHA refusal is reported as masked, not as a pass of the policy', () => {
  const r = m.evaluatePassword({ status: 400, json: { error_code: 'captcha_failed' } }, 'length', 'policy')
  assert.equal(r.ok, true)
  assert.match(r.name, /masked by CAPTCHA/)
})

test('redirects: only the staging callback receives the error; localhost and foreign hosts fall back', () => {
  const cb = `${SITE}/auth/callback`
  assert.equal(m.evaluateRedirect(`${cb}#error=access_denied`, cb, SITE, true).ok, true)
  assert.equal(m.evaluateRedirect(`${SITE}/#error=access_denied`, 'http://localhost:5173/auth/callback', SITE, false).ok, true)
  assert.equal(m.evaluateRedirect('http://localhost:5173/auth/callback#error=x', 'http://localhost:5173/auth/callback', SITE, false).ok, false)
  assert.equal(m.evaluateRedirect('https://evil.example/auth/callback#e', 'https://evil.example/auth/callback', SITE, false).ok, false)
  assert.equal(m.evaluateRedirect(`${SITE}/#e`, cb, SITE, true).ok, false)
  assert.equal(m.evaluateRedirect(null, cb, SITE, true).ok, false)
})
