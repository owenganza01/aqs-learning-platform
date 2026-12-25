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
  await expect(page.getByRole('heading', { name: /quiz/i }).filter({ hasText: /First|Last/ })).toHaveText([/First quiz/, /Last quiz/])
  expect(mock.calls.filter((c) => c.url.includes('lesson_contents'))).toEqual([])
})

test('an organization that does not exist is "not found", even when its other requests fail', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: { ...sessionTables(), platform_admins: () => ({ json: [{ user_id: USER.id }] }), organizations: () => ({ json: [] }) } })
  await page.goto('/admin/organizations/00000000-0000-4000-8000-0000000000ff')
  await expect(page.getByRole('heading', { name: "We couldn't find that page" })).toBeVisible()
})
