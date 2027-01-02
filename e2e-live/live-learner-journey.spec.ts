import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn, type Mock } from './mock-supabase.js'

/*
 * WP-5: from first sign-in to certificate. A quiz never costs an attempt by surprise, and no point of
 * the course is a dead end while lessons are unfinished.
 */

const READING = COURSE.course_modules[0].lessons[0]
const QUIZ_LESSON = COURSE.course_modules[0].lessons[1]
const LESSON = `/learn/courses/${COURSE.id}/lessons/${READING.id}`
const QUIZ = `/learn/courses/${COURSE.id}/quizzes/${QUIZ_LESSON.id}`
const COMPLETE = `/learn/courses/${COURSE.id}/complete`

const RIGHT = ['a1', 'b1']
function state(changes = {}) {
  return { enrolled: true, courseStatus: 'published', done: [] as string[], retake: false, attempts: [] as number[], certificate: null as string | null, down: false, files: [] as unknown[], ...changes }
}
type State = ReturnType<typeof state>

async function setup(page: Page, s: State, path: string) {
  const completed = () => s.done.length === 2
  const enrolment = () => ({ id: 'en1', course_id: COURSE.id, status: completed() ? 'completed' : 'active', source: 'assigned', enrolled_at: '2026-10-20T00:00:00Z', due_at: null, completed_at: completed() ? '2026-10-27T00:00:00Z' : null })
  const option = (id: string, label: string, position: number) => ({ id, label, position })
  await signIn(page)
  const mock = await mockSupabase(page, {
    tables: {
      ...sessionTables(),
      courses: () => (s.down ? { status: 400, json: { message: 'down' } } : { json: [{ ...COURSE, status: s.courseStatus }] }),
      course_instructor_names: () => ({ json: [] }),
      enrollments: () => ({ json: s.enrolled ? [enrolment()] : [] }),
      lesson_progress: () => ({ json: s.done.map((id) => ({ course_id: COURSE.id, lesson_id: id })) }),
      lesson_contents: () => ({ json: [{ lesson_id: READING.id, body: 'Know your exits.', video_path: null, youtube_id: null }] }),
      lesson_resources: () => ({ json: s.files }),
      quizzes: () => ({ json: [{
        id: 'q1', lesson_id: QUIZ_LESSON.id, pass_mark: 70, max_attempts: 3, retake_after_pass: s.retake, reveal_policy: 'after_final_attempt',
        quiz_questions: [
          { id: 'qa', prompt: 'Where do you meet?', type: 'single', position: 0, quiz_options: [option('a1', 'Assembly point', 0), option('a2', 'Lift', 1)] },
          { id: 'qb', prompt: 'Who do you call?', type: 'single', position: 1, quiz_options: [option('b1', 'Fire service', 0), option('b2', 'Nobody', 1)] },
        ],
      }] }),
    },
    rpc: {
      enrol_in_course: () => { s.enrolled = true; return { json: 'en1' } },
      complete_lesson: () => { s.done.push(READING.id); return { json: null } },
      my_certificates: () => ({ json: s.certificate && completed() ? [{ id: 'c1', code: 'AQS-1', course_id: COURSE.id, course_title: COURSE.title, organization_name: 'ABC', completed_at: '2026-10-27T00:00:00Z', status: s.certificate }] : [] }),
      my_enrolled_course_titles: () => ({ json: [] }),
      my_quiz_status: () => {
        const passed = s.attempts.some((n) => n >= 70)
        const left = passed && !s.retake ? 0 : 3 - s.attempts.length
        return { json: [{ attempts_used: s.attempts.length, attempts_left: left, best_score: s.attempts.length ? Math.max(...s.attempts) : null, passed, answers_revealed: left === 0 }] }
      },
      submit_quiz_attempt: ({ body }) => {
        const chosen = (body as { p_option_ids: string[] }).p_option_ids
        const score = RIGHT.filter((id) => chosen.includes(id)).length * 50
        s.attempts.push(score)
        if (score >= 70 && !s.done.includes(QUIZ_LESSON.id)) s.done.push(QUIZ_LESSON.id)
        return { json: { attempt_id: `t${s.attempts.length}`, attempt_number: s.attempts.length, score, passed: score >= 70, replay: false } }
      },
    },
  })
  await page.goto(path)
  return mock
}

// Redesign of the learner pages (27 December 2026): a quiz opens with what to expect, and ends with a page to
// check every answer before one attempt is used.
const begin = (page: Page) => page.getByRole('button', { name: 'Start quiz' }).click()
const answer = (page: Page, text: string) => page.getByText(text, { exact: true }).click()
async function answerAll(page: Page, second = 'Fire service') {
  await answer(page, 'Assembly point')
  await page.getByRole('button', { name: 'Next' }).click()
  await answer(page, second)
  await page.getByRole('button', { name: 'Check your answers' }).click()
  await page.getByRole('button', { name: 'Submit answers' }).click()
}

