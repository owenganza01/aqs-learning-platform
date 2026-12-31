import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn, USER, type Mock } from './mock-supabase.js'
import { settleAnimations } from '../e2e/settle-animations.js'

// P5 (7-3 to 7-6): the three home pages' figures on real summaries, against the MOCKED Supabase API.
// The mocked figures stand in for migration 0023 (org_learning_summary, course_learning_summary) and
// the P19 platform report. These tests check wiring, numbers shown, the role boundary of each call and
// the unavailable state; the database's own rules are tested by pgTAP 097. Synthetic data only.

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ZZ Training Co', slug: 'abc', status: 'active' }
const C1 = { ...COURSE, id: '00000000-0000-4000-8000-0000000000d1', title: 'ZZ Safety basics', org_id: ORG.id, owner_type: 'organization', status: 'published', publication_requested_at: null, course_staff: [{ user_id: USER.id }] }
const C2 = { ...C1, id: '00000000-0000-4000-8000-0000000000d2', title: 'ZZ Data care', slug: 'zz-data-care' }
const C3 = { ...C1, id: '00000000-0000-4000-8000-0000000000d3', title: 'ZZ Draft course', slug: 'zz-draft', status: 'draft' }
const INVITES = [
  { id: 'i1', org_id: ORG.id, email: 'p@example.test', role: 'learner', status: 'pending', created_at: '2026-11-01T00:00:00Z', expires_at: '2099-01-01T00:00:00Z', accepted_at: null },
  { id: 'i2', org_id: ORG.id, email: 'a@example.test', role: 'learner', status: 'accepted', created_at: '2026-11-01T00:00:00Z', expires_at: '2026-11-08T00:00:00Z', accepted_at: '2026-11-02T00:00:00Z' },
]

type Role = 'org_admin' | 'instructor'

async function setup(page: Page, role: Role, rpc: Mock['rpc'] = {}): Promise<Mock> {
  await signIn(page)
  return mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role }], organizations: ORG }]),
      invitations: () => ({ json: INVITES }),
      courses: () => ({ json: [C1, C2, C3] }),
      enrollments: () => ({ json: [] }),
    },
    rpc: {
      organization_members: () => ({ json: [{ user_id: USER.id, full_name: USER.name, email: USER.email, roles: [role], status: 'active', created_at: '2026-10-01T00:00:00Z' }] }),
      course_people: () => ({ json: [] }),
      ...rpc,
    },
  })
}

const ORG_SUMMARY = [
  { course_id: C1.id, course_title: C1.title, course_status: 'published', learners: 3, completed: 1, overdue: 1 },
  { course_id: C2.id, course_title: C2.title, course_status: 'published', learners: 0, completed: 0, overdue: 0 },
]

/** The body rows of a table as "cell|cell", without the column names the phone cards repeat. */
async function tableRows(page: Page, caption: string): Promise<string[]> {
  const rows = page.getByRole('table', { name: caption }).locator('tbody tr')
  await expect(rows.first()).toBeVisible()
  return rows.evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('th, td')].map((c) => (c as HTMLElement).innerText.replace(/\s+/g, ' ').trim()).join('|')))
}

// Redesign (25 December 2026): one table with completion and overdue learners replaces the charts.
test('7-3 Org Admin: completion, overdue and invitations show the summary figures; only the org summary is asked for', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const mock = await setup(page, 'org_admin', { org_learning_summary: () => ({ json: ORG_SUMMARY }) })
  await page.goto('/o/abc/manage')
  await expect(page.getByRole('heading', { level: 1, name: 'ZZ Training Co overview' })).toBeVisible()
  const rows = await tableRows(page, 'Course progress')
  expect(rows).toHaveLength(3)
  expect(rows[0]).toMatch(/^ZZ Safety basics .*\|Published\|3\|33%\|1 overdue$/)
  expect(rows[1]).toMatch(/^ZZ Data care .*\|Published\|0\|No learners yet\|None$/)
  expect(rows[2]).toMatch(/^ZZ Draft course .*\|Draft\|—\|No learners yet\|None$/)
  // The figures strip: one pending invitation (the accepted one does not count), one of three finished.
  await expect(page.getByText('1 of 3 enrollments')).toBeVisible()
  await expect(page.getByText('Pending invitations', { exact: true }).locator('xpath=following-sibling::dd[1]')).toHaveText('1')
  const attention = page.getByRole('region', { name: 'Needs your attention' })
  await expect(attention.getByText('1 course assignment is overdue')).toBeVisible()
  await expect(attention.getByRole('link', { name: 'See who is overdue' })).toHaveAttribute('href', `/o/abc/teach/learners?course=${C1.id}`)
  const calls = mock.calls.filter((c) => c.kind === 'rpc' && c.name.endsWith('learning_summary'))
  expect(calls.map((c) => c.name)).toEqual(expect.arrayContaining(['org_learning_summary']))
  expect(calls.every((c) => c.name === 'org_learning_summary' && (c.body as { p_org: string }).p_org === ORG.id)).toBe(true)
})

