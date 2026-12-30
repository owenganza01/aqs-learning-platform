import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, searchedCourses, sessionTables, signIn, USER, type Handler } from './mock-supabase.js'

/*
 * What a person chose in a list of courses is in the address (audit, 30 December 2026), so going back to the list or
 * reloading it shows the same courses. Lists that search people keep their search out of the address.
 * MOCKED Supabase API, synthetic data.
 */
const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Test Org', slug: 'abc', status: 'active' }
const [SAFETY, LEADERSHIP] = ['Health & Safety', 'Leadership']
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
/** 36 courses: 30 on safety for beginners, then 6 on leadership. */
const ALL = Array.from({ length: 36 }, (_, i) => ({ ...COURSE, id: id(i + 1), title: `Course ${String(i + 1).padStart(2, '0')}`, category: i < 30 ? SAFETY : LEADERSHIP, level: i < 30 ? 'Beginner' : 'Advanced' }))

/** The catalog as the database answers it: beyond the last row it refuses, as PostgREST does. */
const catalog =
  (all: typeof ALL): Handler =>
  ({ url }) => {
    const want = (key: string) => url.searchParams.get(key)?.replace(/^eq\./, '')
    if (want('id')) return { json: all.filter((c) => c.id === want('id')) }
    if (!url.searchParams.has('offset')) return { json: all } // the list of subjects, or every course
    const rows = searchedCourses(url, all).filter((c) => (!want('category') || c.category === want('category')) && (!want('level') || c.level === want('level')))
    const offset = Number(url.searchParams.get('offset'))
    if (offset > rows.length) return { status: 416, json: { code: 'PGRST103', details: `An offset of ${offset} was requested, but there are only ${rows.length} rows.`, hint: null, message: 'Requested range not satisfiable' }, headers: { 'Content-Range': `*/${rows.length}` } }
    const page = rows.slice(offset, offset + Number(url.searchParams.get('limit')))
    return { json: page, headers: { 'Content-Range': `${page.length ? `${offset}-${offset + page.length - 1}` : '*'}/${rows.length}` } }
  }

async function open(page: Page, path: string, courses: Handler = catalog(ALL), enrolled: unknown[] = []) {
  await signIn(page)
  const mock = await mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'org_admin' }], organizations: ORG }]),
      platform_admins: () => ({ json: [{ user_id: USER.id }] }),
      courses,
      enrollments: () => ({ json: enrolled }),
      lesson_progress: () => ({ json: [] }),
      lesson_contents: () => ({ json: [] }),
      lesson_resources: () => ({ json: [] }),
      course_instructor_names: () => ({ json: [] }),
      invitations: () => ({ json: [] }),
    },
    rpc: {
      organization_members: () => ({ json: [{ user_id: 'u1', full_name: 'Test Member', email: 'member@example.test', roles: ['learner'], member_since: '2026-12-01T00:00:00Z' }] }),
      organization_suspended_members: () => ({ json: [] }),
      organization_domains: () => ({ json: [] }),
      course_learning_summary: () => ({ json: [] }),
      my_enrolled_course_titles: () => ({ json: [] }),
      my_certificates: () => ({ json: [] }),
      claim_domain_membership: () => ({ json: { status: 'not_eligible' } }),
    },
  })
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  return mock
}

const search = (page: Page) => page.getByLabel('Search courses')
const pageButton = (page: Page, label: string, n: number) => page.getByRole('navigation', { name: label }).getByRole('button', { name: `Page ${n}`, exact: true })
/** Opens a course, comes back, then reloads: each time the list is as it was left. */
async function backAndReload(page: Page, course: string, asLeft: () => Promise<void>) {
  await asLeft()
  await page.getByRole('main').getByRole('link', { name: course, exact: true }).click()
  await expect(page).toHaveURL(/\/courses\/[0-9a-f-]{36}$/)
  await page.goBack()
  await asLeft()
  await page.reload()
  await asLeft()
}

/* ------------------------------------------------------------------------------------- coming back to a list */

