import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn, USER, type Mock } from './mock-supabase.js'

/*
 * What course_tasks (0053) brings to the lists and home pages: a declined draft is told apart (issue 74), and
 * captions, corrections and AQS courses that wait are listed (issues 61, 86 and 44).
 * MOCKED Supabase API, synthetic data only. Who gets which row is decided by the database (pgTAP 441).
 */

const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ZZ Training Co', slug: 'abc', status: 'active' }
const course = (n: number, title: string, more: object = {}) => ({
  ...COURSE, id: `00000000-0000-4000-8000-0000000000d${n}`, title, slug: `zz-${n}`, org_id: ORG.id, owner_type: 'organization', status: 'draft',
  publication_requested_at: null, course_staff: [{ user_id: USER.id }], ...more,
})
const REFUSED = course(1, 'ZZ Refused course')
const PROPOSED = course(2, 'ZZ Proposed course', { publication_requested_at: '2026-12-28T09:00:00Z' })
const PLAIN = course(3, 'ZZ Plain course')
const PUBLISHED = course(4, 'ZZ Published course', { status: 'published' })

const task = (c: { id: string; title: string }, more: object = {}) => ({
  course_id: c.id, course_title: c.title, to_approve: false, declined_at: null, captions_to_check: 0, corrections_to_decide: 0, ...more,
})
const DECLINED = task(REFUSED, { declined_at: '2026-12-27T09:00:00Z' })
const MISSING = { status: 404, json: { code: 'PGRST202', message: 'Could not find the function' } }
const FAILED = { status: 500, json: { code: 'XX000', message: 'failed' } }

interface Setup {
  role?: 'org_admin' | 'instructor'
  platform?: boolean
  courses?: unknown[]
  rpc?: Mock['rpc']
}

async function setup(page: Page, { role = 'org_admin', platform = false, courses = [REFUSED, PROPOSED, PLAIN, PUBLISHED], rpc = {} }: Setup): Promise<Mock> {
  await signIn(page)
  return mockSupabase(page, {
    tables: {
      ...sessionTables(platform ? [] : [{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role }], organizations: ORG }]),
      ...(platform ? { platform_admins: () => ({ json: [{ user_id: USER.id }] }) } : {}),
      invitations: () => ({ json: [] }),
      // The platform's own courses are asked for without an organization; organization courses by what waits.
      courses: ({ url }) => ({ json: platform && url.searchParams.get('org_id') !== 'is.null' ? [] : courses }),
      enrollments: () => ({ json: [] }),
    },
    rpc: {
      organization_members: () => ({ json: [{ user_id: USER.id, full_name: USER.name, email: USER.email, roles: [role, 'learner', 'instructor'], member_since: '2026-10-01T00:00:00Z' }] }),
      org_learning_summary: () => ({ json: [] }),
      course_learning_summary: () => ({ json: [] }),
      course_people: () => ({ json: [] }),
      course_tasks: () => ({ json: [] }),
      ...rpc,
    },
  })
}

const LISTS = [
  { name: 'the teaching home', path: '/o/abc/teach', org: ORG.id, role: 'instructor' as const },
  { name: 'the course list', path: '/o/abc/teach/courses', org: ORG.id, role: 'instructor' as const },
  { name: 'the organization overview', path: '/o/abc/manage', org: ORG.id, role: 'org_admin' as const },
  { name: 'the platform courses', path: '/admin/courses', org: null, platform: true },
]

const row = (page: Page, title: string) => page.getByRole('row').filter({ hasText: title })

// Issue 74: a declined course looked like any other draft.
for (const { name, path, org, ...who } of LISTS) {
  test(`${name} says which draft was not approved`, async ({ page }) => {
    const mock = await setup(page, { ...who, rpc: { course_tasks: () => ({ json: [DECLINED] }) } })
    await page.goto(path)
    await expect(row(page, 'ZZ Refused course')).toContainText('Not approved')
    await expect(row(page, 'ZZ Proposed course')).toContainText('Awaiting approval')
    await expect(row(page, 'ZZ Plain course')).toContainText('Draft')
    expect(mock.calls.find((c) => c.name === 'course_tasks')?.body).toEqual({ p_org: org })
  })

  for (const [when, answer] of [['before migration 0053', MISSING], ['when the question fails', FAILED]] as const) {
    test(`${name} stays as it was ${when}`, async ({ page }) => {
      await setup(page, { ...who, rpc: { course_tasks: () => answer } })
      await page.goto(path)
      await expect(row(page, 'ZZ Refused course')).toContainText('Draft')
      await expect(row(page, 'ZZ Proposed course')).toContainText('Awaiting approval')
    })
  }
}

