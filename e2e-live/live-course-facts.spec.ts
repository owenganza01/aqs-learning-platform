import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn, USER, type Handler } from './mock-supabase.js'
import { settleAnimations } from '../e2e/settle-animations.js'

/*
 * Course facts (0046, D46): subject, level, time and outcomes on the card, the course page, the catalog filters
 * and in the builder; archiving a draft; and knowledge checks that keep their answers until asked.
 * MOCKED Supabase API, synthetic data. The database rules are in supabase/tests/database/380_course_facts.test.sql.
 */
const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Test Org', slug: 'abc', status: 'active' }
const member = (roles: string[]) => [{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: roles.map((role) => ({ role })), organizations: ORG }]
const FACTS = { category: 'Occupational Health & Safety', level: 'Beginner', duration_minutes: 45, outcomes: ['Spot a hazard.', 'Report it.'] }
const LIST = [
  { ...COURSE, ...FACTS, title: 'Safety at work', visibility: 'organization', enrollment_policy: 'assigned' },
  { ...COURSE, id: '00000000-0000-4000-8000-0000000000c2', title: 'Leading a team', category: 'Leadership & Human Resources', level: 'Intermediate', duration_minutes: 60, outcomes: [] },
]

const catalogCourses: Handler = ({ url }) => {
  const want = (key: string) => url.searchParams.get(key)?.replace(/^eq\./, '')
  if (!url.searchParams.has('offset')) return { json: LIST.map((c) => ({ category: c.category })) }
  const rows = LIST.filter((c) => (!want('category') || c.category === want('category')) && (!want('level') || c.level === want('level')))
  return { json: rows, headers: { 'Content-Range': `0-${Math.max(0, rows.length - 1)}/${rows.length}` } }
}
const EMPTY: Record<string, Handler> = Object.fromEntries(['enrollments', 'lesson_progress', 'lesson_contents', 'lesson_resources', 'course_instructor_names'].map((name) => [name, () => ({ json: [] })]))
const noA11yIssues = async (page: Page) => {
  await settleAnimations(page)
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([])
}

test('find a course by subject and level; the database filters, and a card is one link', async ({ page }) => {
  await signIn(page)
  const mock = await mockSupabase(page, { tables: { ...sessionTables(member(['learner'])), ...EMPTY, courses: catalogCourses } })
  await page.goto('/catalog')
  const cards = page.getByRole('list', { name: 'Courses' }).getByRole('listitem')
  await expect(cards).toHaveCount(2)
  const safety = cards.filter({ hasText: 'Safety at work' })
  await expect(safety).toContainText('Beginner · About 45 minutes · 2 lessons')
  // Not "assigned": this person has not been given it, and cannot join without the organization.
  await expect(safety).toContainText('Your organization assigns this course')
  await expect(cards.filter({ hasText: 'Leading a team' })).toContainText('Open to everyone')
  await expect(safety.getByRole('link')).toHaveCount(1)
  await noA11yIssues(page)

  await page.getByLabel('Subject').selectOption('Leadership & Human Resources')
  await expect(cards).toHaveCount(1)
  await expect(page.getByRole('status').filter({ hasText: 'match' })).toHaveText('1 course match')
  await page.getByLabel('Level').selectOption('Beginner')
  await expect(page.getByText('No matching courses')).toBeVisible()
  const last = mock.calls.filter((c) => c.name === 'courses' && c.url.includes('offset=')).at(-1)
  expect(new URL(last!.url).searchParams.get('category')).toBe('eq.Leadership & Human Resources')
  expect(new URL(last!.url).searchParams.get('level')).toBe('eq.Beginner')
  // The filters stay on the page, so the way back is always there.
  await page.getByLabel('Level').selectOption('')
  await page.getByLabel('Subject').selectOption('')
  await expect(cards).toHaveCount(2)
  await safety.click({ position: { x: 20, y: 20 } })
  await expect(page).toHaveURL(`/courses/${COURSE.id}`)
})

