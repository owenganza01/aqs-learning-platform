import { expect, test } from '@playwright/test'
import { COURSE, mockSupabase, searchedCourses, sessionTables, signIn } from './mock-supabase.js'

// Three courses built from the shared fixture: titles, IDs and due dates differ.
const course = (id: string, title: string) => ({ ...COURSE, id, title, slug: title.toLowerCase().replace(/[^a-z]+/g, '-') })
const A = course('00000000-0000-4000-8000-0000000000a1', 'Zoning law')
const B = course('00000000-0000-4000-8000-0000000000a2', 'Budgeting basics')
const C = course('00000000-0000-4000-8000-0000000000a3', 'Applied statistics')
const LESSONS = COURSE.course_modules.flatMap((m) => m.lessons.map((l) => l.id))

function tables() {
  return {
    ...sessionTables(),
    // CM3-2: the catalog search runs in the database; answer like PostgREST would.
    courses: ({ url }: { url: URL }) => ({ json: searchedCourses(url, [A, B, C]) }),
    course_instructor_names: () => ({ json: [] }),
    enrollments: () => ({
      json: [
        // A (Zoning law): overdue, one lesson done; B (Budgeting basics): due later, not started; C (Applied statistics): completed, no due date.
        { id: 'e1', course_id: A.id, status: 'active', source: 'assigned', enrolled_at: '2026-10-01T00:00:00Z', due_at: '2026-10-10T21:59:00Z', completed_at: null },
        { id: 'e2', course_id: B.id, status: 'active', source: 'assigned', enrolled_at: '2026-10-01T00:00:00Z', due_at: '2099-01-01T21:59:00Z', completed_at: null },
        { id: 'e3', course_id: C.id, status: 'completed', source: 'self', enrolled_at: '2026-10-01T00:00:00Z', due_at: null, completed_at: '2026-10-20T00:00:00Z' },
      ],
    }),
    lesson_progress: () => ({
      json: [{ course_id: A.id, lesson_id: LESSONS[0] }, ...LESSONS.map((lesson_id) => ({ course_id: C.id, lesson_id }))],
    }),
    lesson_contents: () => ({ json: [] }),
    lesson_resources: () => ({ json: [] }),
  }
}

const titles = (page: import('@playwright/test').Page) =>
  page.getByRole('table', { name: 'My courses' }).locator('tbody tr').getByRole('link').and(page.locator('[href^="/courses/"]')).allTextContents()

test('I2: My courses filters by status and overdue, and sorts by due date, title and progress', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: tables() })
  await page.goto('/my-courses')
  await expect(page.getByRole('link', { name: 'Zoning law', exact: true })).toBeVisible()
  // Default sort: due date, soonest first; undated last.
  expect(await titles(page)).toEqual(['Zoning law', 'Budgeting basics', 'Applied statistics'])
  await expect(page.getByRole('table', { name: 'My courses' }).getByText(/^Overdue · /)).toBeVisible()

  await page.getByLabel('Sort by').selectOption('progress')
  expect(await titles(page)).toEqual(['Budgeting basics', 'Zoning law', 'Applied statistics'])
  await page.getByLabel('Sort by').selectOption('title')
  expect(await titles(page)).toEqual(['Applied statistics', 'Budgeting basics', 'Zoning law'])

  await page.getByRole('tab', { name: /Overdue/ }).click()
  expect(await titles(page)).toEqual(['Zoning law'])
  await page.getByRole('tab', { name: /Completed/ }).click()
  expect(await titles(page)).toEqual(['Applied statistics'])
  await page.getByRole('tab', { name: /In progress/ }).click()
  expect(await titles(page)).toEqual(['Zoning law'])
  await page.getByRole('tab', { name: /Not started/ }).click()
  expect(await titles(page)).toEqual(['Budgeting basics'])
})

