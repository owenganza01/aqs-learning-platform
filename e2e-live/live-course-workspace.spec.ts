import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { allLessons, checklistOf, COURSE_ID, COURSE_URL, draft, emptyDraft, finished, lessonOf, openWorkspace, PEOPLE, type AuthoringDb } from './authoring-db.js'
import { USER } from './mock-supabase.js'

/*
 * The course workspace (docs/redesign/course-workspace.md): whole journeys in one screen, against one stateful
 * stand-in, so what a page saves is what it reads back. The database's own rules are proven by pgTAP, not here.
 */

const GRACE = PEOPLE[1].user_id
const outline = (page: Page) => page.getByRole('region', { name: 'Course modules' })
const editor = (page: Page) => page.getByRole('region', { name: 'Lesson editor' })
const bar = (page: Page) => page.getByRole('group', { name: 'Save changes' })
const tab = (page: Page, name: RegExp | string) => page.getByRole('tab', { name })
const titles = (s: AuthoringDb) => s.modules.map((m) => m.lessons.map((l) => l.title))
const open = async (page: Page, s: AuthoringDb, query = '', width = 1440) => {
  await page.setViewportSize({ width, height: 900 })
  return openWorkspace(page, s, COURSE_URL + query)
}

test('an empty draft leads to its first lesson, and what is left goes down as it is written', async ({ page }) => {
  const s = emptyDraft()
  await open(page, s)
  const first = page.getByRole('region', { name: 'First steps' })
  await expect(first).toBeVisible()
  await expect(tab(page, /^Review and publish/)).toContainText('1 left')
  await first.getByLabel('Module title').fill('Everyday threats')
  await first.getByRole('button', { name: 'Add module' }).click()
  // The next step opens by itself.
  const dialog = page.getByRole('dialog', { name: 'Add a lesson to “Everyday threats”' })
  await expect(dialog.getByRole('button', { name: 'Add lesson' })).toBeDisabled()
  await dialog.getByLabel('Lesson title').fill('How attackers think')
  await dialog.getByRole('button', { name: 'Add lesson' }).click()
  await expect(editor(page).getByLabel('Lesson title')).toHaveValue('How attackers think')
  await expect(outline(page).getByRole('button', { name: /^How attackers think/ })).toContainText('Needs text')
  await editor(page).getByLabel('Lesson text').fill('They ask you to hurry.')
  await bar(page).getByRole('button', { name: 'Save lesson' }).click()
  await expect(bar(page).getByRole('status')).toHaveText('Lesson saved.')
  expect(allLessons(s).map((l) => l.body)).toEqual(['They ask you to hurry.'])
  expect(checklistOf(s)).toEqual([])
  await expect(outline(page).getByText('Needs text')).toHaveCount(0)
  await expect(tab(page, /^Review and publish/)).not.toContainText('left')
})

test('one bar saves the open form: Ctrl+S, Discard, and a refusal that keeps the text and the cursor', async ({ page }) => {
  const s = draft()
  await open(page, s, '?lesson=l2')
  const before = lessonOf(s, 'l2').body
  const text = editor(page).getByLabel('Lesson text')
  await expect(bar(page).getByRole('button')).toHaveCount(0)
  await text.fill('First version.')
  await expect(bar(page)).toContainText('Unsaved changes')
  await bar(page).getByRole('button', { name: 'Discard' }).click()
  await expect(text).toHaveValue(before)
  await expect(bar(page).getByRole('status')).toHaveText('Changes discarded.')

  s.refuse.set_lesson_body = 'AQS: the course is waiting for approval; withdraw the request to edit it'
  await text.fill('Second version.')
  await page.keyboard.press('Control+s')
  await expect(page.getByRole('alert')).toContainText('waiting for approval')
  await expect(text).toHaveValue('Second version.')
  await expect(text).toBeFocused()
  expect(lessonOf(s, 'l2').body).toBe(before)

  delete s.refuse.set_lesson_body
  await page.keyboard.press('Control+s')
  await expect(bar(page).getByRole('status')).toHaveText('Lesson saved.')
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(lessonOf(s, 'l2').body).toBe('Second version.')
})

