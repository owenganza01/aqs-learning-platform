import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn } from './mock-supabase.js'

/*
 * Where the keyboard is can always be seen (audit, 30 December 2026): on the menu link of the page you are on, and in
 * Windows contrast themes, which draw no shadows. MOCKED Supabase API, synthetic data.
 */
const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Test Org', slug: 'abc', status: 'active' }
const member = (role: string) => [{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role }], organizations: ORG }]

const focusedShadow = (page: Page) => page.evaluate(() => getComputedStyle(document.activeElement!).boxShadow)

test('the menu link of the current page shows the keyboard focus', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: { ...sessionTables(member('learner')), courses: () => ({ json: [COURSE] }), enrollments: () => ({ json: [] }), lesson_progress: () => ({ json: [] }) } })
  await page.goto('/my-courses')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const current = page.getByRole('complementary').or(page.getByRole('navigation')).locator('a[aria-current="page"]').first()
  for (let i = 0; i < 15 && !(await current.evaluate((link) => link === document.activeElement)); i += 1) await page.keyboard.press('Tab')
  await expect(current).toBeFocused()
  expect(await focusedShadow(page)).not.toBe('none')
})