test('Find courses keeps the search, the filters and the page', async ({ page }) => {
  await open(page, '/catalog')
  await search(page).fill('course')
  await page.getByLabel('Subject').selectOption(SAFETY)
  await page.getByLabel('Level').selectOption('Beginner')
  await expect(page.getByText('Showing 1–12 of 30 courses')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'match' })).toHaveText('30 courses match')
  await expect(page).toHaveURL(/q=course/)
  await pageButton(page, 'Course catalog pages', 2).click()
  await backAndReload(page, 'Course 13', async () => {
    await expect(page.getByText('Showing 13–24 of 30 courses')).toBeVisible()
    await expect(search(page)).toHaveValue('course')
    await expect(page.getByLabel('Subject')).toHaveValue(SAFETY)
    await expect(page.getByLabel('Level')).toHaveValue('Beginner')
  })
})

test('My courses keeps the filter and the order', async ({ page }) => {
  const enrolled = ALL.slice(0, 2).map((c) => ({ id: `e-${c.id}`, course_id: c.id, status: 'active', source: 'self', enrolled_at: '2026-12-01T00:00:00Z', due_at: null, completed_at: null }))
  await open(page, '/my-courses', catalog(ALL), enrolled)
  await page.getByRole('tab', { name: /^Not started/ }).click()
  await page.getByLabel('Sort by').selectOption('title')
  await backAndReload(page, 'Course 01', async () => {
    await expect(page.getByRole('tab', { name: /^Not started/ })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByLabel('Sort by')).toHaveValue('title')
  })
  // What is shown anyway is not in the address.
  await page.getByRole('tab', { name: /^All/ }).click()
  await page.getByLabel('Sort by').selectOption('due')
  await expect(page).toHaveURL('/my-courses')
})

for (const [list, path] of [['an organization', '/o/abc/teach/courses'], ['the platform', '/admin/courses']])
  test(`the courses of ${list} keep the tab, the search and the page`, async ({ page }) => {
    const drafts = ALL.map((c) => ({ ...c, status: 'draft', course_staff: [{ user_id: USER.id }] }))
    await open(page, path, ({ url }) => ({ json: url.searchParams.has('publication_requested_at') ? [] : drafts }))
    await page.getByRole('tab', { name: /^Drafts/ }).click()
    await page.getByLabel('Search by title').fill('course')
    await expect(page).toHaveURL(/q=course/)
    await pageButton(page, 'Courses pages', 2).click()
    await backAndReload(page, 'Course 11', async () => {
      await expect(page.getByText('Showing 11–20 of 36 courses')).toBeVisible()
      await expect(page.getByRole('tab', { name: /^Drafts/ })).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByLabel('Search by title')).toHaveValue('course')
    })
  })

/* ------------------------------------------------------------------------------------------- nothing gets lost */

test('the menu link shows every course again, and an old search is not written back', async ({ page }) => {
  await open(page, '/catalog')
  const link = page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Find courses', exact: true })
  await search(page).fill('course 3')
  await page.getByLabel('Subject').selectOption(LEADERSHIP)
  await expect(page.getByRole('status').filter({ hasText: 'match' })).toHaveText('6 courses match')
  await link.click()
  await expect(search(page)).toHaveValue('')
  await expect(page.getByLabel('Subject')).toHaveValue('')
  await page.waitForTimeout(500)
  await expect(page).toHaveURL('/catalog')
  await expect(page.getByText('Showing 1–12 of 36 courses')).toBeVisible()
  // Also when the last letters were typed a moment before.
  await search(page).pressSequentially('c')
  await link.click()
  await page.waitForTimeout(500)
  await expect(search(page)).toHaveValue('')
  await expect(page).toHaveURL('/catalog')
})