test('the preview shows the text as learners see it: lists, headings, links and unsaved words', async ({ page }) => {
  await open(page, draft(), '?lesson=l2')
  await editor(page).getByLabel('Lesson text').fill('What to do\n1. Stop\n2. Call\n\n- One sign\n- Another sign\n\nReport it at https://example.test/report.')
  await editor(page).getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(editor(page).getByRole('heading', { name: 'What to do' })).toBeVisible()
  await expect(editor(page).locator('ol > li')).toHaveText(['Stop', 'Call'])
  await expect(editor(page).locator('ol ~ ul > li')).toHaveText(['One sign', 'Another sign'])
  await expect(editor(page).getByRole('link', { name: 'https://example.test/report', exact: true })).toHaveAttribute('href', 'https://example.test/report')
  await expect(bar(page)).toContainText('Unsaved changes')
})

test('a lesson moves to another module from its menu, and by dragging within the outline', async ({ page }) => {
  const s = draft()
  const mock = await open(page, s, '?lesson=l1')
  await outline(page).getByRole('button', { name: 'Actions for How attackers think' }).click()
  await expect(page.getByRole('menuitem', { name: /^Move up/ })).toHaveAttribute('aria-disabled', 'true')
  await page.getByRole('menuitem', { name: 'Move to another module…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Move “How attackers think”' })
  await dialog.getByRole('radio', { name: /^When something goes wrong/ }).check()
  await dialog.getByRole('button', { name: 'Move lesson' }).click()
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => titles(s)[2]).toEqual(['Who to tell, and how fast', 'Final quiz', 'How attackers think'])
  expect(mock.calls.filter((c) => c.name === 'move_lesson').map((c) => c.body)).toEqual([{ p_lesson: 'l1', p_module: 'm3' }])
  await expect(editor(page).getByLabel('Lesson title'), 'the moved lesson stays open').toHaveValue('How attackers think')

  // Found on staging, 26 December 2026: after a save and then a move, the bar still said "Lesson saved.".
  await editor(page).getByLabel('Lesson title').fill('How attackers really think')
  await bar(page).getByRole('button', { name: 'Save lesson' }).click()
  await expect(bar(page)).toContainText('Lesson saved.')
  await outline(page).getByRole('button', { name: 'Actions for How attackers really think' }).click()
  await page.getByRole('menuitem', { name: /^Move up/ }).click()
  await expect.poll(() => titles(s)[2]).toEqual(['Who to tell, and how fast', 'How attackers really think', 'Final quiz'])
  await expect(bar(page)).not.toContainText('Lesson saved.')

  await outline(page).getByRole('button', { name: /^A phishing attempt/ }).dragTo(outline(page).getByRole('button', { name: /^Spotting suspicious/ }), { targetPosition: { x: 20, y: 2 } })
  await expect.poll(() => titles(s)[0]).toEqual(['A phishing attempt, step by step', 'Spotting suspicious messages', 'Check your knowledge: threats'])
})

test('a quiz is written inside its lesson: rules, a new question, and what is missing stays marked', async ({ page }) => {
  const s = draft()
  s.quizzes = {}
  await open(page, s, '?lesson=l4')
  await expect(outline(page).getByRole('button', { name: /^Check your knowledge/ })).toContainText('Needs questions')
  await editor(page).getByRole('button', { name: 'Add a question' }).click()
  await editor(page).getByLabel('Question', { exact: true }).fill('What comes first?')
  await editor(page).getByLabel('Answer A', { exact: true }).fill('Stop')
  await editor(page).getByLabel('Answer B', { exact: true }).fill('Run')
  await bar(page).getByRole('button', { name: 'Save question 1' }).click()
  await expect(outline(page).getByRole('button', { name: /^Check your knowledge/ }), 'no answer is marked correct').toContainText('Needs answers')
  await editor(page).getByRole('radio', { name: 'Answer A is correct' }).check()
  await page.keyboard.press('Control+s')
  await expect(outline(page).getByRole('button', { name: /^Check your knowledge/ })).not.toContainText('Needs')
  await editor(page).getByRole('button', { name: 'Change rules' }).click()
  await page.getByLabel('Pass mark (%)').fill('80')
  await page.getByRole('button', { name: 'Save rules' }).click()
  await expect(editor(page)).toContainText('Pass mark 80%.')
  expect(s.quizzes.l4).toMatchObject({ pass_mark: 80, max_attempts: 3, questions: [{ prompt: 'What comes first?', options: [{ label: 'Stop', correct: true }, { label: 'Run', correct: false }] }] })
})

