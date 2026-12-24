import { expect, test } from '@playwright/test'
import { mockSupabase } from './mock-supabase.js'

// Task 2-4: a return to /auth/callback with an error sends the person to sign-in with a plain
// message for the reason (cancelled, expired or failed), never with technical detail.
// Task 2-2: each provider's own logo on its button; the photo fills the navy side below the words.

for (const [label, query, text] of [
  ['cancelled', 'error=access_denied&error_description=The+user+denied+the+request', 'Sign-in was cancelled. Choose an option below when you are ready.'],
  ['expired', 'error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', 'That sign-in link has expired or was already used. Sign in again to get a new one.'],
  ['failed', 'error=server_error&error_description=Unexpected+failure', 'We couldn’t sign you in. Please try again.'],
] as const) {
  test(`a ${label} sign-in shows its own message and keeps the next page`, async ({ page }) => {
    await mockSupabase(page)
    await page.goto(`/auth/callback?next=%2Fmy-courses&${query}`)
    await expect(page).toHaveURL(new RegExp(`/sign-in\\?error=${label}&next=%2Fmy-courses$`))
    await expect(page.getByText(text, { exact: true })).toBeVisible()
    // No provider wording or codes reach the page
    await expect(page.getByText(/denied|invalid|Unexpected|otp|server_error/i)).toHaveCount(0)
  })
}

// Found on staging, 8 Dec 2026: when the sign-in state has expired, Supabase cannot tell where the
// sign-in started and returns the person to the site's base address with the error. They must still
// get the plain message, on the sign-in page, and no technical words.
for (const [where, url] of [
  ['query', '/?error=invalid_request&error_code=bad_oauth_state&error_description=OAuth+state+has+expired'],
  ['fragment', '/#error=invalid_request&error_code=bad_oauth_state&error_description=OAuth+state+has+expired'],
] as const) {
  test(`an expired sign-in returned to the home page (error in the ${where}) goes to sign-in with the expired message`, async ({ page }) => {
    await mockSupabase(page)
    await page.goto(url)
    await expect(page).toHaveURL(/\/sign-in\?error=expired$/)
    await expect(page.getByText('That sign-in link has expired or was already used. Sign in again to get a new one.', { exact: true })).toBeVisible()
    await expect(page.getByText(/oauth|state has expired|invalid_request|bad_oauth/i)).toHaveCount(0)
  })
}

test("the site's own ?error= links are not taken over", async ({ page }) => {
  await mockSupabase(page)
  await page.goto('/forgot-password?error=expired')
  await expect(page).toHaveURL(/\/forgot-password\?error=expired$/)
  await page.goto('/catalog?error=expired')
  await expect(page).toHaveURL(/\/catalog\?error=expired$/)
})

test('a cancelled sign-in is information, not an alert', async ({ page }) => {
  await mockSupabase(page)
  await page.goto('/sign-in?error=cancelled')
  await expect(page.getByRole('status').filter({ hasText: 'Sign-in was cancelled.' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('each provider button shows its own logo, hidden from screen readers', async ({ page }) => {
  await mockSupabase(page)
  await page.goto('/sign-in')
  const google = page.getByRole('button', { name: 'Continue with Google' })
  await expect(google.locator('svg[aria-hidden="true"]')).toHaveCount(1)
  await expect(google.locator('svg path')).toHaveCount(4)
  // D42 amendment (15 Dec 2026, changed assertion): LinkedIn was removed, so there is no LinkedIn button or logo
  await expect(page.getByRole('button', { name: /LinkedIn/ })).toHaveCount(0)
  // The email option is not a provider: no logo
  await expect(page.getByRole('button', { name: 'Sign in with Email' }).locator('svg')).toHaveCount(0)
})

// Visual Excellence Direction A (24 December 2026, owner approval V2): the photo is replaced by the AQS orbit
// artwork, centred in the ink side below the words and never cropped.
test('the sign-in artwork sits in the ink side below the words, centred, with no photo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockSupabase(page)
  await page.goto('/sign-in')
  const side = page.getByRole('complementary', { name: 'About AQS E-Learning' })
  await expect(side.getByRole('img')).toHaveCount(0)
  const orbit = side.locator('[data-auth-orbit]')
  await expect(orbit).toBeVisible()
  await expect(orbit).toHaveCSS('background-image', /orbit\.svg/)
  await expect(orbit).toHaveCSS('background-size', 'contain')
  const [sideBox, artBox, headlineBox] = await Promise.all([
    side.boundingBox(),
    orbit.boundingBox(),
    side.getByText('Learn at your pace, anywhere.').boundingBox(),
  ])
  if (!sideBox || !artBox || !headlineBox) throw new Error('missing layout box')
  expect(artBox.y).toBeGreaterThan(headlineBox.y + headlineBox.height)
  expect(Math.abs(artBox.x + artBox.width / 2 - (sideBox.x + sideBox.width / 2))).toBeLessThanOrEqual(2)
  expect(artBox.y + artBox.height).toBeLessThanOrEqual(sideBox.y + sideBox.height)
  expect(artBox.height).toBeGreaterThan(300)
})

test('sign-in and sign-up each show one sign-in notice, the one from the legal footer (task 2-3)', async ({ page }) => {
  await mockSupabase(page)
  for (const path of ['/sign-in', '/sign-up']) {
    await page.goto(path)
    await expect(page.locator('[data-provisional]')).toHaveCount(1)
    await expect(page.getByRole('link', { name: 'Terms of Use' })).toHaveCount(1)
    await expect(page.getByRole('link', { name: 'Privacy Policy' })).toHaveCount(1)
  }
})
