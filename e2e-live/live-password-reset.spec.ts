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

  test('a rate limit is explained', async ({ page }) => {
    await mockSupabase(page)
    await answerAuth(page, 'recover', () => ({ status: 429, json: { code: 'over_email_send_rate_limit', msg: 'rate limit' } }))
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
    await form.getByLabel('New password', { exact: true }).fill('short')
    await form.getByRole('button', { name: 'Save new password' }).click()
    expect(updates.filter((c) => c.method === 'PUT')).toHaveLength(0)
    await form.getByLabel('New password', { exact: true }).fill('a-long-new-password')
    await form.getByLabel('Confirm new password').fill('a-long-new-password')
    await form.getByRole('button', { name: 'Save new password' }).click()
    await expect(page.getByRole('heading', { name: 'Your password is changed' })).toBeFocused()
    expect(updates.find((c) => c.method === 'PUT')?.body).toMatchObject({ password: 'a-long-new-password' })
    expect(logouts.map((c) => new URL(c.url).searchParams.get('scope'))).toContain('others')
    await expect(page.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/my-courses')
  })
})