test('a course proposed again after a decline is awaiting approval', async ({ page }) => {
  await setup(page, { role: 'instructor', rpc: { course_tasks: () => ({ json: [task(PROPOSED, { declined_at: '2026-12-27T09:00:00Z' })] }) } })
  await page.goto('/o/abc/teach/courses')
  await expect(row(page, 'ZZ Proposed course')).toContainText('Awaiting approval')
})

test('the Drafts tab and the draft figure keep counting a course that was not approved', async ({ page }) => {
  await setup(page, { role: 'instructor', rpc: { course_tasks: () => ({ json: [DECLINED] }) } })
  await page.goto('/o/abc/teach')
  await expect(page.getByText('3 in draft')).toBeVisible()
  await page.goto('/o/abc/teach/courses?status=draft')
  await expect(page.getByRole('tab', { name: 'Drafts' })).toContainText('3')
  await expect(row(page, 'ZZ Refused course')).toContainText('Not approved')
})

test('the list asks for both at the same time and never shows Draft first', async ({ page }) => {
  await setup(page, { role: 'instructor', rpc: { course_tasks: () => ({ json: [DECLINED] }) } })
  const gate: Record<string, () => void> = {}
  const asked: string[] = []
  for (const [name, pattern] of [['courses', '**/rest/v1/courses?**'], ['tasks', '**/rest/v1/rpc/course_tasks']] as const) {
    const open = new Promise<void>((resolve) => (gate[name] = resolve))
    await page.route(pattern, async (route) => {
      if (route.request().method() !== 'OPTIONS') {
        asked.push(name)
        await open
      }
      await route.fallback()
    })
  }
  await page.goto('/o/abc/teach/courses')
  await expect.poll(() => [...new Set(asked)].sort()).toEqual(['courses', 'tasks'])
  gate.courses()
  await page.waitForResponse('**/rest/v1/courses?**')
  await expect(page.getByText('ZZ Refused course')).toHaveCount(0)
  gate.tasks()
  await expect(row(page, 'ZZ Refused course')).toContainText('Not approved')
})

test('the course itself carries the same badge as the lists', async ({ page }) => {
  await setup(page, {
    role: 'instructor',
    courses: [{ ...REFUSED, course_modules: [] }],
    rpc: {
      course_last_decline: () => ({ json: [{ reason: 'Add the emergency numbers.', declined_at: '2026-12-27T09:00:00Z' }] }),
      course_publication_checklist: () => ({ json: [] }),
    },
  })
  await page.goto(`/o/abc/teach/courses/${REFUSED.id}`)
  await expect(page.getByRole('heading', { level: 1 }).getByText('Not approved', { exact: true })).toBeVisible()
})

// Issues 61 and 86: captions and corrections waited without anyone being told.
const attention = (page: Page) => page.getByRole('region', { name: 'Needs your attention' })
const OVERVIEW_FAILED = "We couldn't check for waiting corrections and captions just now."
const COURSES_FAILED = "We couldn't check for waiting platform courses and corrections just now."
const LIVE = course(5, 'ZZ Second published course', { status: 'published' })

test('the organization overview lists captions and corrections that wait, in order', async ({ page }) => {
  const mock = await setup(page, {
    courses: [REFUSED, PROPOSED, PLAIN, PUBLISHED, LIVE],
    rpc: {
      org_learning_summary: () => ({ json: [{ course_id: PUBLISHED.id, course_title: PUBLISHED.title, course_status: 'published', learners: 3, completed: 1, overdue: 1 }] }),
      course_tasks: () => ({ json: [task(PUBLISHED, { corrections_to_decide: 1 }), task(LIVE, { corrections_to_decide: 2 }), task(PLAIN, { captions_to_check: 1 }), task(REFUSED, { captions_to_check: 3 })] }),
    },
  })
  mock.tables.invitations = () => ({ json: [{ id: 'i1', org_id: ORG.id, email: 'p@example.test', role: 'learner', status: 'pending', created_at: new Date(Date.now() - 6 * 86_400_000).toISOString(), expires_at: new Date(Date.now() + 86_400_000).toISOString(), accepted_at: null }] })
  await page.goto('/o/abc/manage')
  await expect(attention(page).getByRole('listitem')).toHaveText([
    /^1 course assignment is overdue/,
    /^A course is waiting for approvalZZ Proposed course/,
    /^1 video with captions to checkZZ Plain course/,
    /^3 videos with captions to checkZZ Refused course/,
    /^1 correction waiting for approvalZZ Published course/,
    /^2 corrections waiting for approvalZZ Second published course/,
    /^1 invitation expires within two days/,
  ])
  const to = `/o/abc/teach/courses`
  await expect(attention(page).getByRole('link', { name: 'Check captions of ZZ Plain course' })).toHaveAttribute('href', `${to}/${PLAIN.id}?tab=review`)
  await expect(attention(page).getByRole('link', { name: 'Review corrections of ZZ Published course' })).toHaveAttribute('href', `${to}/${PUBLISHED.id}?tab=review#corrections`)
})