test('review: each thing left leads to its place, then propose, withdraw and propose again', async ({ page }) => {
  const s = draft()
  await open(page, s, '?tab=review')
  await expect(tab(page, /^Review and publish/)).toContainText('2 left')
  await page.getByRole('list', { name: 'Left to do' }).getByRole('listitem').filter({ hasText: 'Signing in with two steps' }).getByRole('button').click()
  await expect(tab(page, 'Content')).toHaveAttribute('aria-selected', 'true')
  await expect(editor(page).getByLabel('Lesson title')).toHaveValue('Signing in with two steps')
  await expect(editor(page).getByLabel('Lesson text')).toBeFocused()

  Object.assign(s, finished())
  await page.reload()
  await tab(page, /^Review and publish/).click()
  await expect(page.getByText('Nothing is missing.')).toBeVisible()
  await page.getByRole('button', { name: 'Propose for approval' }).click()
  await expect(page.getByRole('heading', { name: 'Waiting for a decision' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Approve and publish' }), 'nobody approves their own proposal').toHaveCount(0)
  await page.getByRole('button', { name: 'Withdraw the request' }).click()
  await expect(page.getByRole('button', { name: 'Propose for approval' })).toBeVisible()
  expect(s.proposedBy).toBeNull()
})

test('another approver declines with a reason, which the course staff then see', async ({ page }) => {
  const s = finished({ roles: ['org_admin'], proposedBy: GRACE, staff: [GRACE] })
  await open(page, s, '?tab=review')
  await page.getByRole('button', { name: 'Decline with a reason' }).click()
  const dialog = page.getByRole('dialog', { name: 'Decline this course?' })
  await expect(dialog.getByRole('button', { name: 'Decline' })).toBeDisabled()
  await dialog.getByLabel('What must change').fill('The policy is out of date.')
  await dialog.getByRole('button', { name: 'Decline' }).click()
  await expect(dialog).toHaveCount(0)
  expect(s.declined?.reason).toBe('The policy is out of date.')
  Object.assign(s, { roles: ['instructor'], staff: [USER.id] })
  await page.reload()
  await expect(page.locator('main')).toHaveCount(1) // also while the page is loading
  await expect(page.getByRole('main')).toContainText('Not approved on')
  await expect(page.getByRole('main')).toContainText('The policy is out of date.')
})

test('addresses of the old pages still arrive at the same work', async ({ page }) => {
  await open(page, draft(), '?tab=publish')
  await expect(tab(page, /^Review and publish/)).toHaveAttribute('aria-selected', 'true')
  await page.goto(`${COURSE_URL}?tab=details`)
  await expect(tab(page, 'Course page')).toHaveAttribute('aria-selected', 'true')
  await page.goto(`${COURSE_URL}?tab=details#assign`)
  await expect(tab(page, 'Access and people')).toHaveAttribute('aria-selected', 'true')
  await page.goto(`${COURSE_URL}/quizzes/l4`)
  await expect(tab(page, 'Content')).toHaveAttribute('aria-selected', 'true')
  await expect(editor(page).getByRole('heading', { name: 'Questions' })).toBeVisible()
})

test('on a phone the outline and the lesson are one step apart, and Back returns to the outline', async ({ page }) => {
  await open(page, draft(), '', 390)
  await expect(editor(page)).toHaveCount(0)
  await outline(page).getByRole('button', { name: /^How attackers think/ }).click()
  await expect(editor(page).getByLabel('Lesson title')).toHaveValue('How attackers think')
  await expect(outline(page)).toHaveCount(0)
  await editor(page).getByRole('link', { name: 'Next lesson' }).or(editor(page).getByRole('button', { name: /Next lesson/ })).click()
  await expect(editor(page).getByLabel('Lesson title')).toHaveValue('Spotting suspicious messages')
  await editor(page).getByRole('button', { name: 'Outline' }).click()
  await expect(outline(page)).toBeVisible()
})

test('on phones the four areas and what is left to do stay inside the screen', async ({ page }) => {
  for (const width of [390, 360, 320]) {
    await open(page, draft(), '', width)
    const review = tab(page, /^Review and publish/)
    await expect(review).toContainText('left')
    // The last thing in the tab, its "2 left", keeps the page's own margin on the right.
    const right = await review.evaluate((el) => Math.max(...[...el.querySelectorAll('*')].map((c) => c.getBoundingClientRect().right)))
    expect(right, `${width} px`).toBeLessThanOrEqual(width - 12)
    for (const t of await page.getByRole('tab').all()) expect(await t.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  }
})

for (const width of [1440, 820, 390]) {
  test(`every area, dialog and open question passes axe at ${width} px and fits the screen`, async ({ page }) => {
    test.slow()
    const s = draft()
    await open(page, s, '?lesson=l4', width)
    const check = async (where: string) => {
      await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)).then(() => null)) // a fading dialog has no real contrast
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
      expect(result.violations.map((v) => `${where}: ${v.id} ${v.nodes[0].target.join(' ')}`)).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), where).toBeLessThanOrEqual(0)
    }
    const question = editor(page).locator('ol > li').first()
    await question.getByRole('heading').getByRole('button').click()
    await question.getByLabel('Question', { exact: true }).fill('Changed?')
    await check('open question with unsaved changes')
    await bar(page).getByRole('button', { name: 'Discard' }).click()
    await editor(page).getByRole('button', { name: 'Change rules' }).click()
    await check('quiz rules')
    await page.keyboard.press('Escape')
    if (width < 768) await editor(page).getByRole('button', { name: 'Outline' }).click()
    await outline(page).getByRole('button', { name: 'Actions for How attackers think' }).click()
    await check('lesson menu')
    await page.getByRole('menuitem', { name: 'Move to another module…' }).click()
    await check('move a lesson')
    await page.keyboard.press('Escape')
    await outline(page).getByRole('button', { name: 'Add lesson to Everyday threats' }).click()
    await check('add a lesson')
    await page.keyboard.press('Escape')
    for (const name of ['Course page', 'Access and people', /^Review and publish/] as const) {
      await tab(page, name).click()
      await check(String(name))
    }
  })
}

