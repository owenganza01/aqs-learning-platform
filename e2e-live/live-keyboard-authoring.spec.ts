import { expect, test, type Locator, type Page } from '@playwright/test'
import { mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

/*
 * WP-4 acceptance: with the keyboard alone, at desktop and phone width, an empty draft becomes a course
 * with a reading, a video and a quiz, and reaches "Awaiting approval". Nothing here clicks or moves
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
  await page.goto(`/o/abc/teach/courses/${ID}?tab=review`)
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

/** Shift+Tab back to a control. */
async function tabBack(page: Page, target: Locator) {
  for (let i = 0; i < 60; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return
    await page.keyboard.press('Shift+Tab')
  }
  throw new Error(`not reachable with Shift+Tab: ${String(target)}`)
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
  expect(await target.evaluate((el) => {
    const box = getComputedStyle(el.closest('label')!)
    return box.boxShadow !== 'none' || box.outlineStyle !== 'none'
  }), 'the focused box has a visible outline').toBe(true)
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

    const save = page.getByRole('group', { name: 'Save changes' })
    const dialog = page.getByRole('dialog')
    const phone = width < 768

    // Proposing too early is refused in a full sentence, without the reference code the database adds.
    await press(page, page.getByRole('button', { name: 'Propose for approval' }))
    await expect(page.getByRole('alert')).toHaveText('A course needs at least one lesson')

    // A reading. Each step puts the focus in the next one.
    await press(page, page.getByRole('button', { name: 'Add a lesson' }))
    await expect(page.getByLabel('Module title')).toBeFocused()
    await page.keyboard.type('Week one')
    await page.keyboard.press('Enter')
    const lessonDialog = async (title: string, downs: number) => {
      await expect(dialog.getByRole('radio', { name: 'Reading' })).toBeFocused()
      for (let i = 0; i < downs; i += 1) await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Tab')
      await expect(dialog.getByLabel('Lesson title')).toBeFocused()
      await page.keyboard.type(title)
      await page.keyboard.press('Enter')
      await expect(dialog).toHaveCount(0)
      await expect(editor.getByLabel('Lesson title')).toHaveValue(title)
    }
    await lessonDialog('Fire exits', 0)
    await expect(editor.getByLabel('Lesson text')).toBeFocused()
    await page.keyboard.type('Walk, do not run.')
    await press(page, save.getByRole('button', { name: 'Save lesson' }))
    // The buttons leave with the last change; the focus goes to the message that says so.
    await expect(save.getByRole('status')).toHaveText('Lesson saved.')
    await expect(save.getByRole('status')).toBeFocused()

    // A video with its captions. On a phone the outline is one step back from the lesson.
    const add = async (title: string, downs: number) => {
      if (phone) await press(page, editor.getByRole('button', { name: 'Outline' }))
      await press(page, outline.getByRole('button', { name: 'Add lesson to Week one' }))
      await lessonDialog(title, downs)
    }
    await add('Using an extinguisher', 1)
    await choose(page, editor.getByLabel(/^Upload a video file/), { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('zz') })
    await expect(editor.getByText('A video is attached.')).toBeVisible()
    await type(page, editor.getByLabel('Caption language'), 'en')
    await choose(page, editor.getByLabel(/^Upload the caption file/), { name: 'clip.vtt', mimeType: 'text/vtt', buffer: Buffer.from('WEBVTT\n\n00:00.000 --> 00:02.000\nPull the pin.\n') })
    await expect(editor.getByRole('status').filter({ hasText: 'Captions uploaded. An Organization Admin must confirm them.' })).toBeFocused()
    await expect(page.getByRole('region', { name: 'About this lesson' })).toContainText('An Organization Admin must confirm the captions.')

    // Proposing now is refused in words a person can act on.
    await openTab(page, /^Content/, 'End')
    await press(page, page.getByRole('button', { name: 'Propose for approval' }))
    await expect(page.getByRole('alert')).toHaveText('The captions of the lesson "Using an extinguisher" must be confirmed by an Organization Admin after the latest upload')
    s.captions = 'confirmed' // an Organization Admin's own step
    await openTab(page, /^Review and publish/, 'Home')

    // A quiz, in its lesson.
    await add('Final check', 2)
    await expect(editor.getByRole('heading', { name: 'Questions' })).toBeFocused()
    await press(page, editor.getByRole('button', { name: 'Add a question' }))
    await expect(editor.getByLabel('Question', { exact: true })).toBeFocused()
    await page.keyboard.type('What comes first?')
    // A new question already has two answers to fill in.
    await tabTo(page, editor.getByRole('radio', { name: 'Answer A is correct' }))
    await page.keyboard.press('Space')
    await type(page, editor.getByLabel('Answer A', { exact: true }), 'Pull the pin')
    await page.keyboard.press('Enter')
    await expect(editor.getByLabel('Answer B', { exact: true })).toBeFocused()
    await page.keyboard.type('Squeeze')
    await page.keyboard.press('Control+s')
    await expect(save.getByRole('status')).toHaveText('Question 1 saved.')
    expect(s.quiz?.questions.map((q) => [q.prompt, ...q.options.map((o) => `${o.label}:${o.correct}`)])).toEqual([['What comes first?', 'Pull the pin:true', 'Squeeze:false']])

    // Propose it.
    await tabBack(page, page.getByRole('tab', { name: /^Content/ }))
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await expect(page.getByText('Nothing is missing.')).toBeVisible()
    await press(page, page.getByRole('button', { name: 'Propose for approval' }))
    await expect(page.getByRole('heading', { name: 'Waiting for a decision' })).toBeVisible()
    expect(await page.evaluate(() => document.activeElement?.textContent), 'focus moves to the result').toContain('Proposed. Another approver decides.')
    expect(lessonsOf(s).map((l) => l.type)).toEqual(['reading', 'video', 'quiz'])
    expect(mock.calls.filter((c) => c.name === 'request_course_publication')).toHaveLength(3)
  })
}
