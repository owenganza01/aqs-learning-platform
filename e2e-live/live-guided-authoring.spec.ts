import { expect, test, type Page } from '@playwright/test'
import { mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

/*
 * WP-4 (first part): an empty draft says what to do next, a new lesson opens at once, deleting a
 * question asks first, and saving a question again after a part-way failure adds nothing twice.
 */

const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ABC Corporation', slug: 'abc', status: 'active' }
const ID = '00000000-0000-4000-8000-0000000000d1'
const URL = `/o/abc/teach/courses/${ID}`

type Lesson = { id: string; title: string; type: string }
type Option = { id: string; label: string; correct: boolean }
type Question = { id: string; prompt: string; explanation: string; options: Option[] }
/** A small database: what the page saves is what it reads back. */
type Db = { modules: Array<{ id: string; title: string; lessons: Lesson[] }>; questions: Question[]; staff: boolean; failAt: string | null; loseAnswer: boolean; next: number }

const db = (changes: Partial<Db> = {}): Db => ({ modules: [], questions: [], staff: true, failAt: null, loseAnswer: false, next: 1, ...changes })
const question = (): Question => ({ id: 'qq1', prompt: 'Which way?', explanation: '', options: [{ id: 'o1', label: 'Left', correct: true }, { id: 'o2', label: 'Right', correct: false }] })
const quizModule = () => [{ id: 'm1', title: 'Week one', lessons: [{ id: 'l3', title: 'Final check', type: 'quiz' }] }]

async function setup(page: Page, s: Db, path = URL) {
  const questionRow = (q: Question, position: number) => ({
    id: q.id, prompt: q.prompt, type: 'single', position,
    quiz_options: q.options.map((o, i) => ({ id: o.id, label: o.label, position: i })),
    quiz_question_explanations: q.explanation ? [{ body: q.explanation }] : [],
  })
  const refuse = { status: 500, json: { message: 'down' } }
  const find = (id: string) => s.questions.find((q) => q.options.some((o) => o.id === id))
  await signIn(page)
  const mock = await mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'instructor' }], organizations: ORG }]),
      courses: () => ({ json: [{
        id: ID, org_id: ORG.id, owner_type: 'organization', title: 'Safety basics', slug: 'safety-basics', summary: '', thumbnail_path: null,
        status: 'draft', visibility: 'organization', enrollment_policy: 'assigned', publication_requested_at: null, publication_requested_by: null,
        created_by: USER.id, updated_at: '2026-10-27T00:00:00Z', published_at: null, course_staff: s.staff ? [{ user_id: USER.id }] : [],
        course_modules: s.modules.map((m, position) => ({ id: m.id, title: m.title, position, lessons: m.lessons.map((l, i) => ({
          ...l, position: i, is_preview: false, preview_requested_at: null, lesson_contents: [{ body: '', video_path: null, youtube_id: null }],
          lesson_resources: [], quizzes: [] })) })),
      }] }),
      quizzes: () => ({ json: { id: 'q1', lesson_id: 'l3', course_id: ID, pass_mark: 70, max_attempts: 3, retake_after_pass: false, reveal_policy: 'after_final_attempt', quiz_questions: s.questions.map(questionRow) } }),
      quiz_questions: ({ url }) => {
        const i = s.questions.findIndex((q) => `eq.${q.id}` === url.searchParams.get('id'))
        return { json: i < 0 ? [] : [questionRow(s.questions[i], i)] }
      },
      quiz_option_keys: () => ({ json: s.questions.flatMap((q) => q.options.map((o) => ({ option_id: o.id, is_correct: o.correct }))) }),
      enrollments: () => ({ json: [] }),
    },
    rpc: {
      course_people: () => ({ json: [] }),
      add_course_module: ({ body }) => {
        const id = `m${s.next++}`
        s.modules.push({ id, title: (body as { p_title: string }).p_title, lessons: [] })
        return { json: id }
      },
      add_lesson: ({ body }) => {
        const { p_module, p_title, p_type } = body as { p_module: string; p_title: string; p_type: string }
        const id = `n${s.next++}`
        s.modules.find((m) => m.id === p_module)!.lessons.push({ id, title: p_title, type: p_type })
        return { json: id }
      },
      delete_quiz_question: ({ body }) => {
        s.questions = s.questions.filter((q) => q.id !== (body as { p_question: string }).p_question)
        return { json: null }
      },
      add_quiz_option: ({ body }) => {
        const { p_question, p_label, p_is_correct } = body as { p_question: string; p_label: string; p_is_correct: boolean }
        const failing = s.failAt === p_label
        if (failing && !s.loseAnswer) return refuse
        const id = `n${s.next++}`
        s.questions.find((q) => q.id === p_question)!.options.push({ id, label: p_label, correct: p_is_correct })
        return failing ? refuse : { json: id }
      },
      update_quiz_question: ({ body }) => {
        const b = body as { p_question: string; p_prompt: string }
        s.questions.find((q) => q.id === b.p_question)!.prompt = b.p_prompt
        return { json: null }
      },
      update_quiz_option: ({ body }) => {
        const { p_option, p_label, p_is_correct } = body as { p_option: string; p_label: string; p_is_correct: boolean }
        Object.assign(find(p_option)!.options.find((o) => o.id === p_option)!, { label: p_label, correct: p_is_correct })
        return { json: null }
      },
      delete_quiz_option: ({ body }) => {
        const id = (body as { p_option: string }).p_option
        const q = find(id)
        if (!q) return { status: 400, json: { message: 'no such option' } }
        q.options = q.options.filter((o) => o.id !== id)
        return { json: null }
      },
    },
  })
  await page.goto(path)
  return mock
}

