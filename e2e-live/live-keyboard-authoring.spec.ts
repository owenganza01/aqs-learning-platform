import { expect, test, type Locator, type Page } from '@playwright/test'
import { mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

/*
 * WP-4 acceptance: with the keyboard alone, at desktop and phone width, an empty draft becomes a course
 * with a reading, a video and a quiz, and reaches "Waiting for approval". Nothing here clicks or moves
 * the focus from the test: every control is reached with Tab and the arrow keys. A small stand-in
 * answers for the database (0042); confirming the captions is another person's step, so it is set here.
 */

const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ABC Corporation', slug: 'abc', status: 'active' }
const ID = '00000000-0000-4000-8000-0000000000d1'

type Lesson = { id: string; title: string; type: string; body: string; video: string | null }
type Option = { id: string; label: string; correct: boolean }
type Question = { id: string; prompt: string; options: Option[] }
interface Db {
  modules: Array<{ id: string; title: string; lessons: Lesson[] }>
  quiz: { lesson: string; questions: Question[] } | null
  captions: 'none' | 'uploaded' | 'confirmed'
  proposed: boolean
  next: number
}

const lessonsOf = (s: Db) => s.modules.flatMap((m) => m.lessons)

/** The rules this course meets on its way, in the database's order and words. */
function unmet(s: Db) {
  const row = (code: string, l: Lesson | null, message: string) => ({
    code, module_id: l ? s.modules[0].id : null, lesson_id: l?.id ?? null, lesson_title: l?.title ?? null, detail: null, message,
  })
  const lessons = lessonsOf(s)
  if (lessons.length === 0) return [row('no_lessons', null, 'a course needs at least one lesson')]
  return [
    ...lessons.filter((l) => l.type === 'quiz' && !(s.quiz?.lesson === l.id && s.quiz.questions.length > 0)).map((l) => row('quiz_empty', l, 'every quiz lesson needs a quiz with at least one question')),
    ...lessons.filter((l) => l.type === 'video' && !l.video).map((l) => row('video_missing', l, 'every video lesson needs a video')),
    ...lessons.filter((l) => l.video && s.captions === 'none').map((l) => row('captions_missing', l, `the video of the lesson "${l.title}" needs a timed caption file (D39)`)),
    ...lessons.filter((l) => l.video && s.captions === 'uploaded').map((l) => row('captions_unconfirmed', l, `the captions of the lesson "${l.title}" must be confirmed by an Organization Admin after the latest upload (D39)`)),
  ]
}

async function setup(page: Page) {
  const s: Db = { modules: [], quiz: null, captions: 'none', proposed: false, next: 1 }
  const id = () => `n${s.next++}`
  const none = { json: null }
  const question = (key: string) => s.quiz!.questions.find((q) => q.id === key)!
  await signIn(page)
  const mock = await mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'instructor' }], organizations: ORG }]),
      courses: () => ({ json: [{
        id: ID, org_id: ORG.id, owner_type: 'organization', title: 'Safety basics', slug: 'safety-basics', summary: 'Stay safe.', thumbnail_path: null,
        status: 'draft', visibility: 'organization', enrollment_policy: 'assigned', publication_requested_at: s.proposed ? '2026-12-24T10:00:00Z' : null,
        publication_requested_by: s.proposed ? USER.id : null, created_by: USER.id, updated_at: '2026-10-27T00:00:00Z', published_at: null,
        course_staff: [{ user_id: USER.id }],
        course_modules: s.modules.map((m, position) => ({ id: m.id, title: m.title, position, lessons: m.lessons.map((l, i) => ({
          id: l.id, title: l.title, type: l.type, position: i, is_preview: false, preview_requested_at: null,
          lesson_contents: [{ body: l.body, video_path: l.video, youtube_id: null }], lesson_resources: [],
          quizzes: s.quiz?.lesson === l.id ? [{ id: 'q1' }] : [] })) })),
      }] }),
      quizzes: () => ({ json: s.quiz ? [{
        id: 'q1', lesson_id: s.quiz.lesson, course_id: ID, pass_mark: 70, max_attempts: 3, retake_after_pass: false, reveal_policy: 'after_final_attempt',
        quiz_questions: s.quiz.questions.map((q, position) => ({
          id: q.id, prompt: q.prompt, type: 'single', position, quiz_question_explanations: [],
          quiz_options: q.options.map((o, i) => ({ id: o.id, label: o.label, position: i })) })),
      }] : [] }),
      quiz_option_keys: () => ({ json: (s.quiz?.questions ?? []).flatMap((q) => q.options.map((o) => ({ option_id: o.id, is_correct: o.correct }))) }),
      lesson_resources: () => ({ json: [] }),
      enrollments: () => ({ json: [] }),
    },
    rpc: {
      course_people: () => ({ json: [] }),
      organization_members: () => ({ json: [] }),
      course_publication_checklist: () => ({ json: unmet(s) }),
      add_course_module: ({ body }) => {
        const key = id()
        s.modules.push({ id: key, title: (body as { p_title: string }).p_title, lessons: [] })
        return { json: key }
      },
      add_lesson: ({ body }) => {
        const b = body as { p_module: string; p_title: string; p_type: string }
        const key = id()
        s.modules.find((m) => m.id === b.p_module)!.lessons.push({ id: key, title: b.p_title, type: b.p_type, body: '', video: null })
        return { json: key }
      },
      set_lesson_body: ({ body }) => {
        const b = body as { p_lesson: string; p_body: string }
        lessonsOf(s).find((l) => l.id === b.p_lesson)!.body = b.p_body
        return none
      },
      begin_lesson_video_upload: () => ({ json: 'pending/clip.mp4' }),
      finish_lesson_video_upload: ({ body }) => {
        lessonsOf(s).find((l) => l.id === (body as { p_lesson: string }).p_lesson)!.video = 'stored/clip.mp4'
        return none
      },
      begin_lesson_captions: () => ({ json: 'pending/clip.vtt' }),
      finish_lesson_captions: () => {
        s.captions = 'uploaded'
        return none
      },
      lesson_caption_status: () => ({ json: s.captions === 'none' ? [] : lessonsOf(s).filter((l) => l.video).map((l) => ({
        lesson_id: l.id, language: 'en', uploaded_at: '2026-12-24T09:00:00Z', confirmed: s.captions === 'confirmed', confirmed_at: null, confirmed_by_me: false, confirmation_note: null })) }),
      set_quiz_settings: ({ body }) => {
        s.quiz = { lesson: (body as { p_lesson: string }).p_lesson, questions: [] }
        return { json: 'q1' }
      },
      add_quiz_question: ({ body }) => {
        const key = id()
        s.quiz!.questions.push({ id: key, prompt: (body as { p_prompt: string }).p_prompt, options: [] })
        return { json: key }
      },
      update_quiz_question: ({ body }) => {
        const b = body as { p_question: string; p_prompt: string }
        question(b.p_question).prompt = b.p_prompt
        return none
      },
      add_quiz_option: ({ body }) => {
        const b = body as { p_question: string; p_label: string; p_is_correct: boolean }
        const key = id()
        question(b.p_question).options.push({ id: key, label: b.p_label, correct: b.p_is_correct })
        return { json: key }
      },
      request_course_publication: () => {
        const first = unmet(s)[0]
        if (first) return { status: 400, json: { code: '22023', message: `AQS: ${first.message}` } }
        s.proposed = true
        return none
      },
    },
    storage: { 'course-video': () => ({ json: { Id: 'obj1', Key: 'course-video/pending' } }) },
  })
  await page.goto(`/o/abc/teach/courses/${ID}?tab=publish`)
  return { s, mock }
}