test('a new learner goes from the course page to the certificate', async ({ page }) => {
  await setup(page, state({ enrolled: false, certificate: 'generated' }), `/courses/${COURSE.id}`)
  await page.getByRole('button', { name: 'Enroll' }).click()
  await page.getByRole('link', { name: 'Start course' }).click()
  await page.getByRole('button', { name: 'Mark as done' }).click()
  await page.getByRole('link', { name: 'Go to quiz' }).click()
  await begin(page)
  await answerAll(page)
  await expect(page.getByRole('heading', { name: 'You passed', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Finish course' }).click()
  await expect(page).toHaveURL(COMPLETE)
  await expect(page.getByText('Congratulations!')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download certificate' })).toBeVisible()
})

// Found on staging, 26 December 2026: someone who answered everything learned of the limit only from the result.
test('the pass mark and the attempts left are shown before the first answer', async ({ page }) => {
  await setup(page, state(), QUIZ)
  await expect(page.getByRole('heading', { level: 1, name: QUIZ_LESSON.title })).toBeVisible()
  const terms = page.getByRole('main').locator('dl')
  await expect(terms.getByRole('term')).toHaveText(['Questions', 'To pass', 'Attempts left'])
  await expect(terms.getByRole('definition')).toHaveText(['2', '70%', '3 of 3'])
  await expect(page.getByText('You see the correct answers once you pass or use your last attempt.')).toBeVisible()
  await expect(page.getByText('Where do you meet?')).toHaveCount(0)
})

test('before a second try, the result and the check page say what is left', async ({ page }) => {
  await setup(page, state({ attempts: [50] }), QUIZ)
  await expect(page.getByText('You scored 50%. You need 70% to pass. You have 2 attempts left.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Worth another look first' }).getByRole('link', { name: READING.title })).toHaveAttribute('href', LESSON)
  await page.getByRole('button', { name: 'Try again' }).click()
  await answer(page, 'Assembly point')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Check your answers' }).click()
  await expect(page.getByText('Submitting uses 1 of your 2 attempts.')).toBeVisible()
})

test('unanswered questions are pointed out before an attempt is used', async ({ page }) => {
  const s = state()
  const mock = await setup(page, s, QUIZ)
  await begin(page)
  await page.getByRole('button', { name: 'Next' }).click()
  await answer(page, 'Fire service')
  await page.getByRole('button', { name: 'Check your answers' }).click()
  await expect(page.getByText('1 question has no answer, and would count as wrong.')).toBeVisible()
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: 'Where do you meet?' })).toContainText('Not answered')
  await page.getByRole('button', { name: 'Submit answers' }).click()
  const dialog = page.getByRole('dialog', { name: 'Submit with 1 unanswered question?' })
  await expect(dialog).toContainText('3 left')
  await dialog.getByRole('button', { name: 'Go to the question' }).click()
  await expect(page.getByText('Where do you meet?')).toBeVisible()
  expect(mock.calls.some((c) => c.name === 'submit_quiz_attempt')).toBe(false)
  await page.getByRole('button', { name: 'Back to your answers' }).click()
  await page.getByRole('button', { name: 'Change question 2' }).click()
  await expect(page.getByRole('radio', { name: 'Fire service' })).toBeChecked()
  await page.getByRole('button', { name: 'Back to your answers' }).click()
  await page.getByRole('button', { name: 'Submit answers' }).click()
  await dialog.getByRole('button', { name: 'Submit anyway' }).click()
  await expect(page.getByRole('heading', { name: 'Not passed' })).toBeVisible()
  expect(s.attempts).toEqual([50])
})

/* Issue 67: the reply to the first submit is lost, although the database has the answers (D19 counts those). */
const MAYBE = "We couldn't confirm that your answers arrived. Submit again to see your result. This doesn't use another attempt. If they did arrive, changes you make now don't count."
const FIRST_COUNTS = "This result is for the first answers that reached us. Changes you made after that don't count."
const loseReplies = (mock: Mock, lose: number) => {
  const real = mock.rpc.submit_quiz_attempt
  let first: Record<string, unknown> | null = null
  mock.rpc.submit_quiz_attempt = (request) => {
    const replay = first !== null
    first ??= (real(request) as { json: Record<string, unknown> }).json
    return lose-- > 0 ? { status: 504, json: { message: 'timeout' } } : { json: { ...first, replay } }
  }
}