const labels = (s: Db) => s.questions[0].options.map((o) => o.label)
const count = (mock: Awaited<ReturnType<typeof setup>>, name: string) => mock.calls.filter((c) => c.name === name).length

const addLesson = async (page: Page, title: string, kind = 'Reading') => {
  const dialog = page.getByRole('dialog', { name: 'Add a lesson to “Week one”' })
  await dialog.getByRole('radio', { name: kind }).check()
  await dialog.getByLabel('Lesson title').fill(title)
  await dialog.getByRole('button', { name: 'Add lesson' }).click()
}
const card = (page: Page) => page.getByRole('region', { name: 'Questions' }).locator('ol > li').first()
const openFirst = (page: Page) => card(page).getByRole('heading').getByRole('button').click()
const answer = (page: Page, letter: string) => card(page).getByLabel(`Answer ${letter}`, { exact: true })

test('an empty draft leads to a first module, a first lesson, and then its text', async ({ page }) => {
  const s = db()
  await setup(page, s)
  const steps = page.getByRole('region', { name: 'First steps' })
  await expect(steps.getByRole('heading', { name: 'Start with a module' })).toBeVisible()
  await steps.getByLabel('Module title').fill('Week one')
  await page.keyboard.press('Enter')
  // The lesson dialog opens by itself, on the kind of lesson.
  const dialog = page.getByRole('dialog', { name: 'Add a lesson to “Week one”' })
  await expect(dialog.getByRole('radio', { name: 'Reading' })).toBeFocused()
  await dialog.getByLabel('Lesson title').fill('Fire exits')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Lesson text')).toBeFocused()
  await expect(page.getByRole('region', { name: 'Lesson editor' }).getByLabel('Lesson title')).toHaveValue('Fire exits')
  await expect(steps).toHaveCount(0)
})

test('the first-lesson button opens the dialog of the first module', async ({ page }) => {
  await setup(page, db({ modules: [{ id: 'm1', title: 'Week one', lessons: [] }] }))
  await page.getByRole('region', { name: 'First steps' }).getByRole('button', { name: 'Add a lesson' }).click()
  await expect(page.getByRole('dialog', { name: 'Add a lesson to “Week one”' })).toBeVisible()
})

