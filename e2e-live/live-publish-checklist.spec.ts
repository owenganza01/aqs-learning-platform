import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mockSupabase, sessionTables, signIn, USER, type Handler } from './mock-supabase.js'

/*
 * WP-4 (second part): "Review and publish" lists what a draft still needs, with a way to each place; the
 * outline marks the lessons concerned; the approver sees what they are about to publish. The rules are
 * the database's (0042, 0043); here a small stand-in answers for it.
 */

const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ABC Corporation', slug: 'abc', status: 'active' }
const ID = '00000000-0000-4000-8000-0000000000d1'
const URL = `/o/abc/teach/courses/${ID}`

type Lesson = { id: string; title: string; type: string; body: string }
type Item = { code: string; module_id: string | null; lesson_id: string | null; lesson_title: string | null; detail: string | null; message: string }
interface Db {
  modules: Array<{ id: string; title: string; lessons: Lesson[] }>
  course: Record<string, unknown>
  roles: string[]
  staff: boolean
  platformAdmin: boolean
  /** Added to the stand-in rules below. */
  extra: Item[]
  checklist: 'works' | 'missing' | 'fails'
  next: number
}

const db = (changes: Partial<Db> = {}): Db => ({
  modules: [{ id: 'm1', title: 'Week one', lessons: [{ id: 'l1', title: 'Fire exits', type: 'reading', body: 'Walk.' }] }],
  course: {}, roles: ['instructor'], staff: true, platformAdmin: false, extra: [], checklist: 'works', next: 1, ...changes,
})
const item = (code: string, changes: Partial<Item> = {}): Item => ({ code, module_id: 'm1', lesson_id: 'l1', lesson_title: 'Fire exits', detail: null, message: 'every rule has words', ...changes })

/** The structural rules and the empty reading (0043), worked out from the state as the database does; the rest are given by the test. */
function rules(s: Db): Item[] {
  const lessons = s.modules.flatMap((m) => m.lessons)
  if (lessons.length === 0) return [item('no_lessons', { module_id: null, lesson_id: null, lesson_title: null, message: 'a course needs at least one lesson' })]
  return [
    ...s.modules.filter((m) => m.lessons.length === 0).map((m) => item('module_empty', { module_id: m.id, lesson_id: null, lesson_title: null, detail: m.title })),
    ...s.modules.flatMap((m) => m.lessons.filter((l) => l.type === 'reading' && l.body.trim() === '').map((l) => item('reading_empty', { module_id: m.id, lesson_id: l.id, lesson_title: l.title }))),
    ...s.extra,
  ]
}

async function setup(page: Page, s: Db, path = `${URL}?tab=review`) {
  await signIn(page)
  const rpc: Record<string, Handler> = {
    course_people: () => ({ json: [] }),
    organization_members: () => ({ json: [] }),
    course_publication_checklist: () =>
      s.checklist === 'missing'
        ? { status: 404, json: { code: 'PGRST202', message: 'Could not find the function' } }
        : s.checklist === 'fails'
          ? { status: 500, json: { message: 'down' } }
          : { json: rules(s) },
    add_course_module: ({ body }) => {
      const id = `m${(s.next += 1)}`
      s.modules.push({ id, title: (body as { p_title: string }).p_title, lessons: [] })
      return { json: id }
    },
    add_lesson: ({ body }) => {
      const { p_module, p_title, p_type } = body as { p_module: string; p_title: string; p_type: string }
      const id = `n${(s.next += 1)}`
      s.modules.find((m) => m.id === p_module)!.lessons.push({ id, title: p_title, type: p_type, body: '' })
      return { json: id }
    },
    set_lesson_body: ({ body }) => {
      const { p_lesson, p_body } = body as { p_lesson: string; p_body: string }
      s.modules.flatMap((m) => m.lessons).find((l) => l.id === p_lesson)!.body = p_body
      return { json: null }
    },
    request_course_publication: () => {
      const unmet = rules(s)
      if (unmet.length > 0) return { status: 400, json: { code: '22023', message: `AQS: ${unmet[0].message}` } }
      s.course = { ...s.course, publication_requested_at: '2026-12-24T10:00:00Z', publication_requested_by: USER.id }
      return { json: null }
    },
  }
  const mock = await mockSupabase(page, {
    tables: {
      ...sessionTables(),
      platform_admins: () => ({ json: s.platformAdmin ? [{ user_id: USER.id }] : [] }),
      organization_memberships: () => ({ json: [{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: s.roles.map((role) => ({ role })), organizations: ORG }] }),
      courses: () => ({ json: [{
        id: ID, org_id: ORG.id, owner_type: 'organization', title: 'Safety basics', slug: 'safety-basics', summary: 'Stay safe.', thumbnail_path: null,
        status: 'draft', visibility: 'organization', enrollment_policy: 'assigned', publication_requested_at: null, publication_requested_by: null,
        created_by: USER.id, updated_at: '2026-10-27T00:00:00Z', published_at: null, course_staff: s.staff ? [{ user_id: USER.id }] : [],
        course_modules: s.modules.map((m, position) => ({ id: m.id, title: m.title, position, lessons: m.lessons.map((l, i) => ({
          id: l.id, title: l.title, type: l.type, position: i, is_preview: false, preview_requested_at: null,
          lesson_contents: [{ body: l.body, video_path: null, youtube_id: null }], lesson_resources: [], quizzes: [] })) })),
        ...s.course,
      }] }),
      lesson_caption_tracks: () => ({ json: [] }),
      lesson_resources: () => ({ json: [] }),
      enrollments: () => ({ json: [] }),
    },
    rpc,
  })
  await page.goto(path)
  return mock
}

