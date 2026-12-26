import { expect, test } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn } from './mock-supabase.js'

/* Found while rehearsing the tester guide on staging (26 December 2026). */

const enrolment = (courseId: string, due: string | null = null) => ({ id: courseId, course_id: courseId, status: 'active', source: 'assigned', enrolled_at: '2026-12-01T00:00:00Z', due_at: due, completed_at: null })
const ARCHIVED = { ...COURSE, id: '00000000-0000-4000-8000-0000000000c9', title: 'Older course', status: 'archived' }

function tables(withOpenCourse: boolean) {
  return {
    ...sessionTables(),
    courses: ({ url }: { url: URL }) => ({ json: url.searchParams.has('id') ? [ARCHIVED] : [COURSE] }),
    enrollments: () => ({ json: [enrolment(ARCHIVED.id, '2026-12-02T00:00:00Z'), ...(withOpenCourse ? [enrolment(COURSE.id)] : [])] }),
    lesson_progress: () => ({ json: [] }),
  }
}

test('Home does not ask a learner to start or finish an archived course', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: tables(true) })
  await page.goto('/learn')
  await expect(page.getByText('You have 1 course to finish.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Start learning' }).getByRole('heading', { level: 3 })).toHaveText(COURSE.title)
  const row = page.getByRole('row', { name: /Older course/ })
  await expect(row).toContainText('Archived')
  await expect(row).toContainText('Closed')
  await expect(row).not.toContainText('Overdue')
  await expect(row.getByRole('link', { name: 'View Older course' })).toBeVisible()
})

test('with only an archived course left, nothing is waiting and nothing is overdue', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: tables(false) })
  await page.goto('/learn')
  await expect(page.getByText('You have no courses to finish.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Start learning' })).toHaveCount(0)
  await page.goto('/my-courses')
  await expect(page.getByRole('tab', { name: /Overdue/ })).toContainText('0')
  await expect(page.getByRole('tab', { name: /Not started/ })).toContainText('0')
  await expect(page.getByRole('row', { name: /Older course/ })).toContainText('Closed')
})

test('the certificate check can be found from the public footer, Help and My certificates', async ({ page }) => {
  await mockSupabase(page, { tables: { ...sessionTables(), courses: () => ({ json: [] }) }, rpc: { my_certificates: () => ({ json: [] }) } })
  await page.goto('/')
  await page.getByRole('contentinfo').getByRole('link', { name: 'Check a certificate' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Check a certificate' })).toBeVisible()
  await page.goto('/help')
  await expect(page.getByRole('main').getByRole('link', { name: 'check a certificate' })).toHaveAttribute('href', '/verify-certificate')
  await signIn(page)
  await page.goto('/certificates')
  await expect(page.getByRole('main').getByRole('link', { name: 'Check a certificate' })).toHaveAttribute('href', '/verify-certificate')
})

const colour = (el: Element) => getComputedStyle(el).backgroundColor

test('the bright lesson button is the one that records progress, then the one that moves on', async ({ page }) => {
  let done: Array<{ course_id: string; lesson_id: string }> = []
  const lessons = COURSE.course_modules[0].lessons
  await signIn(page)
  await mockSupabase(page, {
    tables: { ...sessionTables(), courses: () => ({ json: [COURSE] }), enrollments: () => ({ json: [enrolment(COURSE.id)] }), lesson_progress: () => ({ json: done }), lesson_contents: () => ({ json: [{ lesson_id: lessons[0].id, body: 'Text.', video_path: null, youtube_id: null }] }), lesson_resources: () => ({ json: [] }), course_instructor_names: () => ({ json: [] }), quizzes: () => ({ json: [] }) },
    rpc: { complete_lesson: () => { done = [{ course_id: COURSE.id, lesson_id: lessons[0].id }]; return { json: null } } },
  })
  await page.goto(`/learn/courses/${COURSE.id}/lessons/${lessons[0].id}`)
  const mark = page.getByRole('button', { name: 'Mark as done' })
  const next = page.getByRole('link', { name: /Next lesson|Go to quiz/ })
  await expect(mark).toHaveCSS('background-color', 'rgb(29, 78, 216)')
  expect(await next.evaluate(colour)).not.toBe('rgb(29, 78, 216)')
  await mark.click()
  await expect(page.getByRole('button', { name: 'Completed' })).toBeDisabled()
  await expect(next).toHaveCSS('background-color', 'rgb(29, 78, 216)')
})

test('the home page sends a signed-in person to their own courses instead of asking them to sign in', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: { ...sessionTables(), courses: () => ({ json: [] }) } })
  await page.goto('/')
  const main = page.getByRole('main')
  await expect(main.getByRole('link', { name: 'Go to my workspace' })).toHaveAttribute('href', '/home')
  await expect(main.getByText('Invited by your organization?')).toHaveCount(0)
})

test('a search that finds nothing offers a way back to all courses', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: { ...sessionTables(), courses: ({ url }) => ({ json: /ilike|imatch/.test(decodeURIComponent(url.search)) ? [] : [COURSE] }), enrollments: () => ({ json: [] }) } })
  await page.goto('/catalog')
  await page.getByLabel('Search courses').fill('scam emails')
  await expect(page.getByText('No course matches "scam emails". Try another word.')).toBeVisible()
  await page.getByRole('button', { name: 'Show all courses' }).click()
  await expect(page.getByRole('link', { name: COURSE.title })).toBeVisible()
  await expect(page.getByLabel('Search courses')).toHaveValue('')
  await expect(page.getByLabel('Search courses')).toBeFocused()
})