// Presentation V4 (owner approval, 20 November 2026): one short notice when the figures are refused.
for (const width of [1440, 768, 390]) {
  test(`7-3 at ${width} px: when the summary is refused, the page says so once and still works`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await setup(page, 'org_admin', { org_learning_summary: () => ({ status: 403, json: { code: '42501', message: 'AQS: not permitted' } }) })
    await page.goto('/o/abc/manage')
    await expect(page.getByRole('heading', { level: 1, name: 'ZZ Training Co overview' })).toBeVisible()
    const notice = page.getByText('Course figures are not available right now.')
    await expect(notice).toHaveCount(1)
    expect((await notice.boundingBox())!.height).toBeLessThan(100)
    // No figure is made up: a course shows its name and status, and no completion.
    await expect(page.getByRole('table', { name: 'Course progress' }).getByRole('link', { name: 'ZZ Safety basics' })).toBeVisible()
    await expect(page.getByText('Courses completed')).toHaveCount(0)
    await expect(page.getByRole('table', { name: 'Course progress' }).getByRole('progressbar')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })
}

test('7-4 Instructor: completion and quiz pass rate (Phase 3, W34) from the course summary of non-draft courses only', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const mock = await setup(page, 'instructor', {
    course_learning_summary: () => ({
      json: [
        { course_id: C1.id, learners: 4, completed: 2, overdue: 1, quiz_attempted: 3, quiz_passed: 2 },
        { course_id: C2.id, learners: 0, completed: 0, overdue: 0, quiz_attempted: 0, quiz_passed: 0 },
      ],
    }),
  })
  await page.goto('/o/abc/teach')
  await expect(page.getByRole('heading', { level: 1, name: 'Your courses' })).toBeVisible()
  const rows = await tableRows(page, 'Your courses')
  expect(rows).toHaveLength(3)
  expect(rows.find((r) => r.startsWith('ZZ Safety basics'))).toMatch(/\|Published\|4\|50%\|67%\|1 overdue$/)
  expect(rows.find((r) => r.startsWith('ZZ Data care'))).toMatch(/\|Published\|0\|No learners yet\|—\|None$/)
  expect(rows.find((r) => r.startsWith('ZZ Draft course'))).toMatch(/\|Draft\|0\|No learners yet\|—\|None$/)
  const calls = mock.calls.filter((c) => c.kind === 'rpc' && c.name.endsWith('learning_summary'))
  expect(calls.length).toBeGreaterThan(0)
  expect(calls.every((c) => c.name === 'course_learning_summary')).toBe(true)
  expect([...(calls[0].body as { p_courses: string[] }).p_courses].sort()).toEqual([C1.id, C2.id].sort())
})

// Audit of 30 December 2026: learners cannot finish an archived course, so nothing in it is late.
const ARCHIVED = { ...C2, status: 'archived' }