test('beside the filters, the number of matches stays on one line on a narrow laptop window', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await signIn(page)
  await mockSupabase(page, { tables: { ...sessionTables(member(['learner'])), ...EMPTY, courses: catalogCourses } })
  await page.goto('/catalog')
  await page.getByLabel('Subject').selectOption('Leadership & Human Resources')
  const count = page.getByRole('status').filter({ hasText: '1 course match' })
  await expect(count).toBeVisible()
  expect(await count.evaluate((el) => { const text = document.createRange(); text.selectNodeContents(el); return text.getClientRects().length })).toBe(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
})

test('without a list of subjects the courses still show', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: { ...sessionTables(member(['learner'])), ...EMPTY, courses: (request) => (request.url.searchParams.has('offset') ? catalogCourses(request) : { status: 500, json: { message: 'down' } }) } })
  await page.goto('/catalog')
  await expect(page.getByRole('link', { name: 'Safety at work' })).toBeVisible()
  await expect(page.getByLabel('Subject')).toHaveCount(0)
})

test('the course page shows the facts and outcomes from the course itself', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: { ...sessionTables(member(['learner'])), ...EMPTY, courses: () => ({ json: [{ ...LIST[0], summary: 'Category: Old · Level: Advanced · About 4 hours. Work safely.' }] }) } })
  await page.goto(`/courses/${COURSE.id}`)
  // Redesign of the learner pages (27 December 2026, changed assertion): the subject is above the title and the
  // other facts are beside "Enroll", each with its name.
  await expect(page.getByRole('main').getByText('Occupational Health & Safety')).toBeVisible()
  const facts = page.getByRole('region', { name: 'Join this course' }).locator('dl')
  await expect(facts).toContainText('About 45 minutes')
  await expect(facts).toContainText('Beginner')
  await expect(page.getByRole('heading', { name: 'What you will be able to do' })).toBeVisible()
  await expect(page.getByText('Spot a hazard.')).toBeVisible()
  await expect(page.getByText('Work safely.', { exact: true })).toBeVisible()
  await expect(page.getByText(/4 hours/)).toHaveCount(0)
})

/** A course as the builder reads it. */
const authoring = (changes: object) => ({
  ...LIST[0],
  org_id: ORG.id,
  owner_type: 'organization',
  status: 'draft',
  summary: 'Category: Old · Level: Advanced · About 4 hours. Work safely.',
  publication_requested_at: null,
  course_staff: [{ user_id: USER.id }],
  course_modules: [{ id: 'm1', title: 'One', position: 0, lessons: [{ id: 'l1', title: 'Read', type: 'reading', position: 0, is_preview: false, preview_requested_at: null, lesson_contents: [{ body: 'word '.repeat(476), video_path: null, youtube_id: null }], lesson_resources: [], quizzes: [] }] }],
  ...changes,
})
async function builder(page: Page, tab: string, course: object, roles = ['org_admin'], rpc: Record<string, Handler> = {}, current = () => course) {
  await signIn(page)
  const mock = await mockSupabase(page, {
    tables: { ...sessionTables(member(roles)), courses: () => ({ json: [current()] }) },
    rpc: { course_people: () => ({ json: [] }), organization_members: () => ({ json: [] }), course_learners: () => ({ json: [] }), course_publication_checklist: () => ({ json: [] }), ...rpc },
  })
  await page.goto(`/o/abc/teach/courses/${COURSE.id}?tab=${tab}`)
  await expect(page.getByRole('heading', { level: 1, name: /Safety at work/ })).toBeVisible()
  return mock
}

