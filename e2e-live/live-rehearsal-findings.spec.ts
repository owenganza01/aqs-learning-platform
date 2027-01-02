import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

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
  // The example of a learner's home page would look like their own progress.
  await expect(main.getByText('Continue learning')).toHaveCount(0)
  await expect(page.locator('figure[data-product-preview]')).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  const hero = (await main.locator('section').first().boundingBox())!
  const button = (await main.getByRole('link', { name: 'Go to my workspace' }).boundingBox())!
  expect(hero.y + hero.height - (button.y + button.height), 'room under the buttons on a phone').toBeGreaterThanOrEqual(40)
})

test('someone who has no course yet is welcomed, not welcomed back', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: { ...sessionTables(), courses: () => ({ json: [COURSE] }), enrollments: () => ({ json: [] }), lesson_progress: () => ({ json: [] }) } })
  await page.goto('/learn')
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome, Ada' })).toBeVisible()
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

test('a search with one unknown word shows the closest courses and says so', async ({ page }) => {
  const other = { ...COURSE, id: '00000000-0000-4000-8000-0000000000c9', title: 'A course on phishing emails at work', slug: 'phishing' }
  const asked: string[] = []
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables(),
      courses: ({ url }) => {
        const query = decodeURIComponent(url.search.replace(/\+/g, ' '))
        if (!query.includes('ilike')) return { json: [COURSE] }
        asked.push(query)
        // Every word has its own or=(…); the closest courses are asked for with all words in one.
        return { json: (query.match(/[?&]or=/g) ?? []).length > 1 ? [] : [{ ...COURSE, title: 'A course on work' }, other] }
      },
      enrollments: () => ({ json: [] }),
    },
  })
  await page.goto('/catalog')
  await page.getByLabel('Search courses').fill('scam emails at work')
  await expect(page.getByText('No course has all of these words. These are the closest.')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '2 close matches' })).toBeVisible()
  // The course with more of the words comes first, whatever the alphabet says.
  await expect(page.getByRole('list', { name: 'Courses' }).getByRole('heading')).toHaveText([other.title, 'A course on work'])
  // Small words such as "at" would match everything.
  expect(asked.at(-1)).not.toContain('%at%')
})

/* Task 7: an Organization Admin assigns a course and asks whether the learner has started. */
const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Larkfield Foods', slug: 'larkfield', status: 'active' }
const TAUGHT = {
  id: '00000000-0000-4000-8000-0000000000d1', org_id: ORG.id, owner_type: 'organization', title: 'Tidy desks', slug: 'tidy-desks', summary: '',
  thumbnail_path: null, status: 'published', visibility: 'organization', enrollment_policy: 'assigned', publication_requested_at: null,
  updated_at: '2026-12-26T00:00:00Z', published_at: '2026-12-26T00:00:00Z', course_staff: [{ user_id: 'u9' }],
  course_modules: [{ id: 'm1', title: 'Week one', position: 0, lessons: [
    { id: 'l1', title: 'Why tidy up', type: 'reading', position: 0, is_preview: false, preview_requested_at: null, lesson_contents: [{ body: 'Text.', video_path: null, youtube_id: null }], lesson_resources: [], quizzes: [] },
  ] }],
}
const LONG = 'a.very.long.address+with-a-tag@training.example.test'
const member = (id: string, name: string, roles: string[], email: string) => ({ user_id: id, full_name: name, email, roles, member_since: '2026-12-01T00:00:00Z' })

async function asOrg(page: Page, roles: string[], learners: unknown[] = []) {
  await signIn(page)
  return mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: roles.map((role) => ({ role })), organizations: ORG }]),
      courses: () => ({ json: [{ ...TAUGHT, course_staff: [{ user_id: roles.includes('instructor') ? USER.id : 'u9' }] }] }),
      enrollments: () => ({ json: [] }),
    },
    rpc: {
      course_people: () => ({ json: [] }),
      course_learners: () => ({ json: learners }),
      quiz_results: () => ({ json: [] }),
      organization_suspended_members: () => ({ json: [] }),
      organization_members: () => ({ json: [member('u2', 'Test Learner', ['learner'], LONG), member('u3', 'Test Teacher', ['instructor', 'learner'], 'teacher@example.test')] }),
    },
  })
}

test('an Organization Admin gets from Learners, and from a published course, to the form that assigns it', async ({ page }) => {
  await asOrg(page, ['org_admin'])
  await page.goto('/o/larkfield/teach/learners')
  await expect(page.getByText('No current members are enrolled')).toBeVisible()
  await page.getByRole('link', { name: 'Assign learners' }).click()
  const form = page.getByRole('region', { name: 'Learners', exact: true })
  await expect(form.getByLabel('Member')).toBeFocused()
  await expect(form).toBeInViewport({ ratio: 0.9 })
  // Issue 62: said before the person assigns, because neither can be changed afterwards.
  await expect(form.getByLabel('Due date')).toHaveAccessibleDescription('You can’t add, change or remove it later.')
  await expect(form.getByText('Members you assign see the course in My courses. You can’t undo an assignment.')).toBeVisible()
  await page.getByRole('tab', { name: 'Review and publish' }).click()
  await page.getByRole('region', { name: 'Learners can take this course' }).getByRole('link', { name: 'Assign learners' }).click()
  await expect(form.getByLabel('Member')).toBeFocused()
  await expect(form).toBeInViewport({ ratio: 0.9 })
})

