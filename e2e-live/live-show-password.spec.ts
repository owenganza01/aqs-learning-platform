import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { API, mockSupabase, sessionTables, signIn } from './mock-supabase.js'

// Every password box has an eye button that shows or hides what was typed (owner, 26 December 2026).

type Case = { path: string; form: string; label: string; button: string; signedIn?: boolean }
const BOXES: Case[] = [
  { path: '/sign-in', form: 'Sign in with email', label: 'Password', button: 'password' },
  { path: '/sign-up', form: 'Sign up with email', label: 'Password', button: 'password' },
  { path: '/sign-up', form: 'Sign up with email', label: 'Confirm password', button: 'confirm password' },
  { path: '/reset-password', form: 'Choose a new password', label: 'New password', button: 'new password', signedIn: true },
  { path: '/reset-password', form: 'Choose a new password', label: 'Confirm new password', button: 'confirm new password', signedIn: true },
]

async function open(page: Page, path: string, signedIn = false) {
  if (signedIn) await signIn(page)
  await mockSupabase(page, signedIn ? { tables: sessionTables() } : undefined)
  await page.goto(path)
}

for (const width of [390, 1440]) {
  test.describe(`show password at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    for (const box of BOXES) {
      test(`${box.path}: "${box.label}" can be shown and hidden again`, async ({ page }) => {
        await open(page, box.path, box.signedIn)
        const form = page.getByRole('form', { name: box.form })
        const input = form.getByLabel(box.label, { exact: true })
        const show = form.getByRole('button', { name: `Show ${box.button}`, exact: true })
        await input.fill('Typed-Passw0rd')
        await expect(input).toHaveAttribute('type', 'password')

        await show.click()
        await expect(input).toHaveAttribute('type', 'text')
        await expect(input).toHaveValue('Typed-Passw0rd')
        await form.getByRole('button', { name: `Hide ${box.button}`, exact: true }).click()
        await expect(input).toHaveAttribute('type', 'password')
        await expect(input).toHaveValue('Typed-Passw0rd')

        // Inside the box, and big enough for a thumb.
        const [a, b] = [await input.boundingBox(), await show.boundingBox()]
        expect(b!.width).toBeGreaterThanOrEqual(44)
        expect(b!.height).toBeGreaterThanOrEqual(44)
        expect(b!.x + b!.width).toBeLessThanOrEqual(a!.x + a!.width + 1)
      })
    }
  })
}

test('the button works from the keyboard, sends nothing, and each box has its own', async ({ page }) => {
  await open(page, '/sign-up')
  const sent: string[] = []
  page.on('request', (r) => { if (r.url().startsWith(`${API}/auth/`)) sent.push(r.url()) })
  const form = page.getByRole('form', { name: 'Sign up with email' })
  await form.getByLabel('Password', { exact: true }).fill('Typed-Passw0rd')
  await page.keyboard.press('Tab')
  const show = form.getByRole('button', { name: 'Show password', exact: true })
  await expect(show).toBeFocused()
  await page.keyboard.press('Space')
  await expect(form.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text')
  await expect(form.getByLabel('Confirm password', { exact: true })).toHaveAttribute('type', 'password')
  await expect(form.getByText('Enter your full name.')).toHaveCount(0)
  expect(sent).toHaveLength(0)
})

test('sending the form hides the password again and sends what was typed', async ({ page }) => {
  await open(page, '/sign-in')
  let body: Record<string, unknown> = {}
  await page.route(`${API}/auth/v1/token**`, (route) => {
    if (route.request().method() !== 'OPTIONS') body = route.request().postDataJSON()
    return route.fulfill({
      status: route.request().method() === 'OPTIONS' ? 204 : 400,
      headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' },
      json: { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' },
    })
  })
  const form = page.getByRole('form', { name: 'Sign in with email' })
  await form.getByLabel('Email address').fill('zz-test@example.test')
  await form.getByLabel('Password', { exact: true }).fill('Typed-Passw0rd')
  await form.getByRole('button', { name: 'Show password', exact: true }).click()
  await form.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toContainText('The email address or password is not right.')
  expect(body).toMatchObject({ password: 'Typed-Passw0rd' })
  await expect(form.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password')
})

test('the forms have no accessibility problems with a password shown', async ({ page }) => {
  for (const path of ['/sign-in', '/sign-up']) {
    await open(page, path)
    await page.getByRole('button', { name: 'Show password', exact: true }).click()
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.map((v) => `${path} ${v.id}`)).toEqual([])
  }
})
