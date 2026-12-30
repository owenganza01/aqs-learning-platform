import { expect, test } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

/*
 * Pages ask for what they need at the same time, and only for what they show (26 December 2026). Each request that
 * waits for another adds a full trip to the server. MOCKED Supabase API, synthetic data.
 */
const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Test Org', slug: 'abc', status: 'active' }
const member = [{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'org_admin' }], organizations: ORG }]
const enrolment = (courseId: string) => ({ id: courseId, course_id: courseId, status: 'active', source: 'assigned', enrolled_at: '2026-12-01T00:00:00Z', due_at: null, completed_at: null })
const ARCHIVED = { ...COURSE, id: '00000000-0000-4000-8000-0000000000c9', title: 'Older course', status: 'archived' }

for (const archived of [false, true])
  test(`My courses asks for courses ${archived ? 'again only for an archived one' : 'once'}`, async ({ page }) => {
    await signIn(page)
    const mock = await mockSupabase(page, {
      tables: {
        ...sessionTables(),
        courses: ({ url }) => ({ json: url.searchParams.has('id') ? [ARCHIVED] : [COURSE] }),
        enrollments: () => ({ json: [enrolment(COURSE.id), ...(archived ? [enrolment(ARCHIVED.id)] : [])] }),
        // One finished lesson, and one from a course the person is not enrolled in, which must not count.
        lesson_progress: () => ({ json: [{ course_id: COURSE.id, lesson_id: COURSE.course_modules[0].lessons[0].id }, { course_id: 'elsewhere', lesson_id: 'x' }] }),
      },
    })
    await page.goto('/my-courses')
    await expect(page.getByRole('link', { name: COURSE.title }).first()).toBeVisible()
    await expect(page.getByRole('row', { name: /Introduction to Regression/ })).toContainText('1 of 2')
    await expect(page.getByRole('link', { name: 'Older course', exact: true })).toHaveCount(archived ? 1 : 0)
    const byId = mock.calls.filter((c) => c.name === 'courses').map((c) => new URL(c.url).searchParams.get('id')).filter(Boolean)
    expect([...new Set(byId)]).toEqual(archived ? [`in.(${ARCHIVED.id})`] : [])
  })

test('Learners asks for the quizzes of a course, never for its lesson text', async ({ page }) => {
  await signIn(page)
  const quizCourse = { ...COURSE, org_id: ORG.id, owner_type: 'organization', course_staff: [{ user_id: USER.id }], course_modules: [
    { position: 1, lessons: [{ id: 'b', title: 'Last quiz', position: 0, quizzes: [{ id: 'q2' }] }] },
    { position: 0, lessons: [{ id: 'c', title: 'First quiz', position: 1, quizzes: { id: 'q1' } }, { id: 'a', title: 'A reading', position: 0, quizzes: [] }] },
  ] }
  const mock = await mockSupabase(page, {
    tables: { ...sessionTables(member), courses: () => ({ json: [quizCourse] }) },
    rpc: { course_learners: () => ({ json: [{ user_id: 'u1', display_name: 'Test Learner', source: 'assigned', status: 'active', enrolled_at: '2026-12-01T00:00:00Z', due_at: null, completed_at: null, lessons_completed: 1, lessons_total: 3 }] }), quiz_results: () => ({ json: [] }) },
  })
  await page.goto('/o/abc/teach/learners')
  await expect(page.getByText('Test Learner').first()).toBeVisible()
  await page.getByRole('tab', { name: /^Quiz results/ }).click()
  await expect(page.getByLabel('Quiz', { exact: true }).getByRole('option')).toHaveText(['First quiz', 'Last quiz'])
  expect(mock.calls.filter((c) => c.url.includes('lesson_contents'))).toEqual([])
})

test('an organization that does not exist is "not found", even when its other requests fail', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: { ...sessionTables(), platform_admins: () => ({ json: [{ user_id: USER.id }] }), organizations: () => ({ json: [] }) } })
  await page.goto('/admin/organizations/00000000-0000-4000-8000-0000000000ff')
  await expect(page.getByRole('heading', { name: "We couldn't find that page" })).toBeVisible()
})

