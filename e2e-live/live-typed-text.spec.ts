import { expect, test, type Page } from '@playwright/test'
import { mockSupabase, sessionTables, signIn, USER, type Handler, type Mock } from './mock-supabase.js'

/*
 * Test round 2: short forms outside the course workspace ask before typed text is lost (issues 32, 36 and 48), and
 * never ask when nothing would be lost.
 */
const ORG_ID = '00000000-0000-4000-8000-0000000000b1'

async function asPlatformAdmin(page: Page, extra: { rpc?: Record<string, Handler>; tables?: Record<string, Handler> } = {}): Promise<Mock> {
  await signIn(page)
  return mockSupabase(page, {
    tables: { ...sessionTables(), platform_admins: () => ({ json: [{ user_id: USER.id }] }), courses: () => ({ json: [] }), ...extra.tables },
    rpc: { platform_report: () => ({ json: [] }), organization_requests: () => ({ json: [] }), ...extra.rpc },
  })
}

test.describe('New organization (issue 32)', () => {
  const question = (page: Page) => page.getByRole('dialog', { name: 'Leave without saving?' })
  const name = (page: Page) => page.getByLabel('Organization name')
  const open = async (page: Page) => {
    await page.goto('/admin/organizations')
    await page.getByRole('link', { name: 'New organization' }).first().click()
    await expect(name(page)).toBeVisible()
  }

  const ways: Array<[string, (page: Page) => Promise<unknown>]> = [
    ['Cancel', (page) => page.getByRole('main').getByRole('link', { name: 'Cancel' }).click()],
    ['a menu link', (page) => page.getByRole('navigation').getByRole('link', { name: 'Courses', exact: true }).first().click()],
    ['Back', (page) => page.goBack()],
  ]
  for (const [way, leave] of ways) {
    test(`${way} asks before the typed name is lost`, async ({ page }) => {
      await asPlatformAdmin(page)
      await open(page)
      await name(page).fill('ZZ Test Training Co')
      await leave(page)
      await expect(question(page)).toContainText("You have changes that aren't saved. If you leave now, they're lost.")
      await question(page).getByRole('button', { name: 'Keep editing' }).click()
      await expect(page).toHaveURL('/admin/organizations/new')
      await expect(name(page)).toHaveValue('ZZ Test Training Co')
      await leave(page)
      await question(page).getByRole('button', { name: 'Leave without saving' }).click()
      await expect(page).not.toHaveURL('/admin/organizations/new')
    })
  }

  test('an empty form and a created organization ask nothing', async ({ page }) => {
    await asPlatformAdmin(page, { rpc: { create_organization: () => ({ json: ORG_ID }) } })
    await open(page)
    await page.getByRole('main').getByRole('link', { name: 'Cancel' }).click()
    await expect(page).toHaveURL('/admin/organizations')
    await open(page)
    await name(page).fill('ZZ Test Training Co')
    await page.getByRole('button', { name: 'Create organization' }).click()
    await expect(page).toHaveURL(`/admin/organizations/${ORG_ID}`)
    await expect(question(page)).toHaveCount(0)
  })
})

test.describe('Request a workspace (issue 36)', () => {
  const question = (page: Page) => page.getByRole('dialog', { name: 'Leave without sending?' })
  const name = (page: Page) => page.getByLabel('Organization name')
  const open = async (page: Page) => {
    const mock = await mockSupabase(page, { functions: { 'organisation-request': () => ({ json: { reference: 'REQ-F001AB' } }) } })
    await page.goto('/')
    await page.getByRole('contentinfo').getByRole('link', { name: 'Request a workspace' }).click()
    await expect(name(page)).toBeVisible()
    return mock
  }
  const fillValid = async (page: Page) => {
    await name(page).fill('ZZ Test Training Co')
    await page.getByLabel('Type of organization').selectOption('company')
    await page.getByLabel('About your organization').fill('ZZ A fictional training company.')
    await page.getByLabel('Address', { exact: true }).fill('ZZ 1 Test Street, Nairobi')
    await page.getByLabel('Country').fill('Kenya')
    await page.getByLabel('Full name').fill('Test Contact')
    await page.getByLabel('Work email').fill('contact@zz-test.example')
    await page.getByLabel('Your role').fill('Head of training')
    await page.getByLabel("Representative's name").fill('Test Contact')
    await page.getByLabel("Representative's job title").fill('Director')
    await page.getByLabel('Number of learners').selectOption('26-100')
    await page.getByRole('radio', { name: 'No', exact: true }).check()
    await page.getByLabel('Administrator 1 name').fill('Admin One')
    await page.getByLabel('Administrator 1 email').fill('admin.one@zz-test.example')
    await page.getByRole('checkbox', { name: /I accept the Terms of Use/ }).check()
  }

  test('a link in the header and Back ask before the answers are lost', async ({ page }) => {
    await open(page)
    await name(page).fill('ZZ Test Training Co')
    for (const leave of [() => page.getByRole('banner').getByRole('link', { name: 'Courses' }).click(), () => page.goBack()]) {
      await leave()
      await expect(question(page)).toContainText("Your answers aren't sent yet. If you leave now, they're lost.")
      await question(page).getByRole('button', { name: 'Stay' }).click()
      await expect(page).toHaveURL('/request-workspace')
      await expect(name(page)).toHaveValue('ZZ Test Training Co')
    }
    await page.goBack()
    await question(page).getByRole('button', { name: 'Leave without sending' }).click()
    await expect(page).toHaveURL('/')
  })

  test('the terms open in a new tab, so the form keeps its text', async ({ page }) => {
    await open(page)
    await name(page).fill('ZZ Test Training Co')
    for (const [link, path] of [['Terms of Use', '/terms'], ['Privacy Policy', '/privacy']]) {
      const opened = page.waitForEvent('popup')
      await page.getByRole('main').getByRole('link', { name: `${link} (opens in a new tab)` }).click()
      const tab = await opened
      await expect(tab).toHaveURL(path)
      await tab.close()
      await expect(question(page)).toHaveCount(0)
      await expect(name(page)).toHaveValue('ZZ Test Training Co')
    }
  })

  test('the check step asks too, and a sent request asks nothing', async ({ page }) => {
    await open(page)
    await fillValid(page)
    await page.getByRole('button', { name: 'Review request' }).click()
    await expect(page.getByRole('heading', { name: 'Check your request' })).toBeFocused()
    await page.goBack()
    await question(page).getByRole('button', { name: 'Stay' }).click()
    await page.getByRole('button', { name: 'Send request' }).click()
    await expect(page.getByRole('heading', { name: 'Request received' })).toBeVisible()
    await page.getByRole('link', { name: 'Browse courses' }).click()
    await expect(page).toHaveURL('/catalog')
    await expect(question(page)).toHaveCount(0)
  })

  test('an untouched form asks nothing', async ({ page }) => {
    await open(page)
    await page.goBack()
    await expect(page).toHaveURL('/')
  })
})