test('after a lost reply, the learner is told before and after that the first answers count', async ({ page }) => {
  const s = state({ attempts: [0] })
  const mock = await setup(page, s, QUIZ)
  loseReplies(mock, 1)
  await page.getByRole('button', { name: 'Try again' }).click()
  await answerAll(page, 'Nobody')
  const alert = page.getByRole('main').getByRole('alert')
  await expect(alert).toHaveText(MAYBE)
  // Directly above the buttons, where the person is.
  const [above, below] = [await alert.boundingBox(), await page.getByRole('button', { name: 'Submit answers' }).boundingBox()]
  expect(below!.y - (above!.y + above!.height)).toBeGreaterThanOrEqual(0)
  expect(below!.y - (above!.y + above!.height)).toBeLessThanOrEqual(24)
  await expect(page.getByText(/You haven't submitted yet/)).toHaveCount(0)
  await expect(page.getByText(/Submitting uses/)).toHaveCount(0)
  await expect(page.getByText("You can't change your answers afterwards.")).toBeVisible()

  const leave = page.getByRole('dialog', { name: 'Leave this quiz?' })
  await page.getByRole('link', { name: 'Back to course' }).click()
  await expect(leave).toContainText("We couldn't confirm that your answers arrived. If you leave now, you can't send them again.")
  await expect(leave).not.toContainText("doesn't use an attempt")
  await leave.getByRole('button', { name: 'Stay' }).click()

  await page.getByRole('button', { name: 'Change question 2' }).click()
  await answer(page, 'Fire service')
  await page.getByRole('button', { name: 'Back to your answers' }).click()
  await expect(alert).toHaveText(MAYBE)
  await page.getByRole('button', { name: 'Submit answers' }).click()
  await expect(page.getByText('You scored 50%.')).toBeVisible()
  await expect(page.getByText(FIRST_COUNTS)).toBeVisible()
  await expect(alert).toHaveCount(0)

  // A new attempt starts without either message.
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText(FIRST_COUNTS)).toHaveCount(0)
  await answer(page, 'Assembly point')
  await page.getByRole('link', { name: 'Back to course' }).click()
  await expect(leave).toContainText("Leaving doesn't use an attempt.")
})

test('after a lost reply, the question about unanswered questions says nothing of using an attempt', async ({ page }) => {
  const s = state()
  const mock = await setup(page, s, QUIZ)
  loseReplies(mock, 1)
  await begin(page)
  await page.getByRole('button', { name: 'Next' }).click()
  await answer(page, 'Fire service')
  await page.getByRole('button', { name: 'Check your answers' }).click()
  const submit = page.getByRole('button', { name: 'Submit answers' })
  const dialog = page.getByRole('dialog', { name: 'Submit with 1 unanswered question?' })
  await submit.click()
  await expect(dialog).toContainText('Unanswered questions count as wrong, and submitting uses one of your attempts (3 left).')
  await dialog.getByRole('button', { name: 'Submit anyway' }).click()
  await expect(page.getByRole('main').getByRole('alert')).toHaveText(MAYBE)
  await submit.click()
  await expect(dialog).toContainText('Unanswered questions count as wrong.')
  await expect(dialog).not.toContainText('attempt')
  await dialog.getByRole('button', { name: 'Submit anyway' }).click()
  await expect(page.getByText('You scored 50%.')).toBeVisible()
})

test('the note about the first answers stays after the review', async ({ page }) => {
  const s = state({ attempts: [0, 0] })
  const mock = await setup(page, s, QUIZ)
  loseReplies(mock, 1)
  mock.rpc.quiz_review = () => ({ json: [] })
  mock.tables.quiz_attempts = () => ({ json: [] })
  await page.getByRole('button', { name: 'Try again' }).click()
  await answerAll(page, 'Nobody')
  await expect(page.getByRole('main').getByRole('alert')).toHaveText(MAYBE)
  await page.getByRole('button', { name: 'Change question 2' }).click()
  await answer(page, 'Fire service')
  await page.getByRole('button', { name: 'Back to your answers' }).click()
  await page.getByRole('button', { name: 'Submit answers' }).click()
  await expect(page.getByText(FIRST_COUNTS)).toBeVisible()
  await page.getByRole('button', { name: 'Review answers' }).click()
  await expect(page.getByRole('heading', { name: 'Review your answers' })).toBeVisible()
  await page.getByRole('button', { name: 'Back to result' }).click()
  await expect(page.getByText(FIRST_COUNTS)).toBeVisible()
})

test('the same answers sent again after a lost reply need no note', async ({ page }) => {
  const s = state()
  const mock = await setup(page, s, QUIZ)
  loseReplies(mock, 2)
  await begin(page)
  await answerAll(page)
  const alert = page.getByRole('main').getByRole('alert')
  await expect(alert).toHaveText(MAYBE)
  await page.getByRole('button', { name: 'Submit answers' }).click()
  await expect(alert).toHaveText(MAYBE)
  await page.getByRole('button', { name: 'Submit answers' }).click()
  await expect(page.getByRole('heading', { name: 'You passed', exact: true })).toBeVisible()
  await expect(page.getByText(FIRST_COUNTS)).toHaveCount(0)
})

test('an ordinary refusal keeps its own message, also above the buttons', async ({ page }) => {
  const mock = await setup(page, state(), QUIZ)
  mock.rpc.submit_quiz_attempt = () => ({ status: 400, json: { code: 'P0001', message: 'AQS: this course is archived' } })
  await begin(page)
  await answerAll(page)
  const alert = page.getByRole('main').getByRole('alert')
  await expect(alert).toContainText('Your answers are kept; you can submit again.')
  const [above, below] = [await alert.boundingBox(), await page.getByRole('button', { name: 'Submit answers' }).boundingBox()]
  expect(below!.y - (above!.y + above!.height)).toBeGreaterThanOrEqual(0)
  expect(below!.y - (above!.y + above!.height)).toBeLessThanOrEqual(24)
  await expect(page.getByText(/You haven't submitted yet/)).toBeVisible()
})

test('leaving a quiz with answers chosen asks first; without any, or after submitting, it does not', async ({ page }) => {
  await setup(page, state(), QUIZ)
  const dialog = page.getByRole('dialog', { name: 'Leave this quiz?' })
  await begin(page)
  await answer(page, 'Assembly point')
  await page.getByRole('link', { name: 'Back to course' }).click()
  await dialog.getByRole('button', { name: 'Stay' }).click()
  await expect(page.getByRole('radio', { name: 'Assembly point' })).toBeChecked()
  await page.getByRole('link', { name: 'Back to course' }).click()
  await dialog.getByRole('button', { name: 'Leave quiz' }).click()
  await expect(page).toHaveURL(`/courses/${COURSE.id}`)
  await page.goto(QUIZ)
  await begin(page)
  await expect(page.getByText('Where do you meet?')).toBeVisible()
  await page.getByRole('link', { name: 'Back to course' }).click()
  await expect(page).toHaveURL(`/courses/${COURSE.id}`)
  await page.goto(QUIZ)
  await begin(page)
  await answerAll(page, 'Nobody')
  await expect(page.getByRole('heading', { name: 'Not passed' })).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'Back to course' }).click()
  await expect(page).toHaveURL(`/courses/${COURSE.id}`)
})

test('passing the final quiz first leads to the lesson still to finish', async ({ page }) => {
  await setup(page, state(), QUIZ)
  await begin(page)
  await answerAll(page)
  await expect(page.getByText('You still have other lessons to finish in this course.')).toBeVisible()
  await page.getByRole('link', { name: `Continue with ${READING.title}` }).click()
  await expect(page).toHaveURL(LESSON)
})

test('the completion page of an unfinished course says what is left and leads there', async ({ page }) => {
  await setup(page, state({ attempts: [100], done: [QUIZ_LESSON.id] }), COMPLETE)
  await expect(page.getByText('You have 1 lesson left to finish.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Still to finish' }).getByRole('link')).toHaveText([READING.title])
  await page.getByRole('link', { name: `Continue with ${READING.title}` }).click()
  await expect(page).toHaveURL(LESSON)
})

