import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

// Redesign (25 December 2026): one workspace frame stays on screen while pages change inside it. Measured on staging
// before: the menu and header were rebuilt between areas (layout shift 0.10), and a click showed nothing for up to
// 1.2 s while the next page's code was fetched. MOCKED Supabase API, synthetic data only.

const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ZZ Training Co', slug: 'abc', status: 'active' }

async function open(page: Page, path: string) {
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'org_admin' }], organizations: ORG }]),
      platform_admins: () => ({ json: [{ user_id: USER.id }] }),
      courses: () => ({ json: [COURSE] }),
      course_instructor_names: () => ({ json: [] }),
      enrollments: () => ({ json: [] }),
      lesson_progress: () => ({ json: [] }),
      lesson_contents: () => ({ json: [] }),
      lesson_resources: () => ({ json: [] }),
      invitations: () => ({ json: [] }),
    },
    rpc: {
      my_enrolled_course_titles: () => ({ json: [] }),
      claim_domain_membership: () => ({ json: { status: 'not_eligible' } }),
      platform_report: () => ({ json: [] }),
      my_certificates: () => ({ json: [] }),
      organization_members: () => ({ json: [] }),
      org_learning_summary: () => ({ json: [] }),
      course_people: () => ({ json: [] }),
    },
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(path)
}

const sidebar = (page: Page) => page.locator('aside[aria-label="Sidebar"]')
const menu = (page: Page) => page.getByRole('navigation', { name: 'Workspace' })

test('the frame is the same element on every page and in every area', async ({ page }) => {
  await open(page, '/admin')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await sidebar(page).evaluate((el) => ((el as HTMLElement & { kept?: boolean }).kept = true))
  const kept = () => sidebar(page).evaluate((el) => (el as HTMLElement & { kept?: boolean }).kept === true)

  await menu(page).getByRole('link', { name: 'Organizations', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Organizations' })).toBeVisible()
  expect(await kept(), 'within an area').toBe(true)

  await page.getByRole('button', { name: /Switch workspace/ }).click()
  await page.getByRole('list', { name: 'Workspaces' }).getByRole('link', { name: /My learning/ }).click()
  await expect(page).toHaveURL('/learn')
  await expect(menu(page).getByRole('link', { name: 'My courses' })).toBeVisible()
  expect(await kept(), 'between areas').toBe(true)

  await menu(page).getByRole('link', { name: 'Find courses', exact: true }).click()
  await expect(page).toHaveURL('/catalog')
  expect(await kept(), 'on the course list').toBe(true)
  await page.getByRole('main').getByRole('link', { name: COURSE.title, exact: true }).click()
  await expect(page).toHaveURL(`/courses/${COURSE.id}`)
  await expect(page.getByRole('heading', { level: 1, name: COURSE.title })).toBeVisible()
  expect(await kept(), 'on a course page').toBe(true)
})

test('a click answers at once, even when the next page is slow to arrive', async ({ page }) => {
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/LiveMyCertificates.tsx*', async (route) => {
    await gate
    await route.continue()
  })
  await open(page, '/learn')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await menu(page).getByRole('link', { name: 'Certificates' }).click()
  await expect(page.locator('main').locator('[aria-busy="true"]')).toBeVisible({ timeout: 1000 })
  await expect(menu(page).getByRole('link', { name: 'Certificates' })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('main')).toHaveCount(1)
  release()
  await expect(page.getByRole('heading', { level: 1, name: 'Certificates' })).toBeVisible()
})

test('pointing at a link fetches its page before the click', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (r) => asked.push(r.url()))
  await open(page, '/profile')
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible()
  await page.getByRole('button', { name: /Switch workspace/ }).click()
  await page.getByRole('list', { name: 'Workspaces' }).getByRole('link', { name: /Control Center/ }).hover()
  await expect.poll(() => asked.some((url) => url.includes('LivePlatformOrganizations'))).toBe(true)
  await expect(page).toHaveURL('/profile')
})

test('a new page opens at the top', async ({ page }) => {
  await open(page, '/catalog')
  await expect(page.getByRole('link', { name: COURSE.title, exact: true })).toBeVisible()
  await page.evaluate(() => {
    document.body.style.minHeight = '3000px'
    window.scrollTo(0, 900)
  })
  await menu(page).getByRole('link', { name: 'My courses' }).evaluate((el) => (el as HTMLElement).click())
  await expect(page).toHaveURL('/my-courses')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
})