test('a course with nothing for this admin adds nothing to the overview', async ({ page }) => {
  await setup(page, { courses: [PUBLISHED], rpc: { course_tasks: () => ({ json: [task(PUBLISHED)] }) } })
  await page.goto('/o/abc/manage')
  await expect(row(page, 'ZZ Published course')).toBeVisible()
  await expect(attention(page)).toHaveCount(0)
  await expect(page.getByText(OVERVIEW_FAILED)).toHaveCount(0)
})

test('the overview says when it could not check, and can try again', async ({ page }) => {
  let answer: { status?: number; json: unknown } = FAILED
  await setup(page, { rpc: { course_tasks: () => answer } })
  await page.goto('/o/abc/manage')
  const notice = page.getByRole('status').filter({ hasText: OVERVIEW_FAILED })
  await expect(notice).toBeVisible()
  await expect(attention(page)).toContainText('A course is waiting for approval')
  expect((await notice.boundingBox())!.y).toBeLessThan((await attention(page).boundingBox())!.y)
  answer = { json: [task(PUBLISHED, { corrections_to_decide: 1 })] }
  await notice.getByRole('button', { name: 'Try again' }).click()
  await expect(attention(page)).toContainText('1 correction waiting for approval')
  await expect(page.getByText(OVERVIEW_FAILED)).toHaveCount(0)
})

test('the platform courses list corrections that wait, one item per course', async ({ page }) => {
  await setup(page, { platform: true, rpc: { course_tasks: () => ({ json: [task(PUBLISHED, { corrections_to_decide: 1 }), task(REFUSED)] }) } })
  await page.goto('/admin/courses')
  await expect(attention(page).getByRole('listitem')).toHaveText([/^ZZ Published coursePlatform course · 1 correction waiting for approval/])
  await expect(attention(page).getByRole('link', { name: 'Review corrections of ZZ Published course' })).toHaveAttribute('href', `/admin/courses/${PUBLISHED.id}?tab=review#corrections`)
})

test('the platform courses say when corrections could not be checked, and can try again', async ({ page }) => {
  let answer: { status?: number; json: unknown } = FAILED
  await setup(page, { platform: true, rpc: { course_tasks: () => answer } })
  await page.goto('/admin/courses')
  const notice = page.getByRole('status').filter({ hasText: COURSES_FAILED })
  await expect(notice).toBeVisible()
  await expect(row(page, 'ZZ Published course')).toBeVisible()
  answer = { json: [] }
  await notice.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText(COURSES_FAILED)).toHaveCount(0)
})

for (const { path, platform, failed } of [
  { path: '/o/abc/manage', platform: false, failed: OVERVIEW_FAILED },
  { path: '/admin/courses', platform: true, failed: COURSES_FAILED },
]) {
  test(`before migration 0053 ${path} says nothing of corrections or captions`, async ({ page }) => {
    await setup(page, { platform, courses: [PUBLISHED], rpc: { course_tasks: () => MISSING } })
    await page.goto(path)
    await expect(row(page, 'ZZ Published course')).toBeVisible()
    await expect(page.getByText(failed)).toHaveCount(0)
    await expect(attention(page)).toHaveCount(0)
  })
}