test('the last lesson leads to an earlier unfinished one', async ({ page }) => {
  const reversed = COURSE.course_modules[0].lessons
  const positions = reversed.map((l) => l.position)
  reversed[0].position = 1
  reversed[1].position = 0
  try {
    await setup(page, state(), LESSON)
    await expect(page.getByRole('link', { name: 'Next unfinished lesson' })).toHaveAttribute('href', QUIZ)
  } finally {
    reversed.forEach((l, i) => { l.position = positions[i] })
  }
})

/* Issue 70: the last lesson to be finished is not always the last in order. */
const QUIZ_FIRST = { ...COURSE, course_modules: [{ ...COURSE.course_modules[0], lessons: [{ ...QUIZ_LESSON, position: 0 }, { ...READING, position: 1 }] }] }

test('marking the last unfinished lesson as done offers to finish the course; looking back later does not', async ({ page }) => {
  await setup(page, state({ attempts: [100], done: [QUIZ_LESSON.id] }), LESSON)
  await page.getByRole('button', { name: 'Mark as done' }).click()
  await expect(page.getByRole('link', { name: 'Finish course' })).toHaveAttribute('href', COMPLETE)
  await expect(page.getByRole('link', { name: 'Go to quiz' })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('link', { name: 'Go to quiz' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Finish course' })).toHaveCount(0)
})

test('passing a quiz that is not the last in order, but the last to finish, offers to finish the course', async ({ page }) => {
  const mock = await setup(page, state({ done: [READING.id] }), COMPLETE)
  mock.tables.courses = () => ({ json: [QUIZ_FIRST] })
  await page.goto(QUIZ)
  await begin(page)
  await answerAll(page)
  await expect(page.getByText('You have now finished every lesson in this course.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Finish course' })).toHaveAttribute('href', COMPLETE)
  await expect(page.getByRole('link', { name: 'Next lesson' })).toHaveCount(0)
  // Looking back later, the quiz leads on as before.
  await page.reload()
  await expect(page.getByRole('link', { name: 'Next lesson' })).toHaveAttribute('href', LESSON)
  await expect(page.getByText('You have now finished every lesson in this course.')).toHaveCount(0)
})

/* Issue 68: with no quiz attempts left, every page says so and none leads back into the quiz as if it could be taken. */
const OTHER_QUIZ = { ...QUIZ_LESSON, id: '00000000-0000-4000-8000-0000000000e5', title: 'Fire safety quiz' }
const courseOf = (...lessons: Array<typeof READING>) => ({ ...COURSE, course_modules: [{ ...COURSE.course_modules[0], lessons: lessons.map((l, position) => ({ ...l, position })) }] })
const FAILED = [0, 0, 50]
const ASK_ORGANIZATION = 'Ask your organization administrator what you can do next.'

/** The journey's learner, with the attempts at `quiz` readable and the given course. */
async function withAttempts(page: Page, s: State, path: string, { course = COURSE, source = 'assigned', quiz = QUIZ_LESSON.id } = {}) {
  const mock = await setup(page, s, '/help')
  mock.tables.quiz_attempts = () => ({ json: (quiz === QUIZ_LESSON.id ? s.attempts : FAILED).map((score) => ({ passed: score >= 70, quizzes: { lesson_id: quiz, max_attempts: 3 } })) })
  mock.tables.courses = () => ({ json: [{ ...course, status: s.courseStatus }] })
  const enrolments = mock.tables.enrollments
  mock.tables.enrollments = (request) => ({ json: (enrolments(request)!.json as object[]).map((row) => ({ ...row, source })) })
  await page.goto(path)
  return mock
}
const blue = 'rgb(29, 78, 216)'
/** Asked once with the enrollments (development draws every page twice), and never again. */
const askedOnce = (mock: Mock) => {
  const times = (name: string) => mock.calls.filter((c) => c.name === name).length
  expect(times('quiz_attempts')).toBeGreaterThan(0)
  expect(times('quiz_attempts')).toBe(times('enrollments'))
}

for (const path of ['/learn', '/my-courses'])
  test(`no attempts left: ${path} says so and leads to the result`, async ({ page }) => {
    const mock = await withAttempts(page, state({ attempts: FAILED, done: [READING.id] }), path)
    const row = page.getByRole('row', { name: new RegExp(COURSE.title) })
    await expect(row).toContainText('2 lessons · No quiz attempts left')
    await expect(row.getByRole('link', { name: `See result ${COURSE.title}` })).toHaveAttribute('href', QUIZ)
    await expect(page.getByRole('link', { name: /^Continue/ })).toHaveCount(0)
    if (path === '/learn') {
      await expect(page.getByText('You have no courses to finish right now.')).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Continue learning' })).toHaveCount(0)
    }
    askedOnce(mock)
  })

test('no attempts left: Home leads to another course that can be continued', async ({ page }) => {
  const mock = await withAttempts(page, state({ attempts: FAILED, done: [READING.id] }), '/help')
  const other = { ...COURSE, id: '00000000-0000-4000-8000-0000000000c2', title: 'Working at height', course_modules: [{ ...COURSE.course_modules[0], id: 'm9', lessons: [{ ...READING, id: '00000000-0000-4000-8000-0000000000e9' }] }] }
  const [courses, enrolments] = [mock.tables.courses, mock.tables.enrollments]
  mock.tables.courses = (request) => ({ json: [...(courses(request)!.json as object[]), other] })
  mock.tables.enrollments = (request) => {
    const rows = enrolments(request)!.json as object[]
    return { json: [...rows, { ...rows[0], id: 'en2', course_id: other.id }] }
  }
  await page.goto('/learn')
  await expect(page.getByText('You have 1 course to finish.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Start learning' }).getByRole('heading', { level: 3 })).toHaveText(other.title)
  await expect(page.getByRole('row', { name: new RegExp(COURSE.title) })).toContainText('No quiz attempts left')
})

test('no attempts left: the course page names the quiz and whom to ask', async ({ page }) => {
  await withAttempts(page, state({ attempts: FAILED, done: [READING.id] }), `/courses/${COURSE.id}`)
  const band = page.getByRole('region', { name: 'Your progress' })
  await expect(band).toContainText('No attempts left')
  await expect(band.getByRole('heading', { level: 2 })).toHaveText(QUIZ_LESSON.title)
  await expect(band).toContainText(`You have used all your attempts. ${ASK_ORGANIZATION} You finished 1 of 2 lessons.`)
  await expect(band.getByRole('progressbar')).toHaveCount(0)
  await expect(band.getByRole('link', { name: 'See result' })).toHaveAttribute('href', QUIZ)
  await expect(page.getByText('Every lesson is done')).toHaveCount(0)
})

test('no attempts left: someone who enrolled themselves is sent to AQS', async ({ page }) => {
  await withAttempts(page, state({ attempts: FAILED, done: [READING.id] }), `/courses/${COURSE.id}`, { source: 'self' })
  const text = 'You have used all your attempts. Contact AQS if you need help.'
  const contact = page.getByRole('main').getByRole('link', { name: 'Contact AQS' })
  await expect(page.getByRole('region', { name: 'Your progress' })).toContainText(`${text} You finished 1 of 2 lessons.`)
  await expect(contact).toHaveAttribute('href', '/contact')
  await page.goto(QUIZ)
  await expect(page.getByText(text)).toBeVisible()
  await expect(contact).toHaveAttribute('href', '/contact')
  await page.goto(COMPLETE)
  await expect(page.getByText(`You have no attempts left for ${QUIZ_LESSON.title}. Contact AQS if you need help.`)).toBeVisible()
  await expect(contact).toHaveAttribute('href', '/contact')
})

test('no attempts left: the lesson before the quiz leads to its result, the last lesson back to the course', async ({ page }) => {
  const s = state({ attempts: FAILED, done: [READING.id] })
  const mock = await withAttempts(page, s, LESSON)
  const result = page.getByRole('link', { name: 'See result' })
  await expect(result).toHaveAttribute('href', QUIZ)
  await expect(result).toHaveCSS('background-color', blue)
  await expect(page.getByRole('link', { name: 'Go to quiz' })).toHaveCount(0)

  s.done = []
  mock.tables.courses = () => ({ json: [QUIZ_FIRST] })
  await page.goto(LESSON)
  const back = page.getByRole('region', { name: 'Page actions' }).getByRole('link', { name: 'Back to course' })
  await expect(back).toHaveAttribute('href', `/courses/${COURSE.id}`)
  await expect(back).not.toHaveCSS('background-color', blue)
  await page.getByRole('button', { name: 'Mark as done' }).click()
  await expect(back).toHaveCSS('background-color', blue)
  await expect(page.getByRole('button', { name: 'Next lesson' })).toHaveCount(0)
})

test('no attempts left: the quiz result says whom to ask', async ({ page }) => {
  await withAttempts(page, state({ attempts: FAILED, done: [READING.id] }), QUIZ)
  await expect(page.getByText(`You have used all your attempts. ${ASK_ORGANIZATION}`)).toBeVisible()
  await expect(page.getByText(/Contact your instructor/)).toHaveCount(0)
})

test('no attempts left for one quiz: passing another does not promise the end of the course', async ({ page }) => {
  await withAttempts(page, state(), QUIZ, { course: courseOf(OTHER_QUIZ, QUIZ_LESSON), quiz: OTHER_QUIZ.id })
  await begin(page)
  await answerAll(page)
  await expect(page.getByRole('heading', { name: 'You passed', exact: true })).toBeVisible()
  await expect(page.getByText(`This course isn't complete yet. You have no attempts left for ${OTHER_QUIZ.title}.`)).toBeVisible()
  const back = page.getByRole('main').getByRole('link', { name: 'Back to course' })
  await expect(back).toHaveAttribute('href', `/courses/${COURSE.id}`)
  await expect(back).toHaveCSS('background-color', blue)
  await expect(page.getByRole('link', { name: /Continue with|Finish course|Next lesson/ })).toHaveCount(0)
})

test('no attempts left: the completion page says so, with the list and the way back', async ({ page }) => {
  await withAttempts(page, state({ attempts: FAILED, done: [READING.id] }), COMPLETE)
  await expect(page.getByText(`This course isn't complete yet. You have no attempts left for ${QUIZ_LESSON.title}. ${ASK_ORGANIZATION}`)).toBeVisible()
  await expect(page.getByRole('progressbar')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Still to finish' }).getByRole('listitem')).toHaveText([`${QUIZ_LESSON.title}Quiz · No attempts left`])
  await expect(page.getByRole('main').getByRole('link', { name: 'Back to the course' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Continue with/ })).toHaveCount(0)
})

test('while another lesson is open, a used-up quiz is passed over and the course stays "Continue"', async ({ page }) => {
  const last = { ...READING, id: '00000000-0000-4000-8000-0000000000e6', title: 'After the quiz' }
  const LAST = `/learn/courses/${COURSE.id}/lessons/${last.id}`
  await withAttempts(page, state({ attempts: FAILED, done: [READING.id] }), '/learn', { course: courseOf(READING, QUIZ_LESSON, last) })
  await expect(page.getByText('You have 1 course to finish.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Continue', exact: true })).toHaveAttribute('href', LAST)
  await page.goto('/my-courses')
  await expect(page.getByRole('link', { name: `Continue ${COURSE.title}` })).toHaveAttribute('href', LAST)
  await expect(page.getByText(/No quiz attempts left/)).toHaveCount(0)
  await page.goto(`/courses/${COURSE.id}`)
  await expect(page.getByRole('link', { name: 'Continue course' })).toHaveAttribute('href', LAST)
  await page.goto(COMPLETE)
  await expect(page.getByRole('link', { name: `Continue with ${last.title}` })).toHaveAttribute('href', LAST)
  await page.goto(LESSON)
  await expect(page.getByRole('link', { name: 'Next unfinished lesson' })).toHaveAttribute('href', LAST)
  await expect(page.getByRole('link', { name: 'See result' })).toHaveCount(0)
})

test('a passed quiz is not "no attempts left", and an archived course stays as it is', async ({ page }) => {
  const s = state({ attempts: [0, 0, 100], done: [READING.id] })
  await withAttempts(page, s, '/learn')
  await expect(page.getByRole('link', { name: 'Continue', exact: true })).toHaveAttribute('href', QUIZ)
  s.attempts = FAILED
  s.courseStatus = 'archived'
  await page.goto('/my-courses')
  await expect(page.getByRole('link', { name: `View ${COURSE.title}` })).toBeVisible()
  await expect(page.getByText(/No quiz attempts left/)).toHaveCount(0)
  await page.goto(LESSON)
  await expect(page.getByRole('link', { name: 'Go to quiz' })).toBeVisible()
})

test('when the attempts cannot be read, the pages are as before and are not held up', async ({ page }) => {
  const mock = await withAttempts(page, state({ attempts: FAILED, done: [READING.id] }), '/help')
  mock.tables.quiz_attempts = () => ({ status: 503, json: { message: 'down' } })
  await page.goto('/learn')
  await expect(page.getByRole('link', { name: 'Continue', exact: true })).toHaveAttribute('href', QUIZ)
  askedOnce(mock) // A second try would keep Home waiting.
  await page.goto(`/courses/${COURSE.id}`)
  await expect(page.getByRole('link', { name: 'Continue course' })).toHaveAttribute('href', QUIZ)
  await page.goto(LESSON)
  await expect(page.getByRole('link', { name: 'Go to quiz' })).toBeVisible()
  await page.goto(COMPLETE)
  await expect(page.getByRole('link', { name: `Continue with ${QUIZ_LESSON.title}` })).toBeVisible()
  await page.goto(QUIZ)
  await expect(page.getByRole('heading', { name: 'Not passed', exact: true })).toBeVisible()
})

test('failing a retake after passing still lets the learner continue', async ({ page }) => {
  await setup(page, state({ retake: true, attempts: [100], done: [READING.id, QUIZ_LESSON.id] }), QUIZ)
  await page.getByRole('button', { name: 'Try again' }).click()
  await answerAll(page, 'Nobody')
  await expect(page.getByText('You passed this quiz earlier, so it still counts as completed.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Finish course' })).toHaveAttribute('href', COMPLETE)
})