/** Tab to a control as a keyboard user would; fails if Tab never gets there. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeEnabled()
  for (let i = 0; i < 120; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`not reachable with Tab: ${String(target)}`)
}

async function press(page: Page, target: Locator) {
  await tabTo(page, target)
  await page.keyboard.press('Enter')
}

/** Typing into a field reached with Tab replaces what it held, as in the browser. */
async function type(page: Page, target: Locator, text: string) {
  await tabTo(page, target)
  await page.keyboard.type(text)
  await expect(target).toHaveValue(text)
}

/** Reach a file field with Tab, check that its box shows the focus, and open the file picker. */
async function choose(page: Page, target: Locator, file: { name: string; mimeType: string; buffer: Buffer }) {
  await tabTo(page, target)
  expect(await target.evaluate((el) => getComputedStyle(el.closest('label')!).boxShadow), 'the focused box has a visible outline').not.toBe('none')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')])
  await chooser.setFiles(file)
}

async function openTab(page: Page, from: RegExp, key: 'Home' | 'End') {
  await tabTo(page, page.getByRole('tab', { name: from }))
  await page.keyboard.press(key)
  await page.keyboard.press('Enter')
}

for (const width of [1440, 390]) {
  test(`keyboard only at ${width} px: a reading, a video and a quiz, from an empty draft to a proposed course`, async ({ page }) => {
    test.slow() // hundreds of key presses: long, not stuck
    await page.setViewportSize({ width, height: 900 })
    const { s, mock } = await setup(page)
    const editor = page.getByRole('region', { name: 'Lesson editor' })
    const outline = page.getByRole('region', { name: 'Course modules' })

    // Proposing too early is refused in a full sentence, without the reference code the database adds.
    await press(page, page.getByRole('button', { name: 'Propose for publication' }))
    await expect(page.getByRole('alert')).toHaveText('A course needs at least one lesson')

    // A reading.
    await press(page, page.getByRole('button', { name: 'Add a lesson' }))
    await expect(page.getByLabel('New module title')).toBeFocused()
    await page.keyboard.type('Week one')
    await page.keyboard.press('Enter')
    await expect(page.getByLabel('Lesson title')).toBeFocused()
    await page.keyboard.type('Fire exits')
    await page.keyboard.press('Enter')
    await expect(page.getByLabel('Lesson text')).toBeFocused()
    await page.keyboard.type('Walk, do not run.')
    await press(page, editor.getByRole('button', { name: 'Save lesson' }))
    await expect(editor.getByText('Lesson saved.')).toBeVisible()
    // Saving switches the button off while it works; the keyboard keeps its place.
    await expect(editor.getByRole('button', { name: 'Save lesson' })).toBeFocused()

    // A video with its captions.
    const add = async (title: string, kind: 'video' | 'quiz') => {
      await press(page, outline.getByRole('button', { name: 'Add lesson to Week one' }))
      await type(page, outline.getByLabel('Lesson title'), title)
      await tabTo(page, outline.getByLabel('Lesson type'))
      await page.keyboard.type(kind.slice(0, 1))
      await expect(outline.getByLabel('Lesson type')).toHaveValue(kind)
      await press(page, outline.getByRole('button', { name: 'Add lesson', exact: true }))
      await expect(editor.getByLabel('Lesson title')).toHaveValue(title)
    }
    await add('Using an extinguisher', 'video')
    await choose(page, editor.getByLabel(/^Upload a video file/), { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('zz') })
    await expect(editor.getByText('An uploaded video is attached.')).toBeVisible()
    await type(page, editor.getByLabel('Caption language'), 'en')
    await choose(page, editor.getByLabel(/^Upload the caption file/), { name: 'clip.vtt', mimeType: 'text/vtt', buffer: Buffer.from('WEBVTT\n\n00:00.000 --> 00:02.000\nPull the pin.\n') })
    await expect(outline.getByRole('button', { name: /^Using an extinguisher.*Captions not confirmed$/ })).toBeVisible()

    // Proposing now is refused in words a person can act on.
    await openTab(page, /^Content/, 'End')
    await press(page, page.getByRole('button', { name: 'Propose for publication' }))
    await expect(page.getByRole('alert')).toHaveText('The captions of the lesson "Using an extinguisher" must be confirmed by an Organization Admin after the latest upload')
    s.captions = 'confirmed' // an Organization Admin's own step
    await openTab(page, /^Publish/, 'Home')

    // A quiz.
    await add('Final check', 'quiz')
    await press(page, editor.getByRole('link', { name: 'Open quiz builder for Final check' }))
    await press(page, page.getByRole('button', { name: 'Create quiz' }))
    await expect(page.getByRole('button', { name: 'Save settings' }), 'the button that was pressed keeps the focus').toBeFocused()
    await press(page, page.getByRole('button', { name: 'Add question' }))
    await expect(page.getByRole('button', { name: 'Add question' })).toBeFocused()
    await type(page, page.getByLabel('Question 1 text'), 'What comes first?')
    await press(page, page.getByRole('button', { name: 'Add option' }))
    await type(page, page.getByRole('textbox', { name: 'Option A for Question 1' }), 'Pull the pin')
    await press(page, page.getByRole('button', { name: 'Add option' }))
    await type(page, page.getByRole('textbox', { name: 'Option B for Question 1' }), 'Squeeze')
    await tabTo(page, page.getByRole('radio', { name: 'Correct answer: option A for Question 1' }))
    await page.keyboard.press('Space')
    await press(page, page.getByRole('button', { name: 'Save question 1' }))
    await expect(page.getByText('Question 1 saved.')).toBeVisible()
    expect(s.quiz?.questions.map((q) => [q.prompt, ...q.options.map((o) => `${o.label}:${o.correct}`)])).toEqual([['What comes first?', 'Pull the pin:true', 'Squeeze:false']])

    // Back to the course, and propose it.
    await press(page, page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Safety basics' }))
    await openTab(page, /^Content/, 'End')
    await expect(page.getByRole('region', { name: 'Ready to publish' })).toContainText('Nothing is missing.')
    await press(page, page.getByRole('button', { name: 'Propose for publication' }))
    await expect(page.getByText(/^Waiting for approval/)).toBeVisible()
    expect(await page.evaluate(() => document.activeElement?.textContent), 'focus moves to the result').toContain('Proposed for publication.')
    expect(lessonsOf(s).map((l) => l.type)).toEqual(['reading', 'video', 'quiz'])
    expect(mock.calls.filter((c) => c.name === 'request_course_publication')).toHaveLength(3)
  })
}
