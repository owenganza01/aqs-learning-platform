import { expect, test, type Page, type Route } from '@playwright/test'
import { API, mockSupabase, sessionTables, signIn } from './mock-supabase.js'

// WP-C (P7, CFI-8): "Forgot your password?" and "Choose a new password", against a MOCKED Supabase
// Auth API. These tests prove the screens call the right auth actions with the right values; they are
// not evidence that password reset works on a hosted project (that is checked on staging in P7).

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }

/** Answers one Auth endpoint and records each request's URL, method and JSON body. */
async function answerAuth(page: Page, path: string, answer: () => { status: number; json: unknown }) {
  const calls: { url: string; method: string; body: Record<string, unknown> }[] = []
  await page.route(`${API}/auth/v1/${path}**`, (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    calls.push({ url: route.request().url(), method: route.request().method(), body: (route.request().postDataJSON() ?? {}) as Record<string, unknown> })
    const { status, json } = answer()
    return route.fulfill({ status, headers: cors, json })
  })
  return calls
}

test.describe('forgot password', () => {
  test('the sign-in page links to it, keeping the return path', async ({ page }) => {
    await mockSupabase(page)
    await page.goto('/sign-in?next=%2Fmy-courses')
    await expect(page.getByRole('link', { name: 'Forgot your password?' })).toHaveAttribute('href', '/forgot-password?next=%2Fmy-courses')
  })

  test('it checks the address, sends the link to the callback, and never says whether the account exists', async ({ page }) => {
    await mockSupabase(page)
    const calls = await answerAuth(page, 'recover', () => ({ status: 200, json: {} }))
    await page.goto('/forgot-password?next=%2Fmy-courses')
    const form = page.getByRole('form', { name: 'Reset your password' })
    await form.getByRole('button', { name: 'Send reset link' }).click()
    await expect(form.getByText('Enter your email address.')).toBeVisible()
    expect(calls).toHaveLength(0)
    await form.getByLabel('Email address').fill('  ada@example.test ')
    await form.getByRole('button', { name: 'Send reset link' }).click()
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeFocused()
    await expect(page.getByText('If ada@example.test has an AQS account with a password')).toBeVisible()
    expect(calls).toHaveLength(1)
    expect(calls[0].body.email).toBe('ada@example.test')
    const redirect = new URL(new URL(calls[0].url).searchParams.get('redirect_to') ?? '')
    expect(redirect.pathname).toBe('/auth/callback')
    expect(redirect.searchParams.get('next')).toBe('/reset-password?next=%2Fmy-courses')
  })

  test('an unknown address gets the same message as a known one', async ({ page }) => {
    await mockSupabase(page)
    await answerAuth(page, 'recover', () => ({ status: 200, json: {} }))
    await page.goto('/forgot-password')
    await page.getByLabel('Email address').fill('nobody@example.test')
    await page.getByRole('button', { name: 'Send reset link' }).click()
    await expect(page.getByText('If nobody@example.test has an AQS account with a password')).toBeVisible()
  })

  // 30 December 2026: a link was asked for in one browser and opened in another, which uses it up. The warning was
  // only in the side panel, which narrow windows and phones don't show.
  for (const width of [390, 726, 1280]) {
    test(`at ${width} px it says to open the link in this browser, before anyone leaves for their inbox`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await mockSupabase(page)
      await answerAuth(page, 'recover', () => ({ status: 200, json: {} }))
      await page.goto('/forgot-password')
      await page.getByLabel('Email address').fill('ada@example.test')
      await page.getByRole('button', { name: 'Send reset link' }).click()
      await expect(page.getByRole('main').getByText('Open it in this browser')).toBeVisible()
    })
  }

  test('a rate limit is explained', async ({ page }) => {
    await mockSupabase(page)
    await answerAuth(page, 'recover', () => ({ status: 429, json: { code: 429, error_code: 'over_email_send_rate_limit', msg: 'For security purposes, you can only request this after 33 seconds.' } }))
    await page.goto('/forgot-password')
    await page.getByLabel('Email address').fill('ada@example.test')
    await page.getByRole('button', { name: 'Send reset link' }).click()
    await expect(page.getByRole('alert')).toContainText('Too many attempts. Wait a few minutes and try again.')
  })
})