test('an archived course does not offer a quiz that would be refused', async ({ page }) => {
  await setup(page, state({ courseStatus: 'archived' }), QUIZ)
  await expect(page.getByText('Its quizzes can no longer be taken.')).toBeVisible()
  await expect(page.getByRole('button', { name: /Start quiz|Submit answers/ })).toHaveCount(0)
})

test('a failed refresh after submitting keeps the result on screen', async ({ page }) => {
  const s = state()
  await setup(page, s, QUIZ)
  await begin(page)
  await expect(page.getByText('Where do you meet?')).toBeVisible()
  s.down = true
  await answerAll(page)
  await expect(page.getByText(/couldn.t refresh/i)).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('heading', { name: 'You passed', exact: true })).toBeVisible()
})

test('the link to a certificate being prepared reads as part of its sentence', async ({ page }) => {
  await setup(page, state({ done: [READING.id, QUIZ_LESSON.id], certificate: 'pending' }), COMPLETE)
  const link = page.getByText(/being prepared/).getByRole('link', { name: 'Certificates' })
  await expect(link).toHaveAttribute('href', '/certificates/c1')
  // Found on staging, 26 December 2026: button padding left a gap before the full stop.
  expect(await link.evaluate((a) => parseFloat(getComputedStyle(a).paddingRight))).toBe(0)
})