test('someone who may not edit an empty draft gets no steps', async ({ page }) => {
  await setup(page, db({ staff: false, modules: [{ id: 'm1', title: 'Week one', lessons: [] }] }))
  await expect(page.getByText('This course has no lessons.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'First steps' })).toHaveCount(0)
})

test('a new lesson opens at once; a new quiz lesson opens on its questions', async ({ page }) => {
  await setup(page, db({ modules: [{ id: 'm1', title: 'Week one', lessons: [{ id: 'l1', title: 'Fire exits', type: 'reading' }] }] }))
  await page.getByRole('button', { name: 'Add lesson to Week one' }).click()
  await addLesson(page, 'Final check', 'Quiz')
  await expect(page.getByRole('heading', { name: 'Questions' })).toBeFocused()
  await expect(page).toHaveURL(/lesson=n1/)
})

test('adding a lesson never discards unsaved text in the open one', async ({ page }) => {
  const s = db({ modules: [{ id: 'm1', title: 'Week one', lessons: [{ id: 'l1', title: 'Fire exits', type: 'reading' }] }] })
  await setup(page, s)
  await page.getByLabel('Lesson text').fill('Not saved yet.')
  await page.getByRole('button', { name: 'Add lesson to Week one' }).click()
  await addLesson(page, 'Second')
  await page.getByRole('dialog', { name: 'Leave without saving?' }).getByRole('button', { name: 'Keep editing' }).click()
  await expect(page.getByLabel('Lesson text')).toHaveValue('Not saved yet.')
  // The lesson was still added, once.
  await expect(page.getByRole('region', { name: 'Course modules' }).getByRole('button', { name: /^Second/ })).toBeVisible()
  expect(s.modules[0].lessons).toHaveLength(2)
})

test('deleting a question asks first', async ({ page }) => {
  const s = db({ modules: quizModule(), questions: [question()] })
  const mock = await setup(page, s, `${URL}?lesson=l3`)
  const dialog = page.getByRole('dialog', { name: 'Delete question 1?' })
  const choose = async () => {
    await page.getByRole('button', { name: 'Actions for question 1' }).click()
    await page.getByRole('menuitem', { name: 'Delete question…' }).click()
  }
  await choose()
  await expect(dialog).toContainText('Which way?')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  expect(count(mock, 'delete_quiz_question')).toBe(0)
  await choose()
  await dialog.getByRole('button', { name: 'Delete question' }).click()
  await expect(card(page)).toHaveCount(0)
  expect(count(mock, 'delete_quiz_question')).toBe(1)
})

for (const loseAnswer of [false, true]) {
  test(`saving a question again after a part-way failure adds nothing twice (${loseAnswer ? 'saved, but the answer was lost' : 'refused'})`, async ({ page }) => {
    const s = db({ modules: quizModule(), questions: [question()], failAt: 'Down', loseAnswer })
    const mock = await setup(page, s, `${URL}?lesson=l3`)
    await openFirst(page)
    // Remove "Right", then add two answers; adding the second one fails.
    await card(page).getByRole('button', { name: 'Remove answer B' }).click()
    await card(page).getByRole('button', { name: 'Add an answer' }).click()
    await answer(page, 'B').fill('Up')
    await page.keyboard.press('Enter') // Enter after the last answer adds the next one
    await expect(answer(page, 'C')).toBeFocused()
    await answer(page, 'C').fill('Down')
    const save = page.getByRole('button', { name: 'Save question 1' })
    await save.click()
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(answer(page, 'C')).toHaveValue('Down')
    s.failAt = null
    await save.click()
    await expect(page.getByText('Question 1 saved.')).toBeVisible()
    expect(labels(s)).toEqual(['Left', 'Up', 'Down'])
    expect(count(mock, 'delete_quiz_option')).toBe(1)
    // The next ordinary save works from the refreshed question.
    await expect(answer(page, 'C')).toBeEnabled()
    await answer(page, 'C').fill('Downstairs')
    await save.click()
    await expect.poll(() => labels(s)).toEqual(['Left', 'Up', 'Downstairs'])
  })
}

/* Found while rehearsing the tester guide, task 6 (26 December 2026). */
test('a new question starts empty with two answers to fill in, and says what is missing and what is not saved', async ({ page }) => {
  const s = db({ modules: quizModule(), questions: [{ id: 'qq1', prompt: 'New question', explanation: '', options: [] }] })
  await setup(page, s, `${URL}?lesson=l3`)
  // The first question that needs something is open.
  const text = card(page).getByLabel('Question', { exact: true })
  const save = page.getByRole('button', { name: 'Save question 1' })
  await expect(text).toHaveValue('')
  await expect(card(page)).toContainText('Write the question.')
  await expect(page.getByText('Unsaved changes')).toHaveCount(0)
  await text.fill('Which way out?')
  await expect(page.getByText('Unsaved changes')).toBeVisible()
  await expect(card(page)).toContainText('Write every answer, or remove the empty ones.')
  await save.click()
  await expect(page.getByRole('alert')).toContainText('Question 1: Write every answer, or remove the empty ones.')
  expect(s.questions[0].prompt).toBe('New question')
  await answer(page, 'A').fill('The nearest exit')
  await answer(page, 'B').fill('The lift')
  await expect(card(page)).toContainText('Mark exactly one correct answer.')
  await card(page).getByRole('radio', { name: 'Answer A is correct' }).check()
  await save.click()
  await expect(page.getByText('Question 1 saved.')).toBeVisible()
  await expect(page.getByText('Unsaved changes')).toHaveCount(0)
  expect(s.questions[0].prompt).toBe('Which way out?')
  expect(labels(s)).toEqual(['The nearest exit', 'The lift'])
})

test('leaving a new question untouched is not an unsaved change', async ({ page }) => {
  const s = db({ modules: quizModule(), questions: [{ id: 'qq1', prompt: 'New question', explanation: '', options: [] }] })
  await setup(page, s, `${URL}?lesson=l3`)
  await expect(card(page).getByLabel('Question', { exact: true })).toHaveValue('')
  await page.getByRole('tab', { name: 'Course page' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByLabel('Summary')).toBeVisible()
})