test('where a course is assigned, its enrolled learners lead to their progress', async ({ page }) => {
  await asOrg(page, ['org_admin'], [{ user_id: 'u2', display_name: 'Test Learner', source: 'assigned', status: 'active', enrolled_at: '2026-12-01T00:00:00Z', completed_at: null, due_at: null, lessons_done: 0, lessons_total: 1 }])
  await page.goto(`/o/larkfield/teach/courses/${TAUGHT.id}?tab=access`)
  await expect(page.getByText('1 current member enrolled')).toBeVisible()
  await page.getByRole('link', { name: 'See their progress' }).click()
  await expect(page).toHaveURL(new RegExp(`/o/larkfield/teach/learners\\?course=${TAUGHT.id}$`))
})

/* Issue 89: the database gives an admin who is not on the course staff current members only (G1). Course staff see everyone. */
const MEMBERS_ONLY = 'This page shows your current members only. Records of suspended and former members are kept.'
const ENROLLED = { user_id: 'u2', display_name: 'Test Learner', source: 'assigned', status: 'active', enrolled_at: '2026-12-01T00:00:00Z', completed_at: null, due_at: null, lessons_completed: 0, lessons_total: 1 }
const WITH_QUIZ = { ...TAUGHT, course_modules: [{ ...TAUGHT.course_modules[0], lessons: [{ ...TAUGHT.course_modules[0].lessons[0], type: 'quiz', quizzes: [{ id: 'q1' }] }] }] }

for (const onStaff of [false, true]) {
  const who = onStaff ? 'an admin on the course staff is not told' : 'an admin who is not on the course staff is told'
  test(`${who} that only current members are shown`, async ({ page }) => {
    const roles = onStaff ? ['org_admin', 'instructor'] : ['org_admin']
    const mock = await asOrg(page, roles)
    mock.tables.courses = () => ({ json: [{ ...WITH_QUIZ, course_staff: [{ user_id: onStaff ? USER.id : 'u9' }] }] })
    const note = page.getByText(MEMBERS_ONLY, { exact: true })

    await page.goto('/o/larkfield/teach/learners')
    await expect(page.getByText(onStaff ? 'No one is enrolled yet' : 'No current members are enrolled', { exact: true })).toBeVisible()
    await expect(note).toHaveCount(onStaff ? 0 : 1)
    await page.getByRole('tab', { name: /^Quiz results/ }).click()
    await expect(page.getByText(onStaff ? 'No attempts yet' : 'No attempts by current members', { exact: true })).toBeVisible()
    await expect(page.getByText(onStaff ? 'Results appear here after learners submit this quiz.' : 'Results appear here after they submit this quiz.', { exact: true })).toBeVisible()
    await expect(note).toHaveCount(onStaff ? 0 : 1)

    const access = `/o/larkfield/teach/courses/${TAUGHT.id}?tab=access`
    await page.goto(access)
    await expect(page.getByText(onStaff ? 'Nobody enrolled yet' : 'No current members enrolled', { exact: true })).toBeVisible()

    // With learners the note stays: if it came only with an empty list, it would say that someone is left out.
    mock.rpc.course_learners = () => ({ json: [ENROLLED, { ...ENROLLED, user_id: 'u3', display_name: 'Test Teacher' }] })
    await page.goto(access)
    await expect(page.getByText(onStaff ? '2 learners enrolled' : '2 current members enrolled', { exact: true })).toBeVisible()
    await page.goto('/o/larkfield/teach/learners')
    await expect(page.getByRole('row', { name: /Test Learner/ })).toBeVisible()
    await expect(note).toHaveCount(onStaff ? 0 : 1)
  })
}

test('for the course staff the badge counts every learner', async ({ page }) => {
  await asOrg(page, ['org_admin', 'instructor'], [ENROLLED])
  await page.goto(`/o/larkfield/teach/courses/${TAUGHT.id}?tab=access`)
  await expect(page.getByText('1 learner enrolled', { exact: true })).toBeVisible()
})

test('an instructor, who cannot assign, is not offered it', async ({ page }) => {
  await asOrg(page, ['instructor'])
  await page.goto('/o/larkfield/teach/learners')
  await expect(page.getByText('No one is enrolled yet')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Assign learners' })).toHaveCount(0)
})

test('the learner list says who has not started', async ({ page }) => {
  const learner = (id: string, name: string, done: number) => ({ user_id: id, display_name: name, source: 'assigned', status: 'active', enrolled_at: '2026-12-26T00:00:00Z', due_at: '2099-01-01T00:00:00Z', completed_at: null, lessons_completed: done, lessons_total: 2 })
  await asOrg(page, ['org_admin'], [learner('u2', 'Test Learner', 0), learner('u3', 'Test Teacher', 1)])
  await page.goto('/o/larkfield/teach/learners')
  await expect(page.getByRole('row', { name: /Test Learner/ })).toContainText('Not started')
  await expect(page.getByRole('row', { name: /Test Teacher/ })).toContainText('In progress')
})

for (const width of [1024, 1280, 1440]) {
  test(`at ${width} px the members list shows names on one line and long addresses on two at most`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await asOrg(page, ['org_admin'])
    await page.goto('/o/larkfield/manage/members')
    const table = page.getByRole('table')
    const height = async (text: string) => (await table.getByText(text, { exact: true }).first().boundingBox())!.height
    await expect(table.getByText('Test Learner', { exact: true }).first()).toBeVisible()
    expect(await height('Test Learner')).toBeLessThan(30)
    expect(await height(LONG)).toBeLessThan(50)
    expect(await table.evaluate((t) => t.scrollWidth <= t.parentElement!.clientWidth + 1), 'no sideways scrolling').toBe(true)
  })
}
