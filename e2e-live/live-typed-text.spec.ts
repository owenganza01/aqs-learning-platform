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