test('course lists do not ask who proposed a course: no list shows it', async ({ page }) => {
  await signIn(page)
  const listed = { ...COURSE, org_id: ORG.id, owner_type: 'organization', status: 'published', publication_requested_at: '2026-12-01T00:00:00Z', course_staff: [{ user_id: USER.id }] }
  const mock = await mockSupabase(page, {
    tables: { ...sessionTables(member), courses: () => ({ json: [listed] }) },
    rpc: { course_learning_summary: () => ({ json: [{ course_id: COURSE.id, learners: 3, completed: 1, overdue: 0, quiz_attempted: 0, quiz_passed: 0 }] }), course_learners: () => ({ json: [] }), course_people: () => ({ json: [] }) },
  })
  await page.goto('/o/abc/teach/courses')
  await expect(page.getByRole('row', { name: /Introduction to Regression/ })).toContainText('3')
  await page.goto('/o/abc/teach/learners')
  await expect(page.getByLabel('Course', { exact: true })).toBeVisible()
  expect(mock.calls.filter((c) => c.name === 'course_people')).toEqual([])
})

// Found on staging, 26 December 2026: the loading placeholder's top margin moved the whole page 48 px down and back.
test('the page does not jump while a public page loads', async ({ page }) => {
  await page.addInitScript(() => {
    const shifts: number[] = []
    Object.assign(window, { shifts })
    new PerformanceObserver((list) => list.getEntries().forEach((e) => shifts.push((e as unknown as { value: number }).value))).observe({ type: 'layout-shift', buffered: true })
  })
  await mockSupabase(page, { tables: sessionTables() })
  // Hold the page's own code back, so the placeholder is on screen first.
  await page.route('**/SignIn*', async (route) => { await new Promise((r) => setTimeout(r, 600)); await route.continue() })
  await page.goto('/sign-in')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => (window as unknown as { shifts: number[] }).shifts.reduce((a, b) => a + b, 0))).toBeLessThan(0.05)
})

// Audit, 30 December 2026: a visitor's course page is short while it loads, so the footer stood in the window and was
// pushed out of it when the course arrived.
// A course as long as real ones: with one module the footer hardly moves.
const LONG = { ...COURSE, outcomes: ['Spot a hazard.', 'Report it.', 'Ask for help.', 'Work safely.'], course_modules: Array.from({ length: 6 }, (_, i) => ({ ...COURSE.course_modules[0], id: `m${i}`, title: `Module ${i + 1}`, position: i })) }
for (const [what, status, json] of [
  ['a course', 200, [LONG]],
  ['a course that does not exist', 200, []],
  ['a course that could not be loaded', 500, { message: 'down' }],
] as const)
  test(`the page does not jump when a visitor opens ${what}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.addInitScript(() => {
      const shifts: number[] = []
      Object.assign(window, { shifts })
      new PerformanceObserver((list) => list.getEntries().forEach((e) => shifts.push((e as unknown as { value: number }).value))).observe({ type: 'layout-shift', buffered: true })
    })
    await mockSupabase(page, { tables: { courses: () => ({ status, json }), course_instructor_names: () => ({ json: [] }), lesson_contents: () => ({ json: [] }) } })
    await page.route('**/rest/v1/courses**', async (route) => { await new Promise((r) => setTimeout(r, 600)); await route.fallback() })
    await page.goto(`/courses/${COURSE.id}`)
    await expect(page.getByText('Loading course')).toBeAttached()
    await expect(what === 'a course' ? page.getByRole('heading', { level: 1, name: COURSE.title }) : status === 500 ? page.getByRole('button', { name: 'Try again' }) : page.getByRole('heading', { name: "We couldn't find that page" })).toBeVisible()
    await page.waitForTimeout(300)
    expect(await page.evaluate(() => (window as unknown as { shifts: number[] }).shifts.reduce((a, b) => a + b, 0))).toBeLessThan(0.05)
  })
