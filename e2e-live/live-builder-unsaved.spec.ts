import { expect, test, type Page } from '@playwright/test'
import { mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

/*
 * WP-1: the course workspace never loses work. Leaving unsaved text always asks first, "Keep editing"
 * keeps it exactly, a failed refresh keeps the editor, and the selected lesson is in the address.
 */

const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ABC Corporation', slug: 'abc', status: 'active' }
const ID = '00000000-0000-4000-8000-0000000000d1'
const URL = `/o/abc/teach/courses/${ID}`
const LONG = 'Unsaved text.\n\nSecond paragraph,  with two spaces.'

function state() {
  return { body: 'First text.', summary: 'Old summary', prompt: 'Which way?', modules: 'Week one', status: 'draft', fail: false, order: ['l1', 'l2', 'l3'], title1: 'Fire exits', options: 2 }
}
type State = ReturnType<typeof state>

async function setup(page: Page, s: State, path = URL, roles = ['instructor']) {
  const lesson = (id: string, title: string, type: string, body: string, position: number) => ({
    id, title, type, position, is_preview: false, preview_requested_at: null,
    lesson_contents: [{ body, video_path: null, youtube_id: null }], lesson_resources: [], quizzes: type === 'quiz' ? [{ id: 'q1' }] : [],
  })
  const quiz = () => ({
    id: 'q1', lesson_id: 'l3', course_id: ID, pass_mark: 70, max_attempts: 3, retake_after_pass: false, reveal_policy: 'after_final_attempt',
    quiz_questions: [
      { id: 'qq1', prompt: s.prompt, type: 'single', position: 0, quiz_options: [
        { id: 'o1', label: 'Left', position: 0 }, { id: 'o2', label: 'Right', position: 1 },
        ...Array.from({ length: s.options - 2 }, (_, i) => ({ id: `new${i}`, label: 'Straight on', position: 2 + i })) ] },
      { id: 'qq2', prompt: 'Second question?', type: 'single', position: 1, quiz_options: [
        { id: 'o3', label: 'Yes', position: 0 }, { id: 'o4', label: 'No', position: 1 } ] },
    ],
  })
  await signIn(page)
  const mock = await mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: roles.map((role) => ({ role })), organizations: ORG }]),
      courses: () => s.fail ? { status: 400, json: { message: 'down' } } : { json: [{
        id: ID, org_id: ORG.id, owner_type: 'organization', title: 'Safety basics', slug: 'safety-basics', summary: s.summary, thumbnail_path: null,
        status: s.status, visibility: 'organization', enrollment_policy: 'assigned', publication_requested_at: null, publication_requested_by: null,
        created_by: USER.id, updated_at: '2026-10-27T00:00:00Z', published_at: null, course_staff: [{ user_id: USER.id }],
        course_modules: [{ id: 'm1', title: s.modules, position: 0, lessons: [
          lesson('l1', s.title1, 'reading', s.body, 0), lesson('l2', 'Assembly points', 'reading', 'Second text.', 1), lesson('l3', 'Final check', 'quiz', '', 2) ]
          .filter((l) => s.order.includes(l.id)).map((l) => ({ ...l, position: s.order.indexOf(l.id) })).sort((a, b) => a.position - b.position) }],
      }] },
      quizzes: () => s.fail ? { status: 400, json: { message: 'down' } } : { json: quiz() },
      quiz_option_keys: () => ({ json: [{ option_id: 'o1', is_correct: true }, { option_id: 'o2', is_correct: false }, { option_id: 'o3', is_correct: true }, { option_id: 'o4', is_correct: false }] }),
      enrollments: () => ({ json: [] }),
      lesson_resources: () => ({ json: [] }),
    },
    rpc: {
      course_people: () => ({ json: [] }),
      course_corrections: () => ({ json: [{ id: 'c1', target: 'lesson_title', target_id: 'l1', old_text: 'Fire exit', new_text: 'Fire exits', reason: 'typo', note: '', status: 'pending',
        reverts_id: null, reverted_by_id: null, proposed_by_name: 'Another Person', proposed_by_me: false, proposed_at: '2026-10-27T00:00:00Z', decided_by_name: null, decline_reason: null }] }),
      decide_course_correction: () => ({ json: null }),
      propose_course_correction: () => ({ json: 'c2' }),
      add_course_module: () => ({ json: 'm2' }),
      set_lesson_body: ({ body }) => { s.body = (body as { p_body: string }).p_body; return { json: null } },
      update_course_details: ({ body }) => { s.summary = (body as { p_summary: string }).p_summary; return { json: null } },
      update_quiz_question: ({ body }) => { s.prompt = (body as { p_prompt: string }).p_prompt; return { json: null } },
      set_quiz_settings: () => ({ json: 'q1' }),
      reorder_lessons: ({ body }) => { s.order = (body as { p_lessons: string[] }).p_lessons; return { json: null } },
      delete_lesson: ({ body }) => { s.order = s.order.filter((id) => id !== (body as { p_lesson: string }).p_lesson); return { json: null } },
      rename_lesson: ({ body }) => { s.title1 = (body as { p_title: string }).p_title; return { json: null } },
      add_quiz_option: () => { s.options++; return { json: 'new' } },
      rename_course_module: ({ body }) => { s.modules = (body as { p_title: string }).p_title; return { json: null } },
    },
  })
  await page.goto(path)
  return mock
}