test.describe('choose a new password', () => {
  test('without a session the link is explained and a new one offered', async ({ page }) => {
    await mockSupabase(page)
    await page.goto('/reset-password')
    await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Send a new link' })).toHaveAttribute('href', '/forgot-password')
  })

  test('it checks the new password, saves it, and signs out the other sessions', async ({ page }) => {
    await signIn(page)
    await mockSupabase(page, { tables: sessionTables() })
    const updates = await answerAuth(page, 'user', () => ({ status: 200, json: { id: 'u', email: 'ada@example.test' } }))
    const logouts = await answerAuth(page, 'logout', () => ({ status: 204, json: {} }))
    await page.goto('/reset-password?next=%2Fmy-courses')
    const form = page.getByRole('form', { name: 'Choose a new password' })
    for (const rule of ['8 characters or more', 'Upper-case and lower-case letters', 'A number']) await expect(form.getByText(rule, { exact: true }).first()).toBeVisible()
    await form.getByLabel('New password', { exact: true }).fill('short')
    await form.getByRole('button', { name: 'Save new password' }).click()
    expect(updates.filter((c) => c.method === 'PUT')).toHaveLength(0)
    // Long enough but without the required character mix (the staging policy): refused before sending.
    await form.getByLabel('New password', { exact: true }).fill('alllowercase')
    await form.getByRole('button', { name: 'Save new password' }).click()
    await expect(form.getByText('Use upper-case and lower-case letters and at least one number.')).toBeVisible()
    expect(updates.filter((c) => c.method === 'PUT')).toHaveLength(0)
    await form.getByLabel('New password', { exact: true }).fill('A-long-new-password1')
    await form.getByRole('button', { name: 'Save new password' }).click()
    await expect(page.getByRole('heading', { name: 'Your password is changed' })).toBeFocused()
    expect(updates.find((c) => c.method === 'PUT')?.body).toMatchObject({ password: 'A-long-new-password1' })
    expect(logouts.map((c) => new URL(c.url).searchParams.get('scope'))).toContain('others')
    await expect(page.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/my-courses')
  })
})

test.describe('links from emails that cannot be finished here', () => {
  test('an expired or used password link offers a new link on the forgot-password page', async ({ page }) => {
    await mockSupabase(page)
    await page.goto('/auth/callback?next=%2Freset-password&error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')
    await expect(page).toHaveURL(/\/forgot-password\?error=expired$/)
    await expect(page.getByRole('alert')).toContainText('That password link has expired or was already used.')
    await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible()
  })

  test('a password link opened in another browser explains that it only works where it was asked for', async ({ page }) => {
    await mockSupabase(page)
    // A code with no matching verifier in this browser: the client refuses it before any request.
    await page.goto('/auth/callback?next=%2Freset-password&code=11111111-2222-4333-8444-555555555555')
    await expect(page).toHaveURL(/\/reset-password$/)
    await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
    await expect(page.getByText('only work in the browser or app where you asked for them')).toBeVisible()
    // The link is used up by now, so opening it again elsewhere would fail too: the way on is a new one, opened here.
    await expect(page.getByText('Ask for a new one here, then open it in this same browser.')).toBeVisible()
  })

  test('a confirmation link opened on another device says the address is confirmed and asks to sign in', async ({ page }) => {
    await mockSupabase(page)
    await page.goto('/auth/callback?next=%2Fmy-courses&code=11111111-2222-4333-8444-555555555555')
    await expect(page).toHaveURL(/\/sign-in\?error=other-device&next=%2Fmy-courses$/)
    await expect(page.getByText('If you have just confirmed your email address, it worked. This is a different browser from the one you signed up in, so please sign in below.')).toBeVisible()
    await expect(page.getByText('We couldn’t sign you in. Please try again.')).toHaveCount(0)
  })
})

/*
 * Reproduced on staging, 24 December 2026: a password link sent from the Supabase dashboard names no
 * return page, so it opens the home page with a finished recovery session after `#`.
 */
test.describe('a password link that opens the home page', () => {
  const LEARNER = { id: '00000000-0000-4000-8000-0000000000b2', email: 'zz-learner@example.test' }
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: LEARNER.id, email: LEARNER.email, exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })}.${Buffer.from('signature').toString('base64url')}`
  const link = `/#access_token=${token}&expires_in=3600&refresh_token=one-time-refresh&token_type=bearer&type=recovery`
  const learner = { id: LEARNER.id, email: LEARNER.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-10-01T00:00:00Z' }

  test('it opens the form, keeps nothing in the address, and changes that account’s password', async ({ page }) => {
    await mockSupabase(page, { tables: sessionTables() })
    const user = await answerAuth(page, 'user', () => ({ status: 200, json: learner }))
    const logouts = await answerAuth(page, 'logout', () => ({ status: 204, json: {} }))
    await page.goto(link)
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
    await expect(page).toHaveURL(/\/reset-password$/)
    expect(await page.evaluate(() => location.href)).not.toContain('access_token')
    await expect(page.getByText(LEARNER.email)).toBeVisible()
    await page.getByLabel('New password', { exact: true }).fill('A-long-new-password1')
    await page.getByRole('button', { name: 'Save new password' }).click()
    await expect(page.getByRole('heading', { name: 'Your password is changed' })).toBeFocused()
    expect(user.filter((c) => c.method === 'PUT').map((c) => c.body.password)).toEqual(['A-long-new-password1'])
    expect(logouts.map((c) => new URL(c.url).searchParams.get('scope'))).toContain('others')
    // Going back never returns to an address that holds the session.
    await page.goBack().catch(() => null)
    expect(page.url()).not.toContain('access_token')
  })

  test('with someone else signed in, the form is for the link’s account', async ({ page }) => {
    await signIn(page)
    await mockSupabase(page, { tables: sessionTables() })
    await answerAuth(page, 'user', () => ({ status: 200, json: learner }))
    await page.goto(link)
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
    await expect(page.getByText(LEARNER.email)).toBeVisible()
    await expect(page.getByText('ada@example.test')).toHaveCount(0)
  })

  test('when the link is refused, it offers a new one, also with someone else signed in', async ({ page }) => {
    await signIn(page)
    await mockSupabase(page, { tables: sessionTables() })
    await answerAuth(page, 'user', () => ({ status: 403, json: { code: 403, error_code: 'session_not_found', msg: 'Session not found' } }))
    await page.goto(link)
    await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Send a new link' })).toHaveAttribute('href', '/forgot-password')
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toHaveCount(0)
  })

  test('a session of any other kind in the address is still refused', async ({ page }) => {
    await mockSupabase(page)
    await page.goto(link.replace('type=recovery', 'type=magiclink'))
    await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('sb-127-auth-token'))).toBeNull()
  })
})

test('a password link opened in another browser never offers the form for the person signed in there', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: sessionTables() })
  await page.goto('/auth/callback?next=%2Freset-password&code=11111111-2222-4333-8444-555555555555')
  await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toHaveCount(0)
})

test('the app’s own password link opens the form for the account it was sent to', async ({ page }) => {
  await signIn(page)
  await page.addInitScript(() => localStorage.setItem('sb-127-auth-token-code-verifier', JSON.stringify('a-verifier/recovery')))
  await mockSupabase(page, { tables: sessionTables() })
  const exchanges = await answerAuth(page, 'token', () => ({
    status: 200,
    json: {
      access_token: 'learner-access', refresh_token: 'learner-refresh', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: '00000000-0000-4000-8000-0000000000b2', email: 'zz-learner@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-10-01T00:00:00Z' },
    },
  }))
  await page.goto('/auth/callback?next=%2Freset-password&code=11111111-2222-4333-8444-555555555555')
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
  await expect(page.getByText('zz-learner@example.test')).toBeVisible()
  expect(exchanges.map((c) => c.body.auth_code)).toEqual(['11111111-2222-4333-8444-555555555555'])
})