test('before copying a course, people read what the copy leaves out', async ({ page }) => {
  const s = finished()
  s.course.status = 'published'
  await open(page, s, '?tab=review')
  await expect(page.getByRole('region', { name: 'Make a new version' })).toContainText('For larger changes. The copy has the outline, lesson texts and quizzes, but no files. This course stays as it is.')
  await page.getByRole('button', { name: 'Copy to a new draft' }).click()
  const dialog = page.getByRole('dialog', { name: 'Copy to a new draft' })
  await expect(dialog.getByText('You edit the copy, then propose it as a new course. At first, only you are on its course staff.', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Files, videos, captions, the cover image, the short line and free samples aren’t copied, so add them again.', { exact: true })).toBeVisible()
})

test('an admin who is not on the course staff can read later why a course was declined', async ({ page }) => {
  const s = finished({ roles: ['org_admin'], staff: [GRACE], declined: { reason: 'The policy is out of date.', declined_at: '2026-12-21T09:00:00Z' } })
  await open(page, s, '?tab=review')
  const banner = page.getByText(/^Not approved on/).locator('..')
  await expect(banner).toContainText('Not approved on 21 Dec 2026. The approver wrote: “The policy is out of date.” The course staff can change it and propose it again.')
  const panel = page.getByRole('heading', { name: 'Not waiting for a decision' }).locator('..')
  await expect(panel).toContainText('The course staff are working on this course. It appears here for a decision when they propose it.')

  // The staff themselves are told what to do next.
  Object.assign(s, { roles: ['instructor'], staff: [USER.id] })
  await page.reload()
  await expect(banner).toContainText('“The policy is out of date.” Make the changes, then propose the course again.')
})

test('an approver is told that the correct answers are kept back, not that they are missing', async ({ page }) => {
  const s = finished({ roles: ['org_admin'], proposedBy: GRACE, staff: [GRACE] })
  await open(page, s, '?lesson=l4')
  const note = editor(page).getByText('Only the course staff see the correct answers and the explanations. Every question needs a correct answer before the course can be proposed.', { exact: true })
  await expect(note).toBeVisible()
  await expect(editor(page).getByText('Single choice. 3 answers.', { exact: true })).toBeVisible()
  await expect(editor(page).getByText('Multiple choice. 3 answers.', { exact: true })).toBeVisible()
  await expect(editor(page).getByText(/Mark (exactly|at least) one correct answer/)).toHaveCount(0)
  await editor(page).getByRole('button', { name: /^1\. You receive a message/ }).click()
  await expect(editor(page).getByText('Pay the invoice before the due date')).toBeVisible()
  await expect(editor(page).getByText(/^Explanation:/)).toHaveCount(0)

  // What is really missing is still said: a question with one answer, and one with none.
  s.quizzes.l4.questions[0].options.length = 1
  s.quizzes.l4.questions[1].options.length = 0
  await page.reload()
  await expect(note).toBeVisible()
  await expect(editor(page).getByText('Add at least two answers.')).toHaveCount(2)
})

test('the course staff keep the real warnings about a quiz', async ({ page }) => {
  const s = draft()
  s.quizzes.l4.questions[0].options.forEach((o) => (o.correct = false))
  s.quizzes.l4.questions[1].options.length = 0
  await open(page, s, '?lesson=l4')
  await expect(editor(page).getByText('Mark exactly one correct answer.').first()).toBeVisible()
  await expect(editor(page).getByText('Add at least two answers.').first()).toBeVisible()
  await expect(editor(page).getByText(/^Only the course staff see the correct answers/)).toHaveCount(0)
})

test('two answers that are the same can’t be saved (issue 49)', async ({ page }) => {
  const s = draft()
  const mock = await open(page, s, '?lesson=l8')
  const first = editor(page).getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Actions for question 1' }) })
  const toggle = first.locator('button[aria-expanded]').first()
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  const second = first.getByRole('textbox', { name: 'Answer B' })
  const message = 'Two answers are the same. Change one of them, or remove it.'
  await second.fill('Refuse, and report the call ')
  await expect(first.getByText(message, { exact: true })).toBeVisible()
  await bar(page).getByRole('button', { name: 'Save question 1' }).click()
  await expect(page.getByRole('alert')).toContainText(`Question 1: ${message}`)
  await toggle.click()
  await expect(first.getByText(message, { exact: true }).filter({ visible: true })).toHaveCount(1)
  expect(mock.calls.filter((c) => c.name === 'update_quiz_option')).toEqual([])

  // Capital letters can be a real difference.
  await toggle.click()
  await second.fill('refuse, and report the call')
  await expect(first.getByText(message, { exact: true })).toHaveCount(0)
  await bar(page).getByRole('button', { name: 'Save question 1' }).click()
  await expect(bar(page).getByRole('status')).toHaveText('Question 1 saved.')
  expect(s.quizzes.l8.questions[0].options.map((o) => o.label)).toEqual(['Refuse, and report the call', 'refuse, and report the call'])
})

test('a copy gets its own address, also with a title that was used before', async ({ page }) => {
  const s = finished()
  s.course.status = 'published'
  await page.setViewportSize({ width: 1440, height: 900 })
  const mock = await openWorkspace(page, s, `${COURSE_URL}?tab=review`, { rpc: { clone_course: () => ({ status: 400, json: { code: 'P0001', message: 'AQS: refused for this test' } }) } })
  await page.getByRole('button', { name: 'Copy to a new draft' }).click()
  const dialog = page.getByRole('dialog', { name: 'Copy to a new draft' })
  const copies = () => mock.calls.filter((c) => c.name === 'clone_course').map((c) => (c.body as { p_slug: string }).p_slug)
  for (const count of [1, 2]) {
    await dialog.getByRole('button', { name: 'Make the copy' }).click()
    await expect.poll(() => copies().length).toBe(count)
    await expect(dialog.getByRole('button', { name: 'Make the copy' })).toBeEnabled()
  }
  const [first, second] = copies()
  expect(first).toMatch(/^cybersecurity-essentials-for-everyday-work-new-version-[0-9a-f]{8}$/)
  expect(second).not.toBe(first)
})

/* Issue 63 (D51): the database lets an Organization Admin change the staff of a published course (P3); the page hid it. */
const staffPanel = (page: Page) => page.getByRole('region', { name: 'Course staff' })
const JOHN = { user_id: '00000000-0000-4000-8000-0000000000a4', full_name: 'John Habimana', email: 'john@example.test', roles: ['instructor'], status: 'active' }
/** A course whose staff is Grace, opened by another Organization Admin. */
function staffed(status: AuthoringDb['course']['status'], changes: Partial<AuthoringDb> = {}) {
  const s = finished({ roles: ['org_admin'], staff: [GRACE], ...changes })
  s.course.status = status
  return s
}
const openAccess = async (page: Page, s: AuthoringDb, width = 1440) => {
  await page.setViewportSize({ width, height: 900 })
  return openWorkspace(page, s, `${COURSE_URL}?tab=access`, { rpc: { organization_members: () => ({ json: [...PEOPLE.map((p) => (p.user_id === USER.id ? { ...p, roles: s.roles } : p)), JOHN] }) } })
}
const LAST_ONE = 'To remove this person, add someone else first.'

for (const width of [1440, 390]) {
  test(`an admin changes the staff of a published course, but never to nobody, at ${width} px`, async ({ page }) => {
    const s = staffed('published')
    const mock = await openAccess(page, s, width)
    const panel = staffPanel(page)
    await expect(panel.getByText('Course staff propose corrections, and see every learner’s progress and quiz results. They can’t approve their own proposals.', { exact: true })).toBeVisible()
    // One person: no Remove, and the way out stands between the list and the button.
    await expect(panel.getByRole('button', { name: /^Remove/ })).toHaveCount(0)
    const add = panel.getByRole('button', { name: 'Add a person' })
    const hint = panel.getByText(LAST_ONE, { exact: true })
    const [list, line, button] = [(await panel.getByRole('list').boundingBox())!, (await hint.boundingBox())!, (await add.boundingBox())!]
    expect(line.y).toBeGreaterThanOrEqual(list.y + list.height)
    expect(button.y).toBeGreaterThanOrEqual(line.y + line.height)

    await add.click()
    await panel.getByLabel('Person').selectOption({ label: 'John Habimana' })
    await panel.getByRole('button', { name: 'Add to the course' }).click()
    await expect(panel.getByRole('status')).toHaveText('John Habimana is now on the course staff.')
    await expect(hint).toHaveCount(0)
    expect(s.staff).toEqual([GRACE, JOHN.user_id])

    await panel.getByRole('button', { name: 'Remove Grace Uwase' }).click()
    await expect(panel.getByRole('status')).toHaveText('Grace Uwase is no longer on the course staff.')
    await expect(hint).toBeVisible()
    await expect(panel.getByRole('button', { name: /^Remove/ })).toHaveCount(0)
    expect(s.staff).toEqual([JOHN.user_id])
    expect(mock.calls.filter((c) => c.name.endsWith('_course_staff')).map((c) => c.body)).toEqual([{ p_course: COURSE_ID, p_user: JOHN.user_id }, { p_course: COURSE_ID, p_user: GRACE }])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })
}

test('the staff of a draft keep their sentence, and an admin is told the same about the last person', async ({ page }) => {
  await openAccess(page, staffed('draft'))
  await expect(staffPanel(page).getByText('Course staff write the lessons and propose the course. They can’t approve their own proposal.', { exact: true })).toBeVisible()
  await expect(staffPanel(page).getByText(LAST_ONE, { exact: true })).toBeVisible()
  await expect(staffPanel(page).getByRole('button', { name: 'Add a person' })).toBeVisible()
})

test('an instructor of a published course reads who changes its staff, and gets no buttons', async ({ page }) => {
  await openAccess(page, staffed('published', { roles: ['instructor'], staff: [USER.id] }))
  const panel = staffPanel(page)
  await expect(panel.getByText('An Organization Admin adds and removes course staff.', { exact: true })).toBeVisible()
  await expect(panel.getByText(LAST_ONE)).toHaveCount(0)
  await expect(panel.getByRole('button')).toHaveCount(0)
})

for (const roles of [['org_admin'], ['instructor']]) {
  test(`the staff of an archived course can't be changed, and the page says only that (${roles[0]})`, async ({ page }) => {
    await openAccess(page, staffed('archived', { roles, staff: [GRACE, USER.id] }))
    const panel = staffPanel(page)
    await expect(panel.getByRole('listitem')).toHaveCount(2)
    await expect(panel.getByText('The course is archived, so its staff can’t be changed.', { exact: true })).toBeVisible()
    await expect(panel.getByText(/An Organization Admin adds|Course staff (propose|write)/)).toHaveCount(0)
    await expect(panel.getByRole('button')).toHaveCount(0)
  })
}
