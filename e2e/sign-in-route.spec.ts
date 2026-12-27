import { expect, test, type Page } from '@playwright/test'

// D27 / D42: /sign-in is a development-only mock. It shows every sign-in method (Google,
// email; LinkedIn removed 15 Dec 2026), all inert: the page makes no sign-in, provider, API, session or storage call.
// A8 (23 November 2026, changed assertions): an inert option is disabled and named "(not available
// yet)", so nothing that cannot work is presented as available; it is no longer clickable or a Tab stop.

const DEMO_NOTICE = 'Demo only. Sign-in is not available yet. This page makes no sign-in or provider calls.'
const PLACEHOLDER = 'Hero photo placeholder (pending approved asset)'
const FOOTER_ITEMS = ['Privacy Policy', 'Terms', 'Learn about teaching.']

const googleButton = (page: Page) => page.getByRole('button', { name: 'Continue with Google' })

/** Presses Tab `count` times and returns the visible text of each focused element. */
async function tabThrough(page: Page, count: number) {
  const focused: string[] = []
  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab')
    focused.push(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''))
  }
  return focused
}

test.describe('sign-in demo route (development only)', () => {
  test('renders the heading, every sign-in option and the demo notice', async ({ page }) => {
    await page.goto('/sign-in')
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
    const options = page.getByRole('list', { name: 'Sign-in options' }).getByRole('button')
    await expect(options).toHaveText([
      'Continue with Google (not available yet)',
    ])
    // D42 amendment (15 Dec 2026, changed assertion): LinkedIn was removed; its button must not exist
    await expect(page.getByRole('button', { name: /LinkedIn/ })).toHaveCount(0)
    for (const option of await options.all()) await expect(option).toBeDisabled()
    // Phase A (A.1): the email form itself is the email option
    await expect(page.getByRole('form', { name: 'Sign in with email' })).toBeVisible()
    await expect(page.getByText(DEMO_NOTICE, { exact: true })).toBeVisible()
    await expect(page.getByText(PLACEHOLDER, { exact: true })).toHaveCount(0)
  })

  // Visual Excellence Direction A (24 December 2026, owner approval V2): the learner photo is replaced by
  // the AQS orbit artwork, which fills the ink side below the words.
  test('the ink side shows the AQS orbit artwork below the words, not a photo', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/sign-in')
    const side = page.getByRole('complementary', { name: 'About AQS E-Learning' })
    await expect(side.locator('img')).toHaveCount(0)
    const orbit = side.locator('[data-auth-orbit]')
    await expect(orbit).toBeVisible()
    await expect(orbit).toHaveAttribute('aria-hidden', 'true')
    await expect(orbit).toHaveCSS('background-image', /\/images\/auth\/orbit\.svg/)
    const headline = side.getByText('Learn at your pace, anywhere.')
    const [box, sideBox, words] = await Promise.all([orbit.boundingBox(), side.boundingBox(), headline.boundingBox()])
    if (!box || !sideBox || !words) throw new Error('missing layout box')
    expect(box.y).toBeGreaterThan(words.y + words.height)
    expect(box.height).toBeGreaterThan(300)
    expect(box.x + box.width).toBeLessThanOrEqual(sideBox.x + sideBox.width + 1)
  })

  test('below 900px the artwork is not downloaded', async ({ page }) => {
    const requests: string[] = []
    page.on('request', (request) => requests.push(request.url()))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/sign-in')
    await expect(page.getByRole('form', { name: 'Sign in with email' })).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(requests.filter((url) => url.includes('/images/auth/'))).toEqual([])
  })

  test('every option is inert, including the email form', async ({ page }) => {
    await page.goto('/sign-in')
    // Let the page finish loading its code and photo first: only requests caused by the controls count.
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
    await page.waitForLoadState('networkidle')
    const requests: string[] = []
    page.on('request', (request) => requests.push(request.url()))
    for (const name of ['Continue with Google']) {
      const option = page.getByRole('button', { name: `${name} (not available yet)` })
      await expect(option).toBeDisabled()
      await option.click({ force: true })
    }
    // Phase A (A.1): no toggle to click; the form is already shown
    const form = page.getByRole('form', { name: 'Sign in with email' })
    await expect(form.getByLabel('Email address')).toBeDisabled()
    await expect(form.getByLabel('Password', { exact: true })).toBeDisabled()
    await expect(form.getByRole('button', { name: 'Sign in (not available yet)' })).toBeDisabled()
    await page.waitForLoadState('networkidle')
    expect(page.url()).toMatch(/\/sign-in$/)
    expect(requests).toEqual([])
  })

  test('the Google button is inert: no navigation, request, session or storage write', async ({ page }) => {
    await page.goto('/sign-in')
    await expect(googleButton(page)).toBeVisible()

    const urlBefore = page.url()
    const storageState = () =>
      page.evaluate(() =>
        JSON.stringify({
          local: localStorage.length,
          session: sessionStorage.length,
          cookies: document.cookie,
        }),
      )
    const storageBefore = await storageState()

    const requests: string[] = []
    page.on('request', (request) => requests.push(request.url()))

    await expect(googleButton(page)).toBeDisabled()
    await googleButton(page).click({ force: true })
    await page.waitForLoadState('networkidle')

    expect(page.url()).toBe(urlBefore)
    expect(requests).toEqual([])
    expect(await storageState()).toBe(storageBefore)
  })

  test('keyboard focus never lands on an unavailable option or footer item', async ({ page }) => {
    await page.goto('/sign-in')
    await expect(googleButton(page)).toBeVisible()
    await expect(googleButton(page)).toHaveAccessibleName('Continue with Google (not available yet)')

    // A8: the disabled options are skipped; Tab reaches the "Create an account" link instead.
    const focused = await tabThrough(page, 8)
    for (const item of ['Continue with Google', ...FOOTER_ITEMS]) {
      expect(focused.some((text) => text.startsWith(item))).toBe(false)
    }
    expect(focused).toContain('Create an account')
  })

  test('unavailable footer items are marked unavailable and explained to screen readers', async ({ page }) => {
    await page.goto('/sign-in')
    const unavailable = page.locator('main [aria-disabled="true"]')
    await expect(unavailable).toHaveCount(3)
    for (const item of FOOTER_ITEMS) {
      await expect(unavailable.filter({ hasText: item })).toContainText('(not available yet)')
    }
  })
})

test.describe('sign-in demo route at mobile width', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  // 27 December 2026 (changed assertion): one title at every width, saying what the page is for.
  test('uses the same heading as on a wide screen', async ({ page }) => {
    await page.goto('/sign-in')
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  })

  test('has no horizontal overflow at 390px', async ({ page }) => {
    await page.goto('/sign-in')
    await expect(googleButton(page)).toBeVisible()
    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflows).toBe(false)
  })
})

test.describe('sign-in demo route at desktop width', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('has no horizontal overflow at 1440px', async ({ page }) => {
    await page.goto('/sign-in')
    await expect(googleButton(page)).toBeVisible()
    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflows).toBe(false)
  })
})