// The button goes away with the notice when it works: the focus goes to the page, without scrolling it.
for (const { path, platform, failed } of [
  { path: '/o/abc/manage', platform: false, failed: OVERVIEW_FAILED },
  { path: '/admin/courses', platform: true, failed: COURSES_FAILED },
]) {
  test(`${path} keeps the focus on "Try again" when it fails again, and moves it to the page when it works`, async ({ page }) => {
    let answer: { status?: number; json: unknown } = FAILED
    await page.setViewportSize({ width: 1024, height: 500 })
    const mock = await setup(page, { platform, rpc: { course_tasks: () => answer } })
    const asked = () => mock.calls.filter((c) => c.name === 'course_tasks').length
    await page.goto(path)
    const again = page.getByRole('status').filter({ hasText: failed }).getByRole('button', { name: 'Try again' })
    await expect(again).toBeVisible()
    await page.waitForLoadState('networkidle')
    // Opening the page moves nothing.
    await expect(page.locator('#main-content')).not.toBeFocused()

    const before = asked()
    await again.focus()
    await page.keyboard.press('Enter')
    await expect.poll(asked).toBeGreaterThan(before)
    await page.waitForLoadState('networkidle')
    await expect(again).toBeFocused()

    answer = { json: [] }
    await page.keyboard.press('Enter')
    await expect(page.getByText(failed)).toHaveCount(0)
    await expect(page.locator('#main-content')).toBeFocused()
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
  })
}

// Issue 44: an AQS course waited for another Platform Admin without either page saying so.
const WAITING_TWO = [task(PROPOSED, { to_approve: true }), task(PLAIN, { to_approve: true })]
const emptyQueues: Mock['rpc'] = { platform_report: () => ({ json: [] }), organization_requests: () => ({ json: [] }), video_review_queue: () => ({ json: [] }) }

test('the platform courses list AQS courses that wait for approval before corrections', async ({ page }) => {
  await setup(page, { platform: true, rpc: { course_tasks: () => ({ json: [task(PUBLISHED, { corrections_to_decide: 2 }), task(PROPOSED, { to_approve: true })] }) } })
  await page.goto('/admin/courses')
  await expect(attention(page).getByRole('listitem')).toHaveText([
    /^ZZ Proposed coursePlatform course awaiting approval · decided by a Platform Admin who didn't propose it/,
    /^ZZ Published coursePlatform course · 2 corrections waiting for approval/,
  ])
  await expect(attention(page).getByRole('link', { name: 'Review course ZZ Proposed course' })).toHaveAttribute('href', `/admin/courses/${PROPOSED.id}?tab=review`)
})

test('the proposer is not asked to decide their own AQS course', async ({ page }) => {
  await setup(page, { platform: true, rpc: { ...emptyQueues, course_tasks: () => ({ json: [] }) } })
  await page.goto('/admin/courses')
  await expect(row(page, 'ZZ Proposed course')).toContainText('Awaiting approval')
  await expect(attention(page)).toHaveCount(0)
})

test('the platform overview names the one AQS course that waits, and counts several', async ({ page }) => {
  let waiting = WAITING_TWO.slice(0, 1)
  await setup(page, { platform: true, rpc: { ...emptyQueues, course_tasks: () => ({ json: waiting }) } })
  await page.goto('/admin')
  await expect(attention(page).getByRole('listitem')).toHaveText([/^1 platform course waiting for approvalZZ Proposed course · decided by a Platform Admin who didn't propose it/])
  await expect(attention(page).getByRole('link', { name: 'Review course' })).toHaveAttribute('href', `/admin/courses/${PROPOSED.id}?tab=review`)
  waiting = WAITING_TWO
  await page.reload()
  await expect(attention(page).getByRole('listitem')).toHaveText([/^2 platform courses waiting for approvalDecided by a Platform Admin who didn't propose them/])
  await expect(attention(page).getByRole('link', { name: 'Review courses' })).toHaveAttribute('href', '/admin/courses')
})

test('the platform overview says when it could not check the courses, and nothing before migration 0053', async ({ page }) => {
  let answer: { status?: number; json: unknown } = FAILED
  await setup(page, { platform: true, rpc: { ...emptyQueues, course_tasks: () => answer } })
  const notice = page.getByText("We couldn't check everything that is waiting just now. Open Workspace requests, Video reviews and Courses to see it.")
  await page.goto('/admin')
  await expect(notice).toBeVisible()
  answer = MISSING
  await page.reload()
  await expect(page.getByRole('table', { name: 'Organizations' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await expect(notice).toHaveCount(0)
  await expect(attention(page)).toHaveCount(0)
})