/** The panel with the list; its heading says how much is left. */
const ready = (page: Page) => page.getByRole('region', { name: /left to do$|^Ready to propose$|^Propose the course$/ })
const propose = (page: Page) => page.getByRole('button', { name: 'Propose for approval' })
const review = (page: Page) => page.getByRole('tab', { name: /^Review and publish/ })
const left = (page: Page) => page.getByRole('list', { name: 'Left to do' }).getByRole('listitem')

test('a complete draft says nothing is missing, and the tab has no number', async ({ page }) => {
  await setup(page, db())
  await expect(ready(page)).toContainText('Ready to propose')
  await expect(ready(page)).toContainText('Nothing is missing.')
  await expect(page.getByRole('tab', { name: 'Review and publish', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Worth doing' })).toHaveCount(0)
})

test('every unmet rule is listed in plain words, counted on the tab, and proposing stays possible', async ({ page }) => {
  await setup(page, db({ extra: [
    item('captions_unconfirmed', { message: 'captions (D39)' }),
    item('a_rule_from_the_future', { message: 'every lesson needs a sign (D39)' }),
  ] }))
  await expect(left(page)).toHaveCount(2)
  await expect(ready(page)).toContainText('2 things left to do')
  await expect(left(page).nth(0)).toHaveText(/^Fire exits.*An Organization Admin must confirm the captions\.Open lesson/)
  await expect(left(page).nth(1)).toContainText('Every lesson needs a sign.')
  await expect(page.getByRole('tab', { name: 'Review and publish 2 left' })).toBeVisible()
  await propose(page).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(left(page)).toHaveCount(2)
})

test('each item leads to its place, with the focus there, and the list clears once it is fixed', async ({ page }) => {
  const s = db({
    modules: [
      { id: 'm1', title: 'Week one', lessons: [
        { id: 'l1', title: 'Fire exits', type: 'reading', body: 'Walk.' }, { id: 'l2', title: 'Watch', type: 'video', body: '' }, { id: 'l3', title: 'Final check', type: 'quiz', body: '' }] },
      { id: 'm2', title: 'Week two', lessons: [] },
    ],
    extra: [
      item('file_missing', { detail: 'map.pdf' }),
      item('video_missing', { lesson_id: 'l2', lesson_title: 'Watch' }),
      item('quiz_empty', { lesson_id: 'l3', lesson_title: 'Final check' }),
      item('cover_file_missing', { module_id: null, lesson_id: null, lesson_title: null }),
      item('file_missing', { module_id: null, lesson_id: null, lesson_title: null, detail: 'handbook.pdf' }),
      item('preview_not_public'),
    ],
  })
  await setup(page, s)
  const back = () => review(page).click()
  await expect(left(page)).toHaveCount(7)

  await page.getByRole('button', { name: 'Open lesson Fire exits' }).click()
  await expect(page.locator('#materials-l1')).toBeFocused()
  await expect(page).toHaveURL(/tab=content&lesson=l1|lesson=l1&tab=content/)
  await back()
  await page.getByRole('button', { name: 'Open lesson Watch' }).click()
  await expect(page.locator('#video-l2')).toBeFocused()
  await back()
  await page.getByRole('button', { name: 'Open course page for the cover image' }).click()
  await expect(page.locator('#cover-image-heading')).toBeFocused()
  await back()
  await page.getByRole('button', { name: 'Open course page for the course documents' }).click()
  await expect(page.locator(`#course-documents-${ID}`)).toBeFocused()
  await back()
  await page.getByRole('button', { name: 'Open access to change who can find the course' }).click()
  await expect(page.locator('#course-access')).toBeFocused()
  await back()
  await page.getByRole('button', { name: 'Open quiz Final check' }).click()
  await expect(page.locator('#quiz-l3')).toBeFocused()
  await back()

  // Fixing the empty module here clears its item, without reloading the page.
  await page.getByRole('button', { name: 'Add a lesson to Week two' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a lesson to “Week two”' })
  await expect(dialog.getByRole('radio', { name: 'Reading' })).toBeFocused()
  s.extra = []
  await page.keyboard.press('Tab')
  await page.keyboard.type('Assembly point')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Lesson text')).toBeFocused()
  await back()
  await expect(left(page)).toHaveText([/^Assembly point.*This reading has no content\./])
})

test('an empty reading is listed and marked, leads to its text, and clears once it has some', async ({ page }) => {
  const s = db({ modules: [{ id: 'm1', title: 'Week one', lessons: [{ id: 'l1', title: 'Fire exits', type: 'reading', body: '' }] }] })
  await setup(page, s)
  await expect(left(page)).toHaveText([/^Fire exits.*This reading has no content\. Add text, or a file that learners can download\./])
  await propose(page).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByRole('button', { name: 'Open lesson Fire exits' }).click()
  await expect(page.getByLabel('Lesson text')).toBeFocused()
  const lesson = page.getByRole('region', { name: 'Course modules' }).getByRole('button', { name: /^Fire exits/ })
  await expect(lesson).toContainText('Needs text')
  await page.keyboard.type('Walk, do not run.')
  await page.getByRole('button', { name: 'Save lesson' }).click()
  await expect(lesson).not.toContainText('Needs text')
  await review(page).click()
  await expect(ready(page)).toContainText('Nothing is missing.')
  await propose(page).click()
  await expect(page.getByText('Proposed. Another approver decides.')).toBeVisible()
})

test('the outline names the lessons that still need something', async ({ page }) => {
  await setup(page, db({
    modules: [{ id: 'm1', title: 'Week one', lessons: [
      { id: 'l1', title: 'Fire exits', type: 'reading', body: 'Walk.' }, { id: 'l2', title: 'Watch', type: 'video', body: '' }, { id: 'l3', title: 'Final check', type: 'quiz', body: '' }] }],
    extra: [item('captions_unconfirmed', { lesson_id: 'l2', lesson_title: 'Watch' }), item('quiz_empty', { lesson_id: 'l3', lesson_title: 'Final check' })],
  }), URL)
  const outline = page.getByRole('region', { name: 'Course modules' })
  await expect(outline.getByRole('button', { name: /^Final check.*Needs questions$/ })).toBeVisible()
  await expect(outline.getByRole('button', { name: /^Watch.*Captions not confirmed$/ })).toBeVisible()
  await expect(outline.getByRole('button', { name: /^Fire exits/ })).not.toContainText(/Needs|not/)
})

test('before the database has the checklist, the page works as it did', async ({ page }) => {
  await setup(page, db({ checklist: 'missing' }))
  await expect(propose(page)).toBeEnabled()
  await expect(ready(page)).toContainText('The course is checked when you propose it.')
  await expect(ready(page)).not.toContainText('Nothing is missing')
})

test('a checklist that cannot load never says the course is ready, and can be tried again', async ({ page }) => {
  const s = db({ checklist: 'fails' })
  await setup(page, s)
  await expect(ready(page)).toContainText('We couldn’t check what is left to do.')
  await expect(ready(page)).not.toContainText('Nothing is missing')
  await expect(propose(page)).toBeEnabled()
  s.checklist = 'works'
  await ready(page).getByRole('button', { name: 'Check again' }).click()
  await expect(ready(page)).toContainText('Nothing is missing.')
})

test('a missing summary is a reminder, not a condition', async ({ page }) => {
  await setup(page, db({ course: { summary: '' } }))
  await expect(ready(page)).toContainText('Nothing is missing.')
  await page.getByRole('region', { name: 'Worth doing' }).getByRole('button', { name: 'Open course page to add a summary' }).click()
  await expect(page.locator('#course-summary')).toBeFocused()
})

test('a platform course nobody could join is not called ready', async ({ page }) => {
  await setup(page, db({ platformAdmin: true, course: { owner_type: 'platform', org_id: null, visibility: 'public' } }), `/admin/courses/${ID}?tab=review`)
  await expect(ready(page)).toContainText('1 thing left to do')
  await expect(left(page)).toContainText(['nobody could take this one. Let everyone join.'])
  await expect(ready(page)).not.toContainText('Nothing is missing')
  await expect(propose(page)).toBeDisabled()
})

const PROPOSED = { publication_requested_at: '2026-12-24T10:00:00Z', publication_requested_by: 'someone-else' }
const MIXED: Db['modules'] = [{ id: 'm1', title: 'Week one', lessons: [
  { id: 'l1', title: 'Fire exits', type: 'reading', body: 'Walk.' }, { id: 'l2', title: 'More', type: 'reading', body: 'x' }, { id: 'l3', title: 'Final check', type: 'quiz', body: '' }] }]

test('the organization’s approver sees what they are approving and can preview it', async ({ page }) => {
  const mock = await setup(page, db({ modules: MIXED, course: PROPOSED, roles: ['org_admin'], staff: false }))
  const summary = page.getByRole('region', { name: 'Check the course before you decide' })
  await expect(summary).toContainText('1 module, 3 lessons (2 readings, 1 quiz)')
  await expect(summary).toContainText('Members only, assigned by an admin')
  await expect(summary.getByRole('link', { name: 'Open as a learner' })).toHaveAttribute('href', `${URL}/preview`)
  await expect(page.getByRole('button', { name: 'Approve and publish' })).toBeEnabled()
  // The checklist is for the people who edit the course; the database would refuse the approver.
  await expect(ready(page)).toHaveCount(0)
  expect(mock.calls.filter((c) => c.name === 'course_publication_checklist')).toEqual([])
})

test('the organization’s approver sees who proposed the course, and when', async ({ page }) => {
  await setup(page, db({ modules: MIXED, course: PROPOSED, roles: ['org_admin'], staff: false }))
  await page.route('**/rpc/organization_members*', (route) => route.fulfill({ json: [{ user_id: 'someone-else', full_name: 'Test Proposer', email: 'proposer@example.test', roles: ['instructor'] }] }))
  await page.route('**/rpc/course_people*', (route) => route.fulfill({ json: [{ course_id: ID, created_by: 'someone-else', publication_requested_by: 'someone-else', published_by: null, archived_by: null }] }))
  await page.reload()
  await expect(page.getByRole('region', { name: 'Check the course before you decide' })).toContainText('By Test Proposer, 24 Dec 2026')
})

test('a Platform Admin gets the summary of an organization course, without a preview the database would refuse', async ({ page }) => {
  const mock = await setup(page, db({ modules: MIXED, course: PROPOSED, roles: ['learner'], staff: false, platformAdmin: true }), `/admin/courses/${ID}?tab=review`)
  const summary = page.getByRole('region', { name: 'Check the course before you decide' })
  await expect(summary).toContainText('1 module, 3 lessons (2 readings, 1 quiz)')
  await expect(summary).toContainText('Only the organization’s own admins and course staff can open the lessons.')
  await expect(summary.getByRole('link')).toHaveCount(0)
  // AQS is not shown the names of an organization's people, so it does not ask for them either.
  await expect(summary).toContainText('24 Dec 2026')
  expect(mock.calls.filter((c) => c.name === 'organization_members')).toEqual([])
})

/** Tab to an element as a keyboard user would. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible()
  for (let i = 0; i < 90; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  throw new Error('not reachable with Tab')
}

for (const width of [1440, 390]) {
  test(`keyboard only at ${width} px: from an empty draft to a proposed course`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await setup(page, db({ modules: [] }))
    await expect(left(page)).toHaveText([/The course has no lessons yet\./])
    await tabTo(page, page.getByRole('button', { name: 'Add a lesson' }))
    await page.keyboard.press('Enter')
    await expect(page.getByLabel('Module title')).toBeFocused()
    await page.keyboard.type('Week one')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog').getByRole('radio', { name: 'Reading' })).toBeFocused()
    await page.keyboard.press('Tab')
    await page.keyboard.type('Fire exits')
    await page.keyboard.press('Enter')
    await expect(page.getByLabel('Lesson text')).toBeFocused()
    await page.keyboard.type('Walk, do not run.')
    await tabTo(page, page.getByRole('button', { name: 'Save lesson' }))
    await page.keyboard.press('Enter')
    await expect(page.getByText(/saved/i).first()).toBeVisible()
    await page.getByRole('tab', { name: 'Content' }).focus()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await expect(ready(page)).toContainText('Nothing is missing.')
    await tabTo(page, propose(page))
    await page.keyboard.press('Enter')
    await expect(page.getByText('Proposed. Another approver decides.')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Waiting for a decision' })).toBeVisible()
  })

  test(`the checklist and the approver summary have no axe violations at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const check = async (name: string) => {
      await page.screenshot({ path: `test-results/wp4-screens/${name}-${width}.png`, fullPage: true })
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
      expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
    }
    const s = db({ modules: [...MIXED, { id: 'm2', title: 'Week two', lessons: [] }], course: { summary: '' }, extra: [
      item('question_correct', { lesson_id: 'l3', lesson_title: 'Final check', detail: 'Which of these is the nearest exit from the main hall?' }), item('captions_unconfirmed')] })
    await setup(page, s)
    await expect(left(page)).toHaveCount(3)
    await check('checklist')
    await page.getByRole('tab', { name: 'Content' }).click()
    await expect(page.getByText('Needs content').or(page.getByText('Needs answers')).first()).toBeAttached()
    await check('outline')
    Object.assign(s, { course: PROPOSED, extra: [], roles: ['org_admin'], staff: false })
    await page.goto(`${URL}?tab=review`)
    await expect(page.getByRole('region', { name: 'Check the course before you decide' })).toBeVisible()
    await check('approver')
  })
}

// Found on staging, 26 December 2026: at 1024 px the longest status pushed the module buttons 4 px out of the card.
test('a long lesson status keeps the outline inside its card', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 })
  await setup(page, db({ modules: MIXED, extra: [item('captions_self', { lesson_id: 'l3', lesson_title: 'Final check' })] }))
  await page.getByRole('tab', { name: 'Content' }).click()
  await expect(page.getByText('Captions need another admin')).toBeVisible()
  const spill = await page.getByRole('region', { name: 'Course modules' }).evaluate((card) => {
    const edge = card.getBoundingClientRect().right
    return Math.max(...[...card.querySelectorAll('*')].map((e) => e.getBoundingClientRect().right - edge))
  })
  expect(spill).toBeLessThanOrEqual(0)
})

// Rehearsal, 27 December 2026: with nothing missing, nothing led to the last step.
test('when nothing is left to do, the lesson points to Review and publish', async ({ page }) => {
  await setup(page, db({ modules: [{ id: 'm1', title: 'Week one', lessons: [{ id: 'l1', title: 'Fire exits', type: 'reading', body: '' }] }] }), URL)
  const beside = page.getByRole('region', { name: 'About this lesson' })
  await expect(beside.getByText('This reading has no content.')).toBeVisible()
  await expect(beside.getByRole('button', { name: 'Review and publish' })).toHaveCount(0)
  await page.getByLabel('Lesson text').fill('Walk to the exit.')
  await page.getByRole('button', { name: 'Save lesson' }).click()
  await beside.getByRole('button', { name: 'Review and publish' }).click()
  await expect(ready(page)).toContainText('Ready to propose')
  await expect(page.getByRole('tab', { name: /Review and publish/ })).toHaveAttribute('aria-selected', 'true')
})

test('a question that was only just added is called unwritten, not by its placeholder', async ({ page }) => {
  await setup(page, db({ extra: [item('question_options', { detail: 'New question' })] }), URL)
  const beside = page.getByRole('region', { name: 'About this lesson' })
  await expect(beside.getByText("A question isn’t written yet.")).toBeVisible()
  await expect(beside.getByText('New question')).toHaveCount(0)
})