const save = (page: Page) => page.getByRole('group', { name: 'Save changes' })
test('the course page is saved once for all its parts, checked first, and says how long the text takes to read', async ({ page }) => {
  // The address of the old Details tab still arrives.
  const mock = await builder(page, 'details', authoring({}), ['instructor'], { set_course_facts: () => ({ json: null }), update_course_details: () => ({ json: null }) })
  await expect(page.getByRole('tab', { name: 'Course page' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('Subject')).toHaveValue('Occupational Health & Safety')
  await expect(page.getByText('takes about 2 minutes to read')).toBeVisible()
  // The labels once typed into the summary are not offered for editing twice.
  await expect(page.getByLabel('Summary')).toHaveValue('Work safely.')
  await expect(save(page).getByRole('button')).toHaveCount(0)
  await page.getByLabel('Time in minutes').fill('1.5')
  await expect(page.getByText('Enter whole minutes, from 1 to 6000.')).toBeVisible()
  await save(page).getByRole('button', { name: 'Save course page' }).click()
  await expect(save(page).getByRole('alert')).toContainText('Enter whole minutes, from 1 to 6000.')
  expect(mock.calls.some((c) => c.name === 'set_course_facts')).toBe(false)
  await page.getByLabel('Time in minutes').fill('30')
  await page.getByLabel('Level').selectOption('Intermediate')
  await page.getByLabel('Outcome 1', { exact: true }).fill('  First thing. ')
  await page.getByLabel('Outcome 2', { exact: true }).fill('Second thing.')
  // Enter after the last outcome adds the next field; one left empty is not saved.
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Outcome 3', { exact: true })).toBeFocused()
  await page.getByLabel('Title', { exact: true }).fill('Safety at work, every day')
  // The card beside the form follows what is typed.
  await expect(page.getByRole('complementary', { name: 'Course card and cover image' })).toContainText('Safety at work, every day')
  await noA11yIssues(page)
  await page.keyboard.press('Control+s')
  await expect(page.getByText('Course page saved.')).toBeVisible()
  expect(mock.calls.find((c) => c.name === 'set_course_facts')?.body).toEqual({ p_course: COURSE.id, p_category: 'Occupational Health & Safety', p_level: 'Intermediate', p_duration_minutes: 30, p_outcomes: ['First thing.', 'Second thing.'] })
  expect(mock.calls.find((c) => c.name === 'update_course_details')?.body).toMatchObject({ p_title: 'Safety at work, every day', p_summary: 'Work safely.' })
})

test('a pasted list becomes one outcome for each line', async ({ page }) => {
  await builder(page, 'page', authoring({ outcomes: [] }), ['instructor'])
  await page.getByLabel('Outcome 1', { exact: true }).evaluate((field) => {
    const data = new DataTransfer()
    data.setData('text', '1. Spot a hazard\n- Report it\n\nCall for help')
    field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  for (const [i, text] of ['Spot a hazard', 'Report it', 'Call for help'].entries()) await expect(page.getByLabel(`Outcome ${i + 1}`, { exact: true })).toHaveValue(text)
})

test('an admin writes the one line shown on the card', async ({ page }) => {
  const mock = await builder(page, 'page', authoring({ tagline: 'Old line' }), ['org_admin'], { set_course_tagline: () => ({ json: null }) })
  await page.getByLabel('Short line').fill('  Work safely every day.  ')
  await save(page).getByRole('button', { name: 'Save course page' }).click()
  await expect(page.getByText('Course page saved.')).toBeVisible()
  expect(mock.calls.filter((c) => c.name === 'set_course_tagline').map((c) => c.body)).toEqual([{ p_course: COURSE.id, p_tagline: 'Work safely every day.' }])
  // Only what changed is sent.
  expect(mock.calls.some((c) => c.name === 'set_course_facts' || c.name === 'update_course_details')).toBe(false)
})
test('an instructor can save the facts of a draft, but not the line an admin writes', async ({ page }) => {
  const mock = await builder(page, 'page', authoring({ tagline: 'Old line' }), ['instructor'], { set_course_facts: () => ({ json: null }) })
  await expect(page.getByLabel('Short line')).toBeDisabled()
  await expect(page.getByText('Shown under the title. An admin writes it.')).toBeVisible()
  await page.getByLabel('Level').selectOption('Advanced')
  await save(page).getByRole('button', { name: 'Save course page' }).click()
  await expect(page.getByText('Course page saved.')).toBeVisible()
  expect(mock.calls.filter((c) => c.name === 'set_course_tagline')).toEqual([])
})

test('after a decline the people who edit the course read why, until they propose it again', async ({ page }) => {
  const declined: Handler = () => ({ json: [{ reason: 'Add the emergency numbers.', declined_at: '2026-12-24T22:00:00Z' }] })
  const mock = await builder(page, 'content', authoring({}), ['instructor'], { course_last_decline: declined })
  await expect(page.getByText('Not approved on')).toBeVisible()
  await expect(page.getByText('The approver wrote: “Add the emergency numbers.”')).toBeVisible()
  await noA11yIssues(page)
  // An older database without the function shows no notice and no error.
  mock.calls.length = 0
  mock.rpc.course_last_decline = () => ({ status: 404, json: { code: 'PGRST202', message: 'Could not find the function' } })
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: /Safety at work/ })).toBeVisible()
  await expect.poll(() => mock.calls.filter((c) => c.name === 'course_last_decline').length).toBeGreaterThan(0)
  await expect(page.getByText('Not approved on')).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a published course: an Organization Admin corrects the facts while the rest stays locked; an instructor cannot', async ({ page }) => {
  const mock = await builder(page, 'page', authoring({ status: 'published' }), ['org_admin'], { set_course_facts: () => ({ json: null }) })
  await expect(page.getByLabel('Title', { exact: true })).toBeDisabled()
  await expect(page.getByLabel('Summary')).toBeDisabled()
  await page.getByLabel('Level').selectOption('Advanced')
  await save(page).getByRole('button', { name: 'Save course page' }).click()
  await expect.poll(() => mock.calls.some((c) => c.name === 'set_course_facts')).toBe(true)
})
test('a published course: an instructor sees the facts but cannot change them', async ({ page }) => {
  await builder(page, 'page', authoring({ status: 'published' }), ['instructor'])
  await expect(page.getByLabel('Level')).toBeDisabled()
  await expect(page.getByLabel('Outcome 1', { exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Add an outcome' })).toHaveCount(0)
})

test('an Organization Admin archives a draft after a dialog that says what happens', async ({ page }) => {
  const mock = await builder(page, 'review', authoring({}), ['org_admin'], { archive_course: () => ({ json: null }) })
  await page.getByRole('button', { name: 'Archive draft' }).click()
  const dialog = page.getByRole('dialog', { name: 'Archive “Safety at work”?' })
  await expect(dialog).toContainText('can no longer be edited or published')
  await expect(dialog.getByRole('button', { name: 'Archive draft' })).toBeDisabled()
  await dialog.getByLabel('Reason for archiving').fill('Not needed')
  const checklists = () => mock.calls.filter((c) => c.name === 'course_publication_checklist').length
  const before = checklists()
  await dialog.getByRole('button', { name: 'Archive draft' }).click()
  await expect.poll(() => mock.calls.find((c) => c.name === 'archive_course')?.body).toEqual({ p_course: COURSE.id, p_reason: 'Not needed' })
  // An archived course has no publishing checklist, and the database refuses the question.
  await expect(dialog).toHaveCount(0)
  await page.waitForLoadState('networkidle')
  expect(checklists()).toBe(before)
})
for (const [who, roles, changes] of [
  ['an instructor', ['instructor'], {}],
  ['anyone while the draft awaits approval', ['org_admin'], { publication_requested_at: '2026-12-25T08:00:00Z' }],
] as const)
  test(`archiving a draft is not offered to ${who}`, async ({ page }) => {
    await builder(page, 'review', authoring(changes), [...roles])
    await expect(page.getByRole('list', { name: 'Where the course is' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Archive/ })).toHaveCount(0)
  })

test('a knowledge check keeps each answer until the learner asks for it', async ({ page }) => {
  await signIn(page)
  const lesson = COURSE.course_modules[0].lessons[0]
  const body = 'Compare your answers with the suggested answers at the end of this page.\n\n1. A hazard is:\n\n2. Report it to whom?\n\nSuggested answers\n1. Something that can cause harm.\n2. Your supervisor.'
  await mockSupabase(page, {
    tables: {
      ...sessionTables(member(['learner'])),
      ...EMPTY,
      courses: () => ({ json: [COURSE] }),
      enrollments: () => ({ json: [{ id: 'e1', course_id: COURSE.id, status: 'active', source: 'self', enrolled_at: '2026-12-01T00:00:00Z', due_at: null, completed_at: null }] }),
      lesson_contents: () => ({ json: [{ lesson_id: lesson.id, body, video_path: null, youtube_id: null }] }),
    },
  })
  await page.goto(`/learn/courses/${COURSE.id}/lessons/${lesson.id}`)
  await expect(page.getByText('Question 1 of 2')).toBeVisible()
  await expect(page.getByText('A hazard is:')).toBeVisible()
  await expect(page.getByText('Something that can cause harm.')).toHaveCount(0)
  const show = page.getByRole('button', { name: 'Show suggested answer to question 1' })
  await show.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Something that can cause harm.')).toBeVisible()
  await expect(page.getByText('Your supervisor.')).toHaveCount(0)
  await noA11yIssues(page)
  await page.getByRole('button', { name: 'Hide answer to question 1' }).click()
  await expect(page.getByText('Something that can cause harm.')).toHaveCount(0)
})

test('a visitor is told what is listed and where an organization\'s own courses are', async ({ page }) => {
  await mockSupabase(page, { tables: { ...EMPTY, courses: catalogCourses } })
  await page.goto('/catalog')
  await expect(page.getByRole('list', { name: 'Public courses' }).getByRole('listitem')).toHaveCount(2)
  const main = page.getByRole('main')
  // True whether or not the corporate courses are public.
  await expect(main).not.toContainText("aren't listed here")
  await expect(main).toContainText('Browse the courses that are open to everyone.')
  await expect(main.getByRole('link', { name: 'sign in' })).toHaveAttribute('href', '/sign-in')
  await expect(main.getByRole('link', { name: 'request a workspace' })).toHaveAttribute('href', '/request-workspace')
})

// 0049 (D48): who can find a published course. The rules are in supabase/tests/database/410_published_course_access.test.sql.
const access = (page: Page) => page.getByRole('region', { name: 'Who can take this course' })
test('an Organization Admin opens a published course to everyone, after a confirmation that says what happens', async ({ page }) => {
  let open = false
  const course = () => authoring({ status: 'published', ...(open ? { visibility: 'public', enrollment_policy: 'open' } : {}) })
  const mock = await builder(page, 'access', authoring({ status: 'published' }), ['org_admin'], {
    set_published_course_access: ({ body }) => {
      open = (body as { p_public: boolean }).p_public
      return { json: null }
    },
  }, course)
  await expect(access(page)).toContainText('Only members of the organization can find it')
  await noA11yIssues(page)
  await access(page).getByRole('button', { name: 'Open to everyone' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Anyone can find this course, and anyone signed in can enroll')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(mock.calls.some((c) => c.name === 'set_published_course_access')).toBe(false)

  await access(page).getByRole('button', { name: 'Open to everyone' }).click()
  await dialog.getByRole('button', { name: 'Open to everyone' }).click()
  await expect.poll(() => mock.calls.find((c) => c.name === 'set_published_course_access')?.body).toEqual({ p_course: COURSE.id, p_public: true })
  await expect(access(page).getByRole('status')).toHaveText('Everyone can find this course now.')
  await expect(access(page).getByRole('button', { name: 'Limit to members' })).toBeVisible()
  await expect(access(page)).toContainText('Anyone signed in can enroll.')
})
test('a refusal to limit the course again is shown, and nothing changes', async ({ page }) => {
  const message = 'AQS: people have joined this course on their own and would lose it; it stays public'
  await builder(page, 'access', authoring({ status: 'published', visibility: 'public', enrollment_policy: 'open' }), ['org_admin'], {
    set_published_course_access: () => ({ status: 400, json: { code: '22023', message } }),
  })
  await access(page).getByRole('button', { name: 'Limit to members' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Limit to members' }).click()
  await expect(access(page).getByRole('alert')).toContainText('People have joined this course on their own')
  await expect(access(page)).toContainText('It appears in the public catalog')
})
for (const [who, roles, changes] of [
  ['an instructor', ['instructor'], { status: 'published' }],
  ['anyone for a draft', ['org_admin'], {}],
  ['anyone for an archived course', ['org_admin'], { status: 'archived' }],
] as const)
  test(`opening a course is not offered to ${who}`, async ({ page }) => {
    await builder(page, 'access', authoring(changes), [...roles])
    await expect(access(page)).toBeVisible()
    await expect(access(page).getByRole('button')).toHaveCount(0)
  })

// Findings of 31 December 2026: "What this means" spoke of a draft and an archived course as if they were published.
const READS = 'nyone who visits AQS can read the course page. They sign in before they start.'
const OPEN = { visibility: 'public', enrollment_policy: 'open' }
for (const [what, changes, text] of [
  ['a public draft', OPEN, `Once it is published, a${READS}`],
  ['a public draft that an admin assigns', { ...OPEN, enrollment_policy: 'assigned' }, 'Once it is published, anyone who visits AQS can read the course page, but only people it is assigned to can take it.'],
  ['a members-only draft', {}, 'Once it is published, only members of the organization can see that this course exists.'],
  ['a published course', { ...OPEN, status: 'published' }, `A${READS}`],
  ['a public archived course', { ...OPEN, status: 'archived' }, 'This course is closed to new learners. Enrolled learners keep read-only access.'],
] as const)
  test(`"What this means" is true of ${what}`, async ({ page }) => {
    await builder(page, 'access', authoring(changes))
    await expect(page.getByRole('heading', { name: 'What this means' }).locator('xpath=following-sibling::p')).toHaveText(text)
  })
for (const [what, changes] of [
  ['public course that anyone could join', OPEN],
  ['public course that an admin assigned', { ...OPEN, enrollment_policy: 'assigned' }],
  ['members-only course', {}],
] as const)
  test(`an archived ${what} is closed to new learners, wherever its access is named`, async ({ page }) => {
    await builder(page, 'access', authoring({ ...changes, status: 'archived' }))
    await expect(access(page)).toContainText('Closed to new learners')
    await expect(access(page)).not.toContainText(/Everyone can find it|Members only/)
    await page.goto(`/o/abc/teach/courses/${COURSE.id}?tab=review`)
    await expect(page.getByText('Who can take it', { exact: true }).locator('xpath=following-sibling::dd[1]')).toHaveText('Closed to new learners')
  })

// Audit, 30 December 2026: on a phone "All subjects" was cut off in its box.
for (const width of [320, 360, 375, 390])
  test(`on a phone of ${width} px the filters show their whole words`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await mockSupabase(page, { tables: { ...EMPTY, courses: catalogCourses } })
    await page.goto('/catalog')
    const [subject, level] = [page.getByLabel('Subject'), page.getByLabel('Level')]
    /** How much wider the chosen words are than the room for them in the box. */
    const cutOff = (box: typeof subject) =>
      box.evaluate((el) => {
        const select = el as HTMLSelectElement
        const style = getComputedStyle(select)
        const pen = document.createElement('canvas').getContext('2d')!
        pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
        return pen.measureText(select.selectedOptions[0].text).width - (select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight))
      })
    await expect(subject).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    expect(await cutOff(subject), 'All subjects').toBeLessThanOrEqual(0)
    expect(await cutOff(level), 'Any level').toBeLessThanOrEqual(0)
    if (width === 375) {
      await level.selectOption('Intermediate')
      expect(await cutOff(level), 'Intermediate').toBeLessThanOrEqual(0)
    }
    const box = async (field: typeof subject) => (await field.boundingBox())!
    const [search, left, right, count] = [await box(page.getByLabel('Search courses')), await box(subject), await box(level), await box(page.getByRole('status').filter({ hasText: 'course' }))]
    if (width >= 375) expect(right.y, 'side by side').toBe(left.y)
    else expect(right.y, 'level below subject').toBeGreaterThanOrEqual(left.y + left.height)
    // Search, subject, level and the number of courses follow each other, from edge to edge.
    expect(left.y).toBeGreaterThanOrEqual(search.y + search.height)
    expect(count.y).toBeGreaterThanOrEqual(right.y + right.height)
    expect(right.x + right.width).toBeCloseTo(search.x + search.width, 0)
    expect(count.x).toBeCloseTo(search.x, 0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  })