test('I7: the catalog searches as you type and says when nothing matches', async ({ page }) => {
  await mockSupabase(page, { tables: tables() })
  await page.goto('/catalog')
  await expect(page.getByRole('heading', { name: 'Zoning law' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '3 courses' })).toBeVisible()
  await page.getByLabel('Search courses').fill('  BUDGET ')
  await expect(page.getByRole('heading', { name: 'Budgeting basics' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Zoning law' })).toHaveCount(0)
  await expect(page.getByText('1 course match')).toBeVisible() // CM3-2: counted by the database
  await page.getByLabel('Search courses').fill('quantum')
  await expect(page.getByRole('heading', { name: 'No matching courses' })).toBeVisible()
  await page.getByLabel('Search courses').fill('')
  await expect(page.getByRole('heading', { name: 'Applied statistics' })).toBeVisible()
})

function suspendedTables() {
  // The course record is hidden (P11), only the learner's own enrolment row is readable.
  return {
    ...sessionTables(),
    courses: () => ({ json: [] }),
    course_instructor_names: () => ({ json: [] }),
    enrollments: () => ({
      json: [{ id: 'e9', course_id: A.id, status: 'active', source: 'self', enrolled_at: '2026-10-01T00:00:00Z', due_at: null, completed_at: null }],
    }),
    lesson_progress: () => ({ json: [] }),
    lesson_contents: () => ({ json: [] }),
    lesson_resources: () => ({ json: [] }),
  }
}

test('D38 #10: a course of a suspended organization is listed by title only, with a notice', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, {
    tables: suspendedTables(),
    rpc: { my_enrolled_course_titles: () => ({ json: [{ course_id: A.id, title: 'Zoning law', status: 'published', org_is_active: false }] }) },
  })
  await page.goto('/my-courses')
  await expect(page.getByRole('heading', { name: 'Not available right now' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Courses not available right now' }).getByRole('heading', { name: 'Zoning law' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Resume|Start/ })).toHaveCount(0)
  await page.goto('/learn')
  await expect(page.getByText('Zoning law is not available right now.')).toBeVisible()
})

test('before migration 0016 a hidden course simply stays hidden (transition fallback)', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, {
    tables: suspendedTables(),
    rpc: { my_enrolled_course_titles: () => ({ status: 404, json: { code: 'PGRST202', message: 'Could not find the function' } }) },
  })
  await page.goto('/my-courses')
  await expect(page.getByRole('heading', { name: 'Start your first course' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Not available right now' })).toHaveCount(0)
})

/* Issue 94: a course that can't be opened right now is neither finished nor the first one still to come. */
const HIDDEN = { ...A, title: 'Zoning law' }
function withHidden(hidden: 'active' | 'completed', others: Array<typeof B> = []) {
  const completedAt = '2026-10-20T00:00:00Z'
  const enrolment = (course: typeof A, status: string) => ({ id: course.id, course_id: course.id, status, source: 'self', enrolled_at: '2026-10-01T00:00:00Z', due_at: null, completed_at: status === 'completed' ? completedAt : null })
  return {
    tables: {
      ...suspendedTables(),
      courses: ({ url }: { url: URL }) => ({ json: url.searchParams.has('id') ? [] : others }),
      enrollments: () => ({ json: [enrolment(HIDDEN, hidden), ...others.map((c) => enrolment(c, c.id === C.id ? 'completed' : 'active'))] }),
      lesson_progress: () => ({ json: others.filter((c) => c.id === C.id).flatMap((c) => LESSONS.map((lesson_id) => ({ course_id: c.id, lesson_id }))) }),
      quiz_attempts: () => ({ json: [] }),
    },
    rpc: { my_enrolled_course_titles: () => ({ json: [{ course_id: HIDDEN.id, title: HIDDEN.title, status: 'published', org_is_active: false }] }) },
  }
}

test('Home welcomes someone back whose only course is not available right now', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, withHidden('active'))
  await page.goto('/learn')
  await expect(page.getByText('You have no courses to finish right now.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'No courses to continue right now' })).toBeVisible()
  await expect(page.getByText('You can join a course that is open to everyone.')).toBeVisible()
  await expect(page.getByRole('main').getByRole('link', { name: 'Browse courses' })).toHaveAttribute('href', '/catalog')
  await expect(page.getByText('Start your first course')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Welcome back, Ada')
})

test('Home does not say that everything is finished while an unfinished course is not available', async ({ page }) => {
  await signIn(page)
  const mock = await mockSupabase(page, withHidden('active', [C]))
  await page.goto('/learn')
  await expect(page.getByText('You have no courses to finish right now.')).toBeVisible()
  await expect(page.getByText('You have finished all your courses.')).toHaveCount(0)
  // With the hidden course finished too, or another one open, the sentence is the usual one.
  Object.assign(mock, withHidden('completed', [C]))
  await page.reload()
  await expect(page.getByText('You have finished all your courses.')).toBeVisible()
  Object.assign(mock, withHidden('active', [B]))
  await page.reload()
  await expect(page.getByText('You have 1 course to finish.')).toBeVisible()
})

/* Issue 100: the notice touched the large card, and a heading below it read as part of it. */
for (const [what, others, next] of [['the large card', [B], 'Start learning'], ['the heading', [], 'My courses']] as const) {
  test(`Home keeps 24 px between the notice and ${what}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await signIn(page)
    await mockSupabase(page, withHidden('active', [...others]))
    await page.goto('/learn')
    const notice = page.getByRole('status').filter({ hasText: 'Zoning law is not available right now.' })
    const below = page.getByRole('region', { name: next, exact: true })
    await expect(below).toBeVisible()
    await expect.poll(async () => {
      const [top, bottom] = [(await notice.boundingBox())!, (await below.boundingBox())!]
      return bottom.y - top.y - top.height
    }).toBe(24)
  })
}

/* Issue 93: the courses that can't be opened are named below the others, also while a filter matches nothing. */
test('My courses names a course that is not available below the ones that are', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, withHidden('active', [B]))
  await page.goto('/my-courses')
  const section = page.getByRole('region', { name: 'Not available right now' })
  await expect(section).toContainText('The organization is closed for the moment, or your access to it is paused or has ended. Your records are kept.')
  await expect(section.getByRole('heading', { level: 3 })).toHaveText([HIDDEN.title])
  await expect(section.getByRole('link')).toHaveCount(0)
  const table = (await page.getByRole('table', { name: 'My courses' }).boundingBox())!
  expect((await section.boundingBox())!.y).toBeGreaterThanOrEqual(table.y + table.height + 32)
  await page.getByRole('tab', { name: /^Completed/ }).click()
  await expect(page.getByRole('heading', { name: 'Nothing here' })).toBeVisible()
  await expect(section).toBeVisible()
})

/* Issue 95: an address of an own course that can't be opened right now says so; to anyone else it is an unknown page. */
const addresses = (id: string) => [`/courses/${id}`, `/learn/courses/${id}/lessons/${LESSONS[0]}`, `/learn/courses/${id}/quizzes/${LESSONS[1]}`, `/learn/courses/${id}/complete`]
const NOT_FOUND = "We couldn't find that page"
const UNREADABLE = { ...suspendedTables(), quizzes: () => ({ json: [] }), quiz_attempts: () => ({ json: [] }) }

for (const path of addresses(HIDDEN.id))
  test(`${path} names an own course that is not available right now`, async ({ page }) => {
    await signIn(page)
    await mockSupabase(page, { ...withHidden('active'), tables: UNREADABLE })
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText("This course isn't available right now")
    const main = page.getByRole('main')
    await expect(main).toHaveCount(1)
    await expect(main.getByText('Course not available', { exact: true })).toBeVisible()
    await expect(main.getByText(HIDDEN.title, { exact: true })).toBeVisible()
    await expect(main).toContainText('The organization is closed for the moment, or your access to it is paused or has ended. Your records are kept.')
    await expect(main).toContainText('Ask your organization administrator, or contact AQS, if you think this is a mistake.')
    await expect(main.getByRole('link')).toHaveText(['Home', 'My courses'])
    await expect(main.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/learn')
    await expect(main.getByRole('link', { name: 'My courses' })).toHaveAttribute('href', '/my-courses')
  })

test('someone never enrolled sees and asks the same for a real closed course and an invented address', async ({ page }) => {
  await signIn(page)
  const real = '00000000-0000-4000-8000-0000000000f1' // not A: the test person has the same id
  const invented = '00000000-0000-4000-8000-0000000000ff'
  // The database hides the real course from this person, and their own titles hold another course.
  const mock = await mockSupabase(page, {
    tables: { ...UNREADABLE, enrollments: () => ({ json: [] }) },
    rpc: { my_enrolled_course_titles: () => ({ json: [{ course_id: B.id, title: B.title, status: 'published', org_is_active: false }] }) },
  })
  for (const at of [0, 1, 2, 3]) {
    const seen: Array<{ page: string; asked: string[] }> = []
    for (const id of [real, invented]) {
      mock.calls.length = 0
      await page.goto(addresses(id)[at])
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(NOT_FOUND)
      await page.waitForLoadState('networkidle')
      const asked = mock.calls.map((c) => `${c.method} ${c.url} ${JSON.stringify(c.body)}`.replaceAll(id, 'the-course')).sort()
      seen.push({ page: (await page.locator('body').innerHTML()).replaceAll(id, 'the-course'), asked })
    }
    expect(seen[0].asked.some((call) => call.includes('my_enrolled_course_titles'))).toBe(true)
    expect(seen[1]).toEqual(seen[0])
    await expect(page.getByText(B.title)).toHaveCount(0)
  }
})

test('the titles are asked for only when a signed-in person opens a course that cannot be read', async ({ page }) => {
  const mock = await mockSupabase(page, { ...withHidden('active'), tables: UNREADABLE })
  const asked = () => mock.calls.filter((c) => c.name === 'my_enrolled_course_titles').length
  await page.goto(`/courses/${HIDDEN.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(NOT_FOUND)
  await page.waitForLoadState('networkidle')
  expect(asked()).toBe(0)
  // Signed in: a wrong lesson or quiz of a course that can be read stays an unknown page.
  await signIn(page)
  mock.tables.courses = () => ({ json: [A] })
  const wrong = '00000000-0000-4000-8000-0000000000fe'
  for (const path of [`/learn/courses/${A.id}/lessons/${wrong}`, `/learn/courses/${A.id}/quizzes/${wrong}`]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(NOT_FOUND)
  }
  expect(asked()).toBe(0)
  // When the titles can't be read, the page is the usual one.
  mock.tables.courses = () => ({ json: [] })
  mock.rpc.my_enrolled_course_titles = () => ({ status: 500, json: { message: 'down' } })
  await page.goto(`/courses/${HIDDEN.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(NOT_FOUND)
  expect(asked()).toBeGreaterThan(0)
})