test('a certificate that could not be created is not called "being prepared"', async ({ page }) => {
  await setup(page, state({ certificate: 'failed', done: [READING.id, QUIZ_LESSON.id] }), COMPLETE)
  // Nobody is messaged when a certificate fails, so the page must not say so.
  await expect(page.getByText('Your certificate could not be created. Ask your organization admin for help.')).toBeVisible()
  await expect(page.getByText(/being prepared/)).toHaveCount(0)
})

test('a file the server refuses says why; any other failure asks to try again', async ({ page }) => {
  await setup(page, state({ files: [{ id: 'r1', file_name: 'zz-map.pdf', content_type: 'application/pdf', size_bytes: 2048, downloadable: true }] }), LESSON)
  const reason = "This file can't be opened because its content doesn't match its type. Ask the course's instructor to replace it."
  let refuse = true
  await page.route('**/functions/v1/media-url', (route) => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    return refuse
      ? route.fulfill({ status: 409, headers, json: { error: { kind: 'rule', message: reason } } })
      : route.fulfill({ status: 503, headers, json: { error: { kind: 'unavailable', message: 'x' } } })
  })
  const download = page.getByRole('button', { name: 'Download zz-map.pdf' }).first()
  await download.click()
  await expect(page.getByText(reason)).toBeVisible()
  refuse = false
  await download.click()
  await expect(page.getByText('The file could not be downloaded. Please try again.')).toBeVisible()
  await expect(page.getByText(reason)).toHaveCount(0)
})