test('an archived course has nothing overdue on the organization overview', async ({ page }) => {
  const mock = await setup(page, 'org_admin', {
    org_learning_summary: () => ({
      json: [
        { course_id: C1.id, course_title: C1.title, course_status: 'published', learners: 3, completed: 1, overdue: 1 },
        { course_id: ARCHIVED.id, course_title: ARCHIVED.title, course_status: 'archived', learners: 4, completed: 1, overdue: 2 },
      ],
    }),
  })
  mock.tables.courses = () => ({ json: [C1, ARCHIVED] })
  await page.goto('/o/abc/manage')
  const rows = await tableRows(page, 'Course progress')
  expect(rows.find((r) => r.startsWith('ZZ Safety basics'))).toMatch(/\|Published\|3\|33%\|1 overdue$/)
  expect(rows.find((r) => r.startsWith('ZZ Data care'))).toMatch(/\|Archived\|4\|25%\|None$/)
  const attention = page.getByRole('region', { name: 'Needs your attention' })
  await expect(attention.getByText('1 course assignment is overdue', { exact: true })).toBeVisible()
  await expect(attention.getByText('ZZ Safety basics', { exact: true })).toBeVisible()
})

test('an archived course has nothing overdue on the teaching home', async ({ page }) => {
  const mock = await setup(page, 'instructor', {
    course_learning_summary: () => ({
      json: [
        { course_id: C1.id, learners: 3, completed: 1, overdue: 1, quiz_attempted: 3, quiz_passed: 2 },
        { course_id: ARCHIVED.id, learners: 4, completed: 1, overdue: 2, quiz_attempted: 4, quiz_passed: 1 },
      ],
    }),
  })
  mock.tables.courses = () => ({ json: [C1, ARCHIVED] })
  await page.goto('/o/abc/teach')
  const rows = await tableRows(page, 'Your courses')
  expect(rows.find((r) => r.startsWith('ZZ Safety basics'))).toMatch(/\|Published\|3\|33%\|67%\|1 overdue$/)
  expect(rows.find((r) => r.startsWith('ZZ Data care'))).toMatch(/\|Archived\|4\|25%\|25%\|None$/)
})

test('the organization overview says whom its course table counts, only when it shows counts', async ({ page }) => {
  const mock = await setup(page, 'org_admin', { org_learning_summary: () => ({ json: ORG_SUMMARY }) })
  const table = page.getByRole('table', { name: 'Course progress' })
  const counts = page.getByText('This table counts your current members only.', { exact: true })
  const unavailable = page.getByText('Course figures are not available right now.', { exact: true })
  await page.goto('/o/abc/manage')
  await expect(table).toBeVisible()
  await expect(counts).toHaveCount(1)
  await expect(unavailable).toHaveCount(0)
  // Without figures there is nothing to explain.
  mock.rpc.org_learning_summary = () => ({ status: 403, json: { code: '42501', message: 'AQS: not permitted' } })
  await page.reload()
  await expect(unavailable).toHaveCount(1)
  await expect(counts).toHaveCount(0)
  // Without courses the table says so itself.
  mock.tables.courses = () => ({ json: [] })
  for (const summary of [{ json: [] }, { status: 403, json: { code: '42501', message: 'AQS: not permitted' } }]) {
    mock.rpc.org_learning_summary = () => summary
    await page.reload()
    await expect(page.getByRole('heading', { name: 'No courses yet' })).toBeVisible()
    await expect(counts).toHaveCount(0)
    await expect(unavailable).toHaveCount(0)
  }
})

test('the teaching home counts enrollments, not learners: one person can take several courses', async ({ page }) => {
  await setup(page, 'instructor', {
    course_learning_summary: () => ({
      json: [C1, C2].map((c) => ({ course_id: c.id, learners: 2, completed: 0, overdue: 0, quiz_attempted: 0, quiz_passed: 0 })),
    }),
  })
  await page.goto('/o/abc/teach')
  const figures = page.locator('dl[aria-label="Your figures"]')
  await expect(figures.getByText('Enrollments', { exact: true }).locator('xpath=following-sibling::dd')).toHaveText(['4', 'Across your courses'])
  await expect(figures.getByText('Learners enrolled')).toHaveCount(0)
})

