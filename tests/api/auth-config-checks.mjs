// =============================================================================
// AQS Learning Platform: signed-out Supabase Auth configuration checks against STAGING
// (D42 providers, "Confirm email", the password policy and the redirect allow-list).
//
// The Auth settings live in the hosted dashboard, not in the repository, so a change there is invisible
// to CI. These checks ask the Auth server itself. Every probe is one that the server refuses BEFORE it
// creates a user or sends an email:
//   1. /auth/v1/settings: providers are exactly email and Google; "Confirm email" is on; sign-up is open.
//   2. Anonymous sign-up ({}): refused (anonymous_provider_disabled).
//   3. Sign-up with a 7-character password, then with 8 lower-case letters, for a reserved
//      @example.invalid address: refused as weak_password (length, then character classes).
//      If the password policy were ever lowered, probe 3 could create one unconfirmed user at an
//      undeliverable address; the check then fails loudly so the setting is put back.
//   4. /auth/v1/verify with a made-up recovery token and three redirect targets: Auth sends the error back
//      to the staging callback only; localhost and a foreign host fall back to the site URL.
//   If Auth ever answers probe 3 with captcha_failed (a CAPTCHA refuses before the password check), the
//   password checks are reported as masked rather than passed silently.
// Not checkable signed out: magic links (the probe would email a real account), "Secure password change"
// and "Require current password" (need a signed-in session). The dashboard re-read covers those.
//
// Required: AQS_STAGING_API_URL (https://<ref>.supabase.co), AQS_STAGING_PUBLISHABLE_KEY (sb_publishable_...),
//           AQS_STAGING_SITE_URL (https://aqs-learning-staging.onrender.com)
// Run: node tests/api/auth-config-checks.mjs    Exit code 0 only if every check passes. Never prints the key.
// =============================================================================
import { pathToFileURL } from 'node:url'
import { checkTarget } from './staging-checks.mjs'

export const PROBE_EMAIL = 'zz-auth-config-probe@example.invalid'
export const SHORT_PASSWORD = 'Abcdef1' // 7 characters, all three classes: refused on length only
export const NO_CLASS_PASSWORD = 'abcdefgh' // 8 characters, lower-case only: refused on character classes only
export const ALLOWED_PROVIDERS = ['email', 'google']

export function checkInputs(env) {
  const problem = checkTarget(env.AQS_STAGING_API_URL, env.AQS_STAGING_PUBLISHABLE_KEY)
  if (problem) return problem
  let site
  try {
    site = new URL(env.AQS_STAGING_SITE_URL ?? '')
  } catch {
    return 'Set AQS_STAGING_SITE_URL to the staging site origin.'
  }
  if (site.protocol !== 'https:' || site.pathname !== '/' || site.search || site.hash) {
    return 'AQS_STAGING_SITE_URL must be an https origin with no path.'
  }
  return null
}

/** Probe 1: the public settings document. */
export function evaluateSettings(settings) {
  const enabled = Object.entries(settings?.external ?? {}).filter(([, on]) => on === true).map(([name]) => name).sort()
  return [
    { name: 'only the email and Google providers are enabled (no LinkedIn, phone, SAML, anonymous)',
      ok: JSON.stringify(enabled) === JSON.stringify(ALLOWED_PROVIDERS), detail: enabled.join(',') },
    { name: '"Confirm email" is on (email/password identities count as verified only after confirmation)',
      ok: settings?.mailer_autoconfirm === false, detail: String(settings?.mailer_autoconfirm) },
    { name: 'SAML is off', ok: settings?.saml_enabled === false, detail: String(settings?.saml_enabled) },
    { name: 'email sign-up is open (D42: Google and email with password)', ok: settings?.disable_signup === false,
      detail: String(settings?.disable_signup) },
  ]
}

const code = (res) => res?.json?.error_code ?? res?.json?.code ?? null

/** Probe 2: anonymous sign-up. */
export function evaluateAnonymous(res) {
  const c = code(res)
  return { name: 'anonymous sign-in is refused', ok: c === 'anonymous_provider_disabled' || c === 'captcha_failed',
    detail: `${res?.status} ${c}` }
}

/** Probe 3: password policy. With CAPTCHA on, Auth refuses before the password check: reported as masked. */
export function evaluatePassword(res, reason, label) {
  const c = code(res)
  if (c === 'captcha_failed') return { name: `${label}: masked by CAPTCHA (refused before the password check)`, ok: true, detail: c }
  const reasons = res?.json?.weak_password?.reasons ?? []
  return { name: label, ok: res?.status === 422 && c === 'weak_password' && reasons.includes(reason), detail: `${res?.status} ${c} ${reasons.join(',')}` }
}

/** Probe 4: where Auth sends a failed verification. Only the allow-listed callback may receive it. */
export function evaluateRedirect(location, requested, siteUrl, expectAllowed) {
  const target = (location ?? '').split('#')[0].split('?')[0]
  const site = siteUrl.replace(/\/+$/, '')
  const ok = expectAllowed ? target === requested : target.replace(/\/+$/, '') === site
  return { name: expectAllowed ? `the staging callback is allowed (${requested})` : `a non-allow-listed redirect falls back to the site URL (${requested})`,
    ok, detail: target }
}

async function main() {
  const env = process.env
  const problem = checkInputs(env)
  if (problem) {
    console.error(`Refusing to run: ${problem}`)
    process.exit(2)
  }
  const AUTH = env.AQS_STAGING_API_URL.replace(/\/+$/, '') + '/auth/v1'
  const KEY = env.AQS_STAGING_PUBLISHABLE_KEY
  const SITE = env.AQS_STAGING_SITE_URL.replace(/\/+$/, '')

  async function call(method, path, body) {
    const res = await fetch(AUTH + path, {
      method,
      redirect: 'manual',
      headers: { apikey: KEY, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    let json = null
    try { json = text ? JSON.parse(text) : null } catch { json = null }
    return { status: res.status, json, location: res.headers.get('location') }
  }

  const results = []
  results.push(...evaluateSettings((await call('GET', '/settings')).json))
  results.push(evaluateAnonymous(await call('POST', '/signup', {})))
  results.push(evaluatePassword(await call('POST', '/signup', { email: PROBE_EMAIL, password: SHORT_PASSWORD }), 'length',
    'a 7-character password is refused (minimum 8)'))
  results.push(evaluatePassword(await call('POST', '/signup', { email: PROBE_EMAIL, password: NO_CLASS_PASSWORD }), 'characters',
    'a password without upper-case letters and digits is refused'))
  const targets = [[`${SITE}/auth/callback`, true], ['http://localhost:5173/auth/callback', false], ['https://evil.example/auth/callback', false]]
  for (const [target, allowed] of targets) {
    const res = await call('GET', `/verify?type=recovery&token=zz-invalid-probe&redirect_to=${encodeURIComponent(target)}`)
    results.push(evaluateRedirect(res.location, target, SITE, allowed))
  }

  let failed = 0
  for (const r of results) {
    if (!r.ok) failed += 1
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `  [${r.detail}]`}`)
  }
  console.log(`\n${results.length - failed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