/* Issue 69: the second press of a double click belongs to the question it was made on, not to the next one. */
test.describe('a double press in the quiz', () => {
  test.use({ hasTouch: true })
  const options = (id: string, count: number) => Array.from({ length: count }, (_, i) => ({ id: `${id}-${i}`, label: `Answer ${i + 1} of ${id}`, position: i }))
  const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })
  const next = (page: Page) => page.getByRole('button', { name: 'Next' })
  /** A short first question, so that Next stands where the answers of the long second one come. */
  const openQuiz = async (page: Page) => {
    const mock = await setup(page, state(), COMPLETE)
    mock.tables.quizzes = () => ({ json: [{
      id: 'q1', lesson_id: QUIZ_LESSON.id, pass_mark: 70, max_attempts: 3, retake_after_pass: false, reveal_policy: 'after_final_attempt',
      quiz_questions: [['First', 2], ['Second', 8], ['Third', 8]].map(([id, count], position) => ({ id, prompt: id, type: 'single', position, quiz_options: options(id as string, count as number) })),
    }] })
    await page.goto(QUIZ)
    await begin(page)
    await expect(heading(page, 'First')).toBeVisible()
  }
  const middleOf = async (page: Page) => {
    const box = (await next(page).boundingBox())!
    return [box.x + box.width / 2, box.y + box.height / 2] as const
  }

  for (const width of [1440, 390]) {
    test(`a double click on Next moves one question and ticks nothing at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await openQuiz(page)
      await next(page).dblclick()
      await expect(heading(page, 'Second')).toBeVisible()
      await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
      await next(page).dblclick()
      await expect(heading(page, 'Third')).toBeVisible()
      await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
    })

    test(`two quick taps on Next move one question and tick nothing at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await openQuiz(page)
      const [x, y] = await middleOf(page)
      await page.touchscreen.tap(x, y)
      await page.touchscreen.tap(x, y)
      await expect(heading(page, 'Second')).toBeVisible()
      await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
    })
  }

  test('two separate clicks move two questions, an answer and Next follow each other at once, and Enter works', async ({ page }) => {
    await openQuiz(page)
    await next(page).click()
    await next(page).click()
    await expect(heading(page, 'Third')).toBeVisible()
    await page.getByRole('button', { name: 'Previous' }).click()
    await page.getByText('Answer 1 of Second', { exact: true }).click()
    await next(page).click()
    await expect(heading(page, 'Third')).toBeVisible()
    await page.getByRole('button', { name: 'Previous' }).press('Enter')
    await expect(page.getByRole('radio', { name: 'Answer 1 of Second' })).toBeChecked()
    await page.getByRole('button', { name: 'Previous' }).press('Enter')
    await next(page).press('Enter')
    await expect(heading(page, 'Second')).toBeVisible()
  })
})