test('7-5 Platform Admin: counts only from the platform report; no learning summary is asked for (P19)', async ({ page }) => {
  await signIn(page)
  const report = [
    { org_id: ORG.id, org_name: ORG.name, org_status: 'active', created_at: '2026-10-01T00:00:00Z', activated_at: '2026-10-02T00:00:00Z', active_org_admins: 1, active_instructors: 2, active_learners: 40, pending_org_admin_invites: 0, pending_instructor_invites: 1, pending_learner_invites: 3, courses_draft: 1, courses_published: 4, courses_archived: 0, platform_admins: null },
    { org_id: null, org_name: null, org_status: null, created_at: null, activated_at: null, active_org_admins: null, active_instructors: null, active_learners: null, pending_org_admin_invites: null, pending_instructor_invites: null, pending_learner_invites: null, courses_draft: 0, courses_published: 2, courses_archived: 0, platform_admins: 2 },
  ]
  const mock = await mockSupabase(page, {
    tables: { ...sessionTables(), platform_admins: () => ({ json: [{ user_id: USER.id }] }) },
    rpc: { platform_report: () => ({ json: report }) },
  })
  await page.goto('/admin')
  await expect(page.getByRole('heading', { level: 1, name: 'Platform overview' })).toBeVisible()
  const figure = async (label: string) =>
    (await page.locator('dl[aria-label="Platform figures"] dt', { hasText: label }).locator('xpath=..').locator('dd').allTextContents()).join('|')
  expect(await figure('Organizations')).toBe('1|1 active')
  expect(await figure('Learners')).toBe('40|Counted once in each organization')
  expect(await figure('Published courses')).toBe('6|1 draft in progress')
  expect(await figure('Open invitations')).toBe('4|Not accepted yet')
  // The waiting lists were not answered here: the page says so instead of claiming nothing waits.
  await expect(page.getByText(/couldn't check every waiting request and video/)).toBeVisible()
  expect(mock.calls.filter((c) => c.kind === 'rpc' && c.name.endsWith('learning_summary'))).toEqual([])
})

for (const width of [1440, 390]) {
  test(`the dashboards have no axe violations at ${width} px (Org Admin and Instructor)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await setup(page, 'org_admin', {
      org_learning_summary: () => ({ json: ORG_SUMMARY }),
      course_learning_summary: () => ({ json: [{ course_id: C1.id, learners: 4, completed: 2, overdue: 1, quiz_attempted: 3, quiz_passed: 2 }] }),
    })
    for (const [path, part] of [['/o/abc/manage', page.getByRole('table', { name: 'Course progress' })], ['/o/abc/teach', page.getByRole('table', { name: 'Your courses' })]] as const) {
      await page.goto(path)
      await expect(part).toBeVisible()
      await page.waitForLoadState('networkidle')
      await settleAnimations(page)
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      expect(results.violations.map((v) => v.id)).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    }
  })
}

// Issue 27 (staging audit, December 2026): on small laptops the other columns squeezed the course's title until its
// words broke in the middle. One row has the widest figures; the awaiting-approval row has the widest status.
const LONG_WORDS = { ...C1, title: 'Cybersecurity Communication Fundamentals' }
const WIDEST = { ...C2, title: 'Environmental Responsibility' }
const AWAITING = { ...C3, title: 'Communication Fundamentals', publication_requested_at: '2026-12-20T00:00:00Z' }
const UNBROKEN = { ...LONG_WORDS, title: 'Z'.repeat(80) }
const COURSE_TABLES = [
  { address: '/o/abc/teach', role: 'instructor', name: 'Your courses', notice: 'Quiz and overdue figures are not available right now.' },
  { address: '/o/abc/manage', role: 'org_admin', name: 'Course progress', notice: 'Course figures are not available right now.' },
] as const

async function openCourseTable(page: Page, { address, role, name }: (typeof COURSE_TABLES)[number], width: number, courses: Array<Omit<typeof C1, 'publication_requested_at'> & { publication_requested_at: string | null }>, refused = false) {
  await page.setViewportSize({ width, height: 900 })
  const figures = courses.filter((c) => c.status === 'published').map((c) => ({ course_id: c.id, course_title: c.title, course_status: c.status, learners: 112, completed: c.id === WIDEST.id ? 112 : 40, overdue: c.id === WIDEST.id ? 112 : 0, quiz_attempted: 100, quiz_passed: 100 }))
  const summary = () => (refused ? { status: 403, json: { code: '42501', message: 'AQS: not permitted' } } : { json: figures })
  const mock = await setup(page, role, { org_learning_summary: summary, course_learning_summary: summary })
  mock.tables.courses = () => ({ json: courses })
  await page.goto(address)
  const table = page.getByRole('table', { name })
  await expect(table).toBeVisible()
  // Test browsers draw no scrollbar; this stands in for the 15 px it takes from the page on Windows.
  await page.addStyleTag({ content: 'html { padding-right: 15px; }' })
  await page.evaluate(() => document.fonts.ready)
  return table
}

/** The table's room and what it lacks, and each word of a title that is on more than one line. */
const measureTitles = (table: Element) => {
  const box = table.parentElement!
  const links = [...table.querySelectorAll('tbody td:first-child a')]
  const broken: string[] = []
  for (const link of links) {
    const text = link.firstChild!
    for (const word of text.textContent!.matchAll(/\S+/g)) {
      const range = document.createRange()
      range.setStart(text, word.index)
      range.setEnd(text, word.index + word[0].length)
      if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) broken.push(word[0])
    }
  }
  const root = document.documentElement
  return { titles: links.length, broken, room: box.clientWidth, tableOverflow: box.scrollWidth - box.clientWidth, pageOverflow: root.scrollWidth - root.clientWidth }
}

for (const target of COURSE_TABLES) {
  for (const width of [1024, 1100, 1160, 1199, 1200, 1280]) {
    test(`${target.address} at ${width} px keeps each word of a course title on one line, without sideways scrolling`, async ({ page }) => {
      const courses = width < 1200 ? [LONG_WORDS, WIDEST, AWAITING] : [LONG_WORDS, WIDEST]
      const table = await openCourseTable(page, target, width, courses)
      await expect(table.getByText('112 overdue')).toBeVisible()
      await expect(table.getByText('100%').first()).toBeVisible()
      const m = await table.evaluate(measureTitles)
      expect(m.titles).toBe(courses.length)
      expect(m.broken, `words broken in a table of ${m.room} px`).toEqual([])
      expect(m.tableOverflow, `sideways scroll in a table of ${m.room} px`).toBeLessThanOrEqual(0)
    })
  }

  for (const width of [1024, 768, 390]) {
    test(`${target.address} at ${width} px: a long course title without a space makes neither the page nor the table overflow`, async ({ page }) => {
      const m = await (await openCourseTable(page, target, width, [UNBROKEN, WIDEST, AWAITING])).evaluate(measureTitles)
      expect(m.titles).toBe(3)
      expect(m.tableOverflow).toBeLessThanOrEqual(0)
      expect(m.pageOverflow).toBeLessThanOrEqual(0)
    })
  }

  test(`${target.address} at 1200 px keeps the full cell padding, headers on one line and the bar beside its percentage`, async ({ page }) => {
    const table = await openCourseTable(page, target, 1200, [LONG_WORDS, WIDEST])
    await expect(table.locator('tbody td').first()).toHaveCSS('padding', '14px 20px')
    for (const header of await table.locator('th').all()) await expect(header).toHaveCSS('white-space', 'nowrap')
    const bar = (await table.getByRole('progressbar').first().boundingBox())!
    const value = (await table.getByText(/^\d+%$/).first().boundingBox())!
    expect(bar.x + bar.width).toBeLessThanOrEqual(value.x)
    expect(Math.abs(bar.y + bar.height / 2 - value.y - value.height / 2)).toBeLessThanOrEqual(2)
  })

  for (const width of [1024, 1200]) {
    test(`${target.address} at ${width} px: the notice starts at the same left edge as the Course header`, async ({ page }) => {
      const table = await openCourseTable(page, target, width, [LONG_WORDS, WIDEST], true)
      const textLeft = (el: Element) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        return range.getBoundingClientRect().left
      }
      const notice = await page.getByText(target.notice, { exact: true }).evaluate(textLeft)
      const header = await table.getByRole('columnheader', { name: 'Course' }).evaluate(textLeft)
      expect(Math.abs(notice - header)).toBeLessThan(1)
    })
  }
}