const text = (page: Page) => page.getByLabel('Lesson text')
const leave = (page: Page) => page.getByRole('dialog', { name: 'Leave without saving?' })
const keep = (page: Page) => leave(page).getByRole('button', { name: 'Keep editing' }).click()
/** One action of a module or lesson in the outline. */
async function outlineAction(page: Page, item: string, action: string) {
  await page.getByRole('button', { name: `Actions for ${item}`, exact: true }).click()
  await page.getByRole('menuitem', { name: action }).click()
}
async function addModule(page: Page, title: string) {
  await page.getByRole('button', { name: 'Add module' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a module' })
  await dialog.getByLabel('Module title').fill(title)
  await dialog.getByRole('button', { name: 'Add module' }).click()
}
/** The card of one question; its fields are there once it is open. */
const card = (page: Page, number: number) => page.getByRole('region', { name: 'Questions' }).locator('ol > li').nth(number - 1)
async function openQuestion(page: Page, number: number) {
  await card(page, number).getByRole('heading').getByRole('button').click()
  return card(page, number).getByLabel('Question', { exact: true })
}
const discard = (page: Page) => leave(page).getByRole('button', { name: 'Leave without saving' }).click()

async function openWithEdit(page: Page, s = state()) {
  const mock = await setup(page, s)
  await expect(text(page)).toHaveValue('First text.')
  await text(page).fill(LONG)
  return mock
}

test('choosing another lesson asks first; keeping keeps the text exactly, leaving discards it', async ({ page }) => {
  await openWithEdit(page)
  await page.getByRole('button', { name: /^Assembly points/ }).click()
  await keep(page)
  await expect(leave(page)).toHaveCount(0)
  await expect(text(page)).toHaveValue(LONG)
  await page.getByRole('button', { name: /^Assembly points/ }).click()
  await discard(page)
  await expect(text(page)).toHaveValue('Second text.')
  await page.getByRole('button', { name: /^Fire exits/ }).click()
  await expect(text(page)).toHaveValue('First text.')
})

test('changing tab asks first', async ({ page }) => {
  await openWithEdit(page)
  await page.getByRole('tab', { name: 'Course page' }).click()
  await keep(page)
  await expect(page.getByRole('tab', { name: 'Content' })).toHaveAttribute('aria-selected', 'true')
  await expect(text(page)).toHaveValue(LONG)
  await page.getByRole('tab', { name: 'Course page' }).click()
  await discard(page)
  await expect(page.getByLabel('Summary')).toBeVisible()
})

test('a link, the Back button and Escape: leaving asks first', async ({ page }) => {
  await setup(page, state(), '/o/abc/teach/courses')
  await page.getByRole('link', { name: /Safety basics/ }).first().click()
  await text(page).fill(LONG)
  await page.getByRole('link', { name: 'Preview as learner' }).click()
  await expect(leave(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(text(page)).toHaveValue(LONG)
  await page.goBack()
  await keep(page)
  await expect(page).toHaveURL(new RegExp(ID))
  await expect(text(page)).toHaveValue(LONG)
  await page.goBack()
  await discard(page)
  await expect(page).toHaveURL(/\/teach\/courses$/)
})

test('refreshing or closing the page uses the browser warning', async ({ page }) => {
  await openWithEdit(page)
  const asked: string[] = []
  page.on('dialog', (d) => { asked.push(d.type()); void d.accept() })
  await page.reload()
  await expect(text(page)).toHaveValue('First text.')
  expect(asked).toEqual(['beforeunload'])
})

test('signing out asks first and keeps the session when the person stays', async ({ page }) => {
  await openWithEdit(page)
  await page.getByRole('button', { name: /^Account menu/ }).click()
  await page.getByRole('button', { name: /sign out/i }).or(page.getByRole('menuitem', { name: /sign out/i })).click()
  await keep(page)
  await expect(text(page)).toHaveValue(LONG)
})

test('nothing asks when there is nothing to lose', async ({ page }) => {
  await setup(page, state())
  let native = 0
  page.on('dialog', (d) => { native++; void d.accept() })
  await text(page).fill('Changed')
  await text(page).fill('First text.')
  await page.getByRole('button', { name: /^Assembly points/ }).click()
  await expect(text(page)).toHaveValue('Second text.')
  await page.getByRole('tab', { name: 'Course page' }).click()
  await page.getByRole('tab', { name: 'Content' }).click()
  await page.reload()
  await expect(text(page)).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(native).toBe(0)
})

test('the save message stays until the next edit, and saved text no longer asks', async ({ page }) => {
  await openWithEdit(page)
  await page.getByRole('button', { name: 'Save lesson' }).click()
  const status = page.getByRole('status').filter({ hasText: 'Lesson saved.' })
  await expect(status).toBeVisible()
  await page.waitForTimeout(1500)
  await expect(status).toBeVisible()
  await text(page).press('End')
  await text(page).pressSequentially('!')
  await expect(status).toHaveCount(0)
  await page.getByRole('button', { name: 'Save lesson' }).click()
  await expect(status).toBeVisible()
  await page.getByRole('button', { name: /^Assembly points/ }).click()
  await expect(text(page)).toHaveValue('Second text.')
})

test('a failed refresh after an action keeps the editor and the unsaved text', async ({ page }) => {
  const s = state()
  const mock = await openWithEdit(page, s)
  s.fail = true
  await addModule(page, 'Week two')
  await expect(page.getByText(/couldn.t refresh/i)).toBeVisible({ timeout: 20_000 })
  expect(mock.calls.some((c) => c.name === 'add_course_module')).toBe(true)
  await expect(text(page)).toHaveValue(LONG)
  s.fail = false
  s.modules = 'Week one, renamed elsewhere'
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('button', { name: 'Actions for the module Week one, renamed elsewhere' })).toBeVisible()
  await expect(page.getByText(/couldn.t refresh/i)).toHaveCount(0)
  await expect(text(page)).toHaveValue(LONG)
})

test('the selected lesson is in the address and survives a refresh and Back', async ({ page }) => {
  await setup(page, state())
  await page.getByRole('button', { name: /^Assembly points/ }).click()
  await expect(page).toHaveURL(/lesson=l2/)
  await page.reload()
  await expect(text(page)).toHaveValue('Second text.')
  await page.getByRole('link', { name: 'Preview as learner' }).click()
  await expect(page).toHaveURL(/\/preview/)
  await page.goBack()
  await expect(text(page)).toHaveValue('Second text.')
})

test('the course page asks before leaving and keeps its save message', async ({ page }) => {
  await setup(page, state(), `${URL}?tab=details`)
  await page.getByLabel('Summary').fill('New summary')
  await page.getByRole('tab', { name: /^Review and publish/ }).click()
  await keep(page)
  await expect(page.getByLabel('Summary')).toHaveValue('New summary')
  await page.getByRole('button', { name: 'Save course page' }).click()
  await page.waitForTimeout(1500)
  await expect(page.getByText('Course page saved.')).toBeVisible()
  await page.getByRole('tab', { name: /^Review and publish/ }).click()
  await expect(page.getByRole('tab', { name: /^Review and publish/ })).toHaveAttribute('aria-selected', 'true')
})

test('quiz questions: a save keeps what can not be saved yet, and leaving asks first', async ({ page }) => {
  // The address of the old quiz page still arrives, at the quiz inside its course.
  const mock = await setup(page, state(), `${URL}/quizzes/l3`)
  await expect(page).toHaveURL(/courses\/[^/]+\?tab=content&lesson=l3$/)
  await (await openQuestion(page, 1)).fill('Which exit?')
  const second = await openQuestion(page, 2)
  await second.fill('Unsaved second question')
  await card(page, 2).getByLabel('Answer B', { exact: true }).fill('')
  await page.getByRole('button', { name: 'Save 2 changes' }).click()
  await expect(page.getByText('Question 1 saved.')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('Question 2: Write every answer, or remove the empty ones.')
  await expect(second).toHaveValue('Unsaved second question')
  await expect(card(page, 1).getByRole('heading')).toContainText('Which exit?')
  expect(mock.calls.filter((c) => c.name === 'update_quiz_question')).toHaveLength(1)
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Courses' }).click()
  await keep(page)
  await expect(second).toHaveValue('Unsaved second question')
  await page.getByRole('button', { name: /^Fire exits/ }).click()
  await discard(page)
  await expect(text(page)).toHaveValue('First text.')
})

test('Discard gives up what was typed in every question', async ({ page }) => {
  await setup(page, state(), `${URL}?lesson=l3`)
  await (await openQuestion(page, 1)).fill('Which exit?')
  await (await openQuestion(page, 2)).fill('Second, changed')
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(card(page, 1).getByRole('heading')).toContainText('Which way?')
  await expect(card(page, 2).getByLabel('Question', { exact: true })).toHaveValue('Second question?')
  await expect(page.getByRole('button', { name: /^Save/ })).toHaveCount(0)
})

test('a failed refresh after saving a question keeps the page and locks the question until it is read again', async ({ page }) => {
  const s = state()
  await setup(page, s, `${URL}?lesson=l3`)
  const first = await openQuestion(page, 1)
  await first.fill('Which exit?')
  s.fail = true
  await page.getByRole('button', { name: 'Save question 1' }).click()
  await expect(page.getByText(/couldn.t refresh/i).first()).toBeVisible({ timeout: 20_000 })
  await expect(first).toHaveValue('Which exit?')
  // Saved against data the page has not re-read: another change waits, so answers are never added twice.
  await expect(first).toBeDisabled()
  s.fail = false
  await page.getByRole('region', { name: 'Questions' }).getByRole('button', { name: 'Try again' }).click()
  await expect(first).toBeEnabled()
})

test('half-changed quiz rules ask before the page is left', async ({ page }) => {
  await setup(page, state(), '/o/abc/teach/courses')
  await page.getByRole('link', { name: /Safety basics/ }).first().click()
  await page.getByRole('button', { name: /^Final check/ }).click()
  await page.getByRole('button', { name: 'Change rules' }).click()
  const rules = page.getByRole('dialog', { name: 'Quiz rules' })
  await expect(rules.getByLabel('Pass mark (%)')).toBeFocused()
  await rules.getByLabel('Pass mark (%)').fill('0')
  await expect(rules.getByRole('button', { name: 'Save rules' })).toBeDisabled()
  await rules.getByLabel('Pass mark (%)').fill('80')
  await page.goBack()
  await keep(page)
  await expect(rules.getByLabel('Pass mark (%)')).toHaveValue('80')
})

test('renaming a module uses the app’s own dialog', async ({ page }) => {
  const mock = await setup(page, state())
  let native = 0
  page.on('dialog', (d) => { native++; void d.dismiss() })
  await outlineAction(page, 'the module Week one', 'Rename')
  const dialog = page.getByRole('dialog', { name: 'Rename module' })
  await expect(dialog.getByLabel('Module title')).toHaveValue('Week one')
  await expect(dialog.getByLabel('Module title')).toBeFocused()
  await dialog.getByLabel('Module title').fill('   ')
  await expect(dialog.getByRole('button', { name: 'Rename' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(mock.calls.some((c) => c.name === 'rename_course_module')).toBe(false)
  await outlineAction(page, 'the module Week one', 'Rename')
  await dialog.getByLabel('Module title').fill('Welcome')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Actions for the module Welcome' })).toBeFocused()
  expect(native).toBe(0)
})

test('corrections: unsent text is protected, a proposal is not, and declining uses the app’s own dialog', async ({ page }) => {
  const s = state()
  s.status = 'published'
  const mock = await setup(page, s, `${URL}?tab=publish`, ['instructor', 'org_admin'])
  await page.getByRole('button', { name: 'Suggest a correction' }).click()
  let native = 0
  page.on('dialog', (d) => { native++; void d.dismiss() })
  const corrected = page.getByLabel('Corrected text')
  await corrected.fill('Safety basics, corrected')
  await page.getByLabel('What to correct').selectOption({ label: 'Course summary' })
  await page.getByRole('dialog', { name: 'Discard this correction?' }).getByRole('button', { name: 'Keep editing' }).click()
  await expect(corrected).toHaveValue('Safety basics, corrected')
  await expect(page.getByLabel('What to correct')).toHaveValue('0')
  await page.getByRole('tab', { name: 'Course page' }).click()
  await keep(page)
  await expect(corrected).toHaveValue('Safety basics, corrected')

  await page.getByRole('button', { name: 'Decline' }).click()
  const dialog = page.getByRole('dialog', { name: 'Decline this correction?' })
  await dialog.getByLabel('Reason for declining').fill('Changes the meaning')
  await dialog.getByRole('button', { name: 'Decline correction' }).click()
  await expect.poll(() => mock.calls.find((c) => c.name === 'decide_course_correction')?.body).toEqual({ p_correction: 'c1', p_approve: false, p_reason: 'Changes the meaning' })

  await page.getByLabel(/does not change the meaning/).check()
  await page.getByRole('button', { name: 'Propose correction' }).click()
  await expect(page.getByText('Correction proposed. Another person must approve it.')).toBeVisible()
  await page.getByRole('tab', { name: 'Course page' }).click()
  await expect(page.getByRole('tab', { name: 'Course page' })).toHaveAttribute('aria-selected', 'true')
  expect(native).toBe(0)
})

test('a published lesson says where its corrections are, and they are there', async ({ page }) => {
  const s = state()
  s.status = 'published'
  await setup(page, s, URL, ['instructor', 'org_admin'])
  await expect(page.getByText('Fix typos, formatting or broken links with a correction, in Review and publish.')).toBeVisible()
  await page.getByRole('tab', { name: /^Review and publish/ }).click()
  await expect(page.getByRole('heading', { name: 'Corrections', exact: true })).toBeVisible()
})

test('reordering lessons keeps the open lesson and its unsaved text', async ({ page }) => {
  await openWithEdit(page)
  await outlineAction(page, 'Fire exits', 'Move down')
  await expect(page.getByRole('region', { name: 'Course modules' }).getByRole('listitem').getByRole('listitem').first()).toContainText('Assembly points')
  await expect(text(page)).toHaveValue(LONG)
})

test('an edited field is kept while a field someone else changed is refreshed', async ({ page }) => {
  const s = state()
  const mock = await openWithEdit(page, s)
  s.title1 = 'Exits, renamed by a colleague'
  await addModule(page, 'Week two')
  await expect(page.getByLabel('Lesson title')).toHaveValue('Exits, renamed by a colleague')
  await expect(text(page)).toHaveValue(LONG)
  await page.getByRole('button', { name: 'Save lesson' }).click()
  await expect(page.getByText('Lesson saved.')).toBeVisible()
  expect(mock.calls.some((c) => c.name === 'rename_lesson')).toBe(false)
})

test('deleting the open lesson does not ask about its text, and opens another', async ({ page }) => {
  await openWithEdit(page)
  await outlineAction(page, 'Fire exits', 'Delete lesson…')
  await page.getByRole('dialog').getByRole('button', { name: 'Delete lesson' }).click()
  await expect(text(page)).toHaveValue('Second text.')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('leaving through sign-out ends on the home page', async ({ page }) => {
  await openWithEdit(page)
  await page.getByRole('button', { name: /^Account menu/ }).click()
  await page.getByRole('button', { name: /sign out/i }).or(page.getByRole('menuitem', { name: /sign out/i })).click()
  await discard(page)
  await expect(page).toHaveURL(/:5181\/$/)
})

test('a question stays locked after its save when another refresh lands during the save', async ({ page }) => {
  const s = state()
  const mock = await setup(page, s, `${URL}?lesson=l3`)
  let releaseSave = () => {}
  let refreshes = 0
  await page.route(/rest\/v1\/rpc\/add_quiz_option/, async (route) => {
    await new Promise<void>((resolve) => { releaseSave = resolve })
    await route.fallback()
  })
  await openQuestion(page, 1)
  await card(page, 1).getByRole('button', { name: 'Add an answer' }).click()
  await card(page, 1).getByLabel('Answer C', { exact: true }).fill('Straight on')
  await page.getByRole('button', { name: 'Save question 1' }).click()
  // Another action refreshes the page while question 1 is still being saved.
  page.on('response', (r) => { if (/rest\/v1\/quizzes/.test(r.url())) refreshes++ })
  await page.getByRole('button', { name: 'Change rules' }).click()
  await page.getByLabel('Pass mark (%)').fill('80')
  await page.getByRole('button', { name: 'Save rules' }).click()
  await expect.poll(() => refreshes).toBeGreaterThan(0)
  await page.waitForTimeout(500)
  s.fail = true
  releaseSave()
  await expect(page.getByText('Question 1 saved.')).toBeVisible()
  await expect(page.getByText(/couldn.t refresh/i).first()).toBeVisible({ timeout: 20_000 })
  await expect(card(page, 1).getByLabel('Answer C', { exact: true })).toBeDisabled()
  expect(mock.calls.filter((c) => c.name === 'add_quiz_option')).toHaveLength(1)
})

/* WP-8: half-typed names, and files that were chosen but not uploaded, are work too. */
const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 zz') })

test('a half-typed lesson name asks first, and Cancel gives it up', async ({ page }) => {
  const s = state()
  s.order = []
  await setup(page, s, '/o/abc/teach/courses')
  await page.getByRole('link', { name: /Safety basics/ }).first().click()
  await page.getByRole('button', { name: 'Add a lesson' }).click()
  const dialog = page.getByRole('dialog', { name: /^Add a lesson to/ })
  await dialog.getByLabel('Lesson title').fill('Fire dri')
  await page.goBack()
  await keep(page)
  await expect(dialog.getByLabel('Lesson title')).toHaveValue('Fire dri')
  // Cancel gives the name up, so nothing asks afterwards.
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('tab', { name: 'Course page' }).click()
  await expect(leave(page)).toHaveCount(0)
  await expect(page.getByLabel('Summary')).toBeVisible()
})

test('a module added beside unsaved text leaves the text as it is', async ({ page }) => {
  await openWithEdit(page)
  await addModule(page, 'Week two')
  await expect(page.getByRole('button', { name: 'Add module' })).toBeFocused()
  await expect(text(page)).toHaveValue(LONG)
  await page.getByRole('tab', { name: 'Course page' }).click()
  await keep(page)
  await expect(text(page)).toHaveValue(LONG)
})

test('chosen files that are not uploaded ask first, in a lesson and in the course documents', async ({ page }) => {
  await setup(page, state())
  await page.locator('input[type="file"][multiple]').setInputFiles(pdf('map.pdf'))
  await expect(page.getByRole('list', { name: 'Files to upload' })).toContainText('map.pdf')
  await page.getByRole('button', { name: /^Assembly points/ }).click()
  await expect(leave(page)).toContainText('changes or files')
  await keep(page)
  await expect(page.getByRole('list', { name: 'Files to upload' })).toContainText('map.pdf')
  await page.getByRole('button', { name: 'Remove map.pdf from the list' }).click()
  await page.getByRole('tab', { name: 'Course page' }).click()
  await expect(page.getByLabel('Summary')).toBeVisible()
  await page.locator('input[type="file"][multiple]').setInputFiles(pdf('handbook.pdf'))
  await page.getByRole('tab', { name: 'Content' }).click()
  await keep(page)
  await expect(page.getByRole('list', { name: 'Files to upload' })).toContainText('handbook.pdf')
})

test('a file that was refused is no loss, so leaving does not ask', async ({ page }) => {
  await setup(page, state())
  await page.locator('input[type="file"][multiple]').setInputFiles({ name: 'tool.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('zz') })
  await expect(page.getByRole('list', { name: 'Files to upload' })).toContainText('tool.exe')
  await page.getByRole('button', { name: /^Assembly points/ }).click()
  await expect(text(page)).toHaveValue('Second text.')
  await expect(leave(page)).toHaveCount(0)
})

// Rehearsal, 27 December 2026: the question offered only to go on editing or to lose the text.
const saveAndGo = (page: Page) => leave(page).getByRole('button', { name: 'Save and continue' })

test('"Save and continue" saves the lesson, then opens the one that was chosen', async ({ page }) => {
  const s = state()
  await openWithEdit(page, s)
  await page.getByRole('button', { name: /^Assembly points/ }).click()
  await expect(leave(page).getByRole('button', { name: 'Keep editing' })).toBeFocused()
  await saveAndGo(page).click()
  await expect(leave(page)).toBeHidden()
  await expect(text(page)).toHaveValue('Second text.')
  expect(s.body).toBe(LONG)
})

test('when the save is refused, "Save and continue" stays with the text and says why', async ({ page }) => {
  const s = state()
  await openWithEdit(page, s)
  await page.getByLabel('Lesson title').fill('')
  await page.getByRole('button', { name: /^Assembly points/ }).click()
  await saveAndGo(page).click()
  await expect(leave(page)).toBeHidden()
  await expect(page.getByRole('group', { name: 'Save changes' }).getByText('Give the lesson a title.')).toBeVisible()
  await expect(text(page)).toHaveValue(LONG)
  expect(s.body).toBe('First text.')
})

test('while "Save and continue" is saving, Escape neither closes the question nor changes the outcome', async ({ page }) => {
  const s = state()
  await openWithEdit(page, s)
  let finish = () => {}
  const held = new Promise<void>((resolve) => (finish = resolve))
  await page.route('**/rpc/set_lesson_body', async (route) => {
    await held
    await route.fallback()
  })
  await page.getByRole('button', { name: /^Assembly points/ }).click()
  await saveAndGo(page).click()
  await page.keyboard.press('Escape')
  await expect(leave(page)).toBeVisible()
  finish()
  await expect(leave(page)).toBeHidden()
  await expect(text(page)).toHaveValue('Second text.')
  expect(s.body).toBe(LONG)
})

test('several changed questions are saved once each by "Save and continue"', async ({ page }) => {
  const s = state()
  const mock = await setup(page, s, `${URL}?lesson=l3`)
  await (await openQuestion(page, 1)).fill('Changed one?')
  await (await openQuestion(page, 2)).fill('Changed two?')
  await page.getByRole('button', { name: /^Assembly points/ }).click()
  await saveAndGo(page).click()
  await expect(text(page)).toHaveValue('Second text.')
  expect(mock.calls.filter((c) => c.name === 'update_quiz_question')).toHaveLength(2)
})

test('beside a lesson with unsaved changes, what it still needs is not claimed until it is saved', async ({ page }) => {
  await openWithEdit(page)
  const beside = page.getByRole('region', { name: 'About this lesson' })
  await expect(beside.getByText('Save the lesson to check it again.')).toBeVisible()
  await expect(beside.getByText('Has text')).toHaveCount(0)
})