test('typing slowly keeps the cursor, the words and the page title', async ({ page }) => {
  await open(page, '/catalog')
  await search(page).click()
  await page.keyboard.type('course ')
  await page.waitForTimeout(500)
  await page.keyboard.type('01')
  await page.waitForTimeout(500)
  await expect(search(page)).toHaveValue('course 01')
  await expect(search(page)).toBeFocused()
  await expect(page).toHaveTitle(/^Find courses/)
  await expect(page.getByRole('status').filter({ hasText: 'match' })).toHaveText('1 course match')
})

test('choosing a filter does not scroll the page', async ({ page }) => {
  await open(page, '/catalog')
  await expect(page.getByText('Showing 1–12 of 36 courses')).toBeVisible()
  await page.evaluate(() => {
    document.body.style.minHeight = '3000px'
    window.scrollTo(0, 60)
  })
  await page.getByLabel('Subject').evaluate((el, value) => {
    ;(el as HTMLSelectElement).value = value
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }, LEADERSHIP)
  await expect(page.getByRole('status').filter({ hasText: 'match' })).toHaveText('6 courses match')
  expect(await page.evaluate(() => window.scrollY)).toBe(60)
})

test('a filter chosen right after typing keeps both', async ({ page }) => {
  await open(page, '/catalog')
  await expect(page.getByLabel('Subject')).toBeVisible()
  await search(page).fill('course 3')
  await page.getByLabel('Subject').selectOption(LEADERSHIP)
  await expect(page.getByRole('status').filter({ hasText: 'match' })).toHaveText('6 courses match')
  await page.waitForTimeout(500)
  await expect(search(page)).toHaveValue('course 3')
  await expect(page.getByLabel('Subject')).toHaveValue(LEADERSHIP)
  await page.reload()
  await expect(search(page)).toHaveValue('course 3')
  await expect(page.getByLabel('Subject')).toHaveValue(LEADERSHIP)
})

/* ------------------------------------------------------------------------ a page that does not exist any more */

for (const [what, count, shown, address] of [
  ['far beyond the last one opens the first', 36, 'Showing 1–12 of 36 courses', '/catalog'],
  ['right after the last one opens the last', 96, 'Showing 85–96 of 96 courses', '/catalog?page=8'],
] as const)
  test(`a page ${what}, without an error`, async ({ page }) => {
    const all = Array.from({ length: count }, (_, i) => ({ ...ALL[0], id: id(i + 1), title: `Course ${String(i + 1).padStart(2, '0')}` }))
    await page.addInitScript(() => {
      const alerts: string[] = []
      Object.assign(window, { alerts })
      new MutationObserver(() => document.querySelectorAll('[role="alert"]').forEach((el) => alerts.push(el.textContent ?? ''))).observe(document, { childList: true, subtree: true })
    })
    const warnings: string[] = []
    page.on('console', (message) => (message.text().includes('flushSync') ? warnings.push(message.text()) : null))
    await open(page, '/catalog?page=9', catalog(all))
    await expect(page.getByText(shown)).toBeVisible()
    await expect(page).toHaveURL(address)
    expect(warnings).toEqual([])
    expect(await page.evaluate(() => (window as unknown as { alerts: string[] }).alerts)).toEqual([])
  })

test('a real failure still says so', async ({ page }) => {
  await open(page, '/catalog?page=2', () => ({ status: 500, json: { message: 'down' } }))
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible()
  await expect(page).toHaveURL('/catalog?page=2')
})

test('a search for people never appears in the address', async ({ page }) => {
  await open(page, '/o/abc/manage/members')
  await page.getByLabel('Search by name or email').fill('member@example.test')
  await expect(page.getByRole('cell', { name: /Test Member/ }).first()).toBeVisible()
  await page.waitForTimeout(500)
  await expect(page).toHaveURL('/o/abc/manage/members')
})

test('on a phone, a page opened with a search starts at its top; a new search still moves the box up', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockSupabase(page, { tables: { courses: catalog(ALL) } })
  await page.goto('/catalog?q=course')
  await expect(page.getByText('Showing 1–12 of 36 courses')).toBeAttached()
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await search(page).fill('course 01')
  await expect(page.getByRole('status').filter({ hasText: 'match' })).toHaveText('1 course match')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
})
