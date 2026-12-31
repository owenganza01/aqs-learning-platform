import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { API, COURSE, USER, mockSupabase, sessionTables, signIn } from './mock-supabase.js'

/*
 * Redesign of the learner and sign-in pages, 27 December 2026 (docs/redesign/learner-and-sign-in.md, Figma page
 * 12 L1 to N6): course details, quiz, completion, certificates, signing in, passwords and invitations.
 */

// Lesson ids are uuids, as in the database: an address with any other id is not a page.
const [L1, L2, L3, L4] = ['e1', 'e2', 'e3', 'e4'].map((n) => `00000000-0000-4000-8000-0000000000${n}`)
const L = (id: string, title: string, type = 'reading', position = 0) => ({ id, title, type, position, is_preview: false })
const MODULES = [
  { id: 'm1', title: 'Start here', position: 0, lessons: [L(L1, 'About this course'), L(L2, 'Who does what', 'reading', 1)] },
  { id: 'm2', title: 'Reporting an incident', position: 1, lessons: [L(L3, 'The first ten minutes', 'video'), L(L4, 'Final quiz', 'quiz', 1)] },
]
const CERT = { id: 'c1', code: 'K7QM-3XPA-9RTD-W2HF', course_id: COURSE.id, course_title: COURSE.title, organization_name: 'Larkfield Foods', completed_at: '2026-12-20T10:00:00Z', status: 'emailed' }
const REVIEW = [
  { question_id: 'qa', option_id: 'a1', selected_in_best_attempt: true, is_correct: true, explanation: 'Everyone is counted there.' },
  { question_id: 'qa', option_id: 'a2', selected_in_best_attempt: false, is_correct: false, explanation: null },
  { question_id: 'qb', option_id: 'b1', selected_in_best_attempt: false, is_correct: true, explanation: 'Trained people come with the right equipment.' },
  { question_id: 'qb', option_id: 'b2', selected_in_best_attempt: true, is_correct: false, explanation: null },
]

async function learner(page: Page, changes: { done?: string[]; due?: string | null; source?: string; status?: string; attempts?: number; reveal?: string; shown?: boolean } = {}) {
  const { done = [], due = null, source = 'self', status = 'published', attempts = 0, reveal = 'after_final_attempt', shown = false } = changes
  const completed = done.length === 4
  await signIn(page)
  const option = (id: string, label: string, position: number) => ({ id, label, position })
  return mockSupabase(page, {
    tables: {
      ...sessionTables(),
      courses: () => ({ json: [{ ...COURSE, status, outcomes: ['Report an incident clearly'], course_modules: MODULES }] }),
      course_instructor_names: () => ({ json: [] }),
      enrollments: () => ({ json: [{ id: 'en1', course_id: COURSE.id, status: completed ? 'completed' : 'active', source, enrolled_at: '2026-12-01T00:00:00Z', due_at: due, completed_at: completed ? CERT.completed_at : null }] }),
      lesson_progress: () => ({ json: done.map((id) => ({ course_id: COURSE.id, lesson_id: id })) }),
      lesson_resources: () => ({ json: [] }),
      quiz_attempts: () => ({ json: [{ idempotency_key: 'attempt-saved-earlier' }] }),
      quizzes: () => ({ json: [{
        id: 'q1', lesson_id: L4, pass_mark: 70, max_attempts: 3, retake_after_pass: false, reveal_policy: reveal,
        quiz_questions: [
          { id: 'qa', prompt: 'Where do you meet?', type: 'single', position: 0, quiz_options: [option('a1', 'Assembly point', 0), option('a2', 'Lift', 1)] },
          { id: 'qb', prompt: 'Who do you call?', type: 'multiple', position: 1, quiz_options: [option('b1', 'Fire service', 0), option('b2', 'Nobody', 1)] },
        ],
      }] }),
    },
    rpc: {
      my_certificates: () => ({ json: completed ? [CERT] : [] }),
      my_enrolled_course_titles: () => ({ json: [] }),
      my_quiz_status: () => ({ json: [{ attempts_used: attempts, attempts_left: 3 - attempts, best_score: attempts ? 50 : null, passed: false, answers_revealed: shown }] }),
      quiz_review: () => ({ json: REVIEW }),
      claim_domain_membership: () => ({ json: { status: 'not_eligible' } }),
    },
  })
}

const QUIZ = `/learn/courses/${COURSE.id}/quizzes/${L4}`
const main = (page: Page) => page.getByRole('main')
const module = (page: Page, name: string) => main(page).getByRole('button', { name: new RegExp(name) })

/* ---------------------------------------------------------------------------------------- course details */

test('a learner’s course page opens at the next lesson, with when it is due and where it stands', async ({ page }) => {
  await learner(page, { done: [L1, L2], due: '2026-12-10T00:00:00Z', source: 'assigned' })
  await page.goto(`/courses/${COURSE.id}`)
  await expect(main(page)).toContainText(/Was due 10 Dec 2026/)
  await expect(main(page).getByText('Overdue')).toBeVisible()
  await expect(main(page)).toContainText('Up next · Module 2')
  await expect(page.getByRole('link', { name: 'Continue course' })).toHaveAttribute('href', `/learn/courses/${COURSE.id}/lessons/${L3}`)
  await expect(module(page, 'Reporting an incident')).toHaveAttribute('aria-expanded', 'true')
  await expect(module(page, 'Start here')).toHaveAttribute('aria-expanded', 'false')
  // Several modules can be open at once, one by one or all together.
  await module(page, 'Start here').click()
  await expect(module(page, 'Reporting an incident')).toHaveAttribute('aria-expanded', 'true')
  await expect(main(page).getByRole('link', { name: 'Who does what' })).toBeVisible()
  await main(page).getByRole('button', { name: 'Collapse all' }).click()
  await expect(module(page, 'Start here')).toHaveAttribute('aria-expanded', 'false')
  await expect(main(page).getByRole('link', { name: 'Who does what' })).toHaveCount(0)
  await main(page).getByRole('button', { name: 'Expand all' }).click()
  await expect(main(page).getByRole('link', { name: 'Who does what' })).toBeVisible()
})

test('an archived course can be read but does not ask for progress that would not count', async ({ page }) => {
  await learner(page, { done: [L1], status: 'archived', due: '2026-12-10T00:00:00Z', source: 'assigned', attempts: 1 })
  await page.goto(`/courses/${COURSE.id}`)
  await expect(main(page)).toContainText("You can still read it, but new progress isn't recorded. You finished 1 of 4 lessons.")
  await expect(page.getByRole('link', { name: 'Review course' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Continue course' })).toHaveCount(0)
  await expect(main(page)).toContainText('Assigned by your organization')
  await expect(main(page).getByText(/Overdue|due 10 Dec/)).toHaveCount(0)
  // Its quiz promises no further attempts either.
  await page.goto(QUIZ)
  await expect(page.getByRole('heading', { level: 1, name: 'Not passed', exact: true })).toBeVisible()
  await expect(page.getByText('This course is archived, so its quizzes can no longer be taken.')).toBeVisible()
  await expect(page.getByText(/attempts? left/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0)
})

/* ------------------------------------------------------------------------------------------------- quiz */

test('each step of a quiz takes focus to its heading, and an answer can be changed from the check page', async ({ page }) => {
  await learner(page)
  await page.goto(QUIZ)
  await page.getByRole('button', { name: 'Start quiz' }).press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Where do you meet?' })).toBeFocused()
  await expect(page.getByText('Choose one answer.')).toBeVisible()
  await page.getByRole('radio', { name: 'Lift' }).check()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Who do you call?' })).toBeFocused()
  await expect(page.getByText('Choose every answer that is right.')).toBeVisible()
  await page.getByRole('checkbox', { name: 'Fire service' }).check()
  await page.getByRole('button', { name: 'Check your answers' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Check your answers' })).toBeFocused()
  const answers = main(page).getByRole('list')
  await expect(answers.getByRole('listitem').first()).toContainText('Lift')
  await page.getByRole('button', { name: 'Change question 1' }).click()
  await page.getByRole('radio', { name: 'Assembly point' }).check()
  await page.getByRole('button', { name: 'Back to your answers' }).click()
  await expect(answers.getByRole('listitem').first()).toContainText('Assembly point')
  await expect(page.getByText('Every question has an answer.')).toBeVisible()
})

test('the review counts what was right and can show only the questions to look at', async ({ page }) => {
  await learner(page, { attempts: 3, shown: true })
  await page.goto(QUIZ)
  await expect(page.getByRole('heading', { level: 1, name: 'Not passed', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Review answers' }).click()
  await expect(page.getByText('1 of 2 correct in your best attempt.')).toBeVisible()
  await expect(main(page)).toContainText('Your answer, correct')
  await page.getByRole('button', { name: '1 to look at' }).click()
  await expect(page.getByRole('heading', { name: 'Where do you meet?' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Who do you call?' })).toBeVisible()
  await expect(main(page)).toContainText('Trained people come with the right equipment.')
  await page.getByRole('button', { name: 'Back to result' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Not passed', exact: true })).toBeFocused()
})

test('the review lists each question’s answers in the order of the attempt it shows, also after a reload', async ({ page }) => {
  const mock = await learner(page)
  const labels = ['Alarm', 'Bell', 'Door', 'Exit', 'Floor', 'Gate']
  mock.tables.quizzes = () => ({ json: [{
    id: 'q1', lesson_id: L4, pass_mark: 70, max_attempts: 3, retake_after_pass: false, reveal_policy: 'after_final_attempt',
    quiz_questions: ['qa', 'qb'].map((id, position) => ({ id, prompt: `Prompt ${id}`, type: 'single', position, quiz_options: labels.map((label, at) => ({ id: `${id}-${at}`, label, position: at })) })),
  }] })
  const attempts: Array<{ key: string; score: number }> = []
  mock.rpc.submit_quiz_attempt = ({ body }) => {
    const { p_idempotency_key: key } = body as { p_idempotency_key: string }
    attempts.push({ key, score: attempts.length === 0 ? 50 : 0 })
    return { json: { attempt_id: 'a1', attempt_number: attempts.length, score: attempts.at(-1)!.score, passed: false, replay: false } }
  }
  mock.rpc.my_quiz_status = () => ({ json: [{ attempts_used: attempts.length ? 3 : 0, attempts_left: attempts.length ? 0 : 3, best_score: attempts.length ? 50 : null, passed: false, answers_revealed: attempts.length > 0 }] })
  mock.rpc.quiz_review = () => ({ json: ['qa', 'qb'].flatMap((id) => labels.map((_, at) => ({ question_id: id, option_id: `${id}-${at}`, selected_in_best_attempt: at === 0, is_correct: at === (id === 'qa' ? 0 : 1), explanation: null }))) })
  let asked = ''
  mock.tables.quiz_attempts = ({ url }) => {
    asked = decodeURIComponent(url.search)
    return { json: [{ idempotency_key: attempts[0].key }] }
  }

  await page.goto(QUIZ)
  await page.getByRole('button', { name: 'Start quiz' }).click()
  const seen: string[][] = []
  for (const last of [false, true]) {
    seen.push(await main(page).locator('label').allInnerTexts())
    await page.getByRole('radio', { name: 'Alarm' }).check()
    await page.getByRole('button', { name: last ? 'Check your answers' : 'Next' }).click()
  }
  await page.getByRole('button', { name: 'Submit answers' }).click()
  await page.getByRole('button', { name: 'Review answers' }).click()
  const listed = async () => {
    const cards = main(page).locator('ol > li')
    await expect(cards).toHaveCount(2)
    return Promise.all([0, 1].map(async (at) => (await cards.nth(at).locator('ul > li').allInnerTexts()).map((text) => text.split('\n')[0].trim())))
  }
  expect(await listed()).toEqual(seen)
  // The attempt the database reviews: the learner's own best one, and the latest of equals.
  expect(asked).toContain('quiz_id=eq.q1')
  expect(asked).toContain(`user_id=eq.${USER.id}`)
  expect(asked).toContain('order=score.desc,attempt_number.desc')
  expect(asked).toContain('limit=1')
  await page.reload()
  await page.getByRole('button', { name: 'Review answers' }).click()
  expect(await listed()).toEqual(seen)
})

for (const width of [1280, 390]) {
  test(`a passed quiz says it is complete without a percentage beside the score at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    const mock = await learner(page)
    mock.rpc.my_quiz_status = () => ({ json: [{ attempts_used: 1, attempts_left: 2, best_score: 94, passed: true, answers_revealed: true }] })
    await page.goto(QUIZ)
    await expect(main(page)).toContainText('You scored 94%.')
    const header = page.getByRole('banner')
    await expect(header.getByText('Quiz complete')).toBeVisible()
    await expect(header).not.toContainText('%')
    // Nor does a screen reader hear one: it is a statement, not a measure.
    await expect(header.getByRole('progressbar')).toHaveCount(0)
  })
}

test.describe('just after midnight in Kigali', () => {
  test.use({ timezoneId: 'Africa/Kigali' })
  test('a course joined and finished then names one day for both', async ({ page }) => {
    const mock = await learner(page, { done: [L1, L2, L3, L4] })
    const row = { id: 'en1', course_id: COURSE.id, source: 'self', due_at: null, enrolled_at: '2026-11-02T22:26:17Z' }
    mock.tables.enrollments = () => ({ json: [{ ...row, status: 'completed', completed_at: '2026-11-02T22:26:54Z' }] })
    await page.goto(`/courses/${COURSE.id}`)
    await expect(main(page)).toContainText('Completed 2 Nov 2026')
    await expect(main(page)).toContainText('Enrolled 2 Nov 2026')
    // Until then, the day is the reader's own.
    mock.tables.lesson_progress = () => ({ json: [] })
    mock.tables.enrollments = () => ({ json: [{ ...row, status: 'active', completed_at: null }] })
    await page.reload()
    await expect(main(page)).toContainText('Enrolled 3 Nov 2026')
  })
})

test('when the correct answers are not shown, a sentence says so and there is no button', async ({ page }) => {
  await learner(page, { attempts: 1, reveal: 'never' })
  await page.goto(QUIZ)
  await expect(page.getByText('The correct answers are not shown for this quiz.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Review answers' })).toHaveCount(0)
})

/* ------------------------------------------------------------------------- completion and certificates */

test('finishing a course says what the learner can now do, with the certificate beside it', async ({ page }) => {
  await learner(page, { done: [L1, L2, L3, L4] })
  await page.goto(`/learn/courses/${COURSE.id}/complete`)
  await expect(page.getByRole('heading', { level: 1, name: COURSE.title })).toBeVisible()
  await expect(main(page)).toContainText('Completed 20 Dec 2026 · 4 lessons')
  await expect(main(page).getByText('Report an incident clearly')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Your certificate' }).getByRole('link', { name: 'View' })).toHaveAttribute('href', '/certificates/c1')
  await expect(page.getByRole('navigation', { name: 'What next' }).getByRole('link')).toHaveText(['Back to dashboard', 'Find another course', 'Look back at this course'])
})

test('a certificate’s link can be copied, and whoever opens it sees the answer at once', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const checks: string[] = []
  await learner(page, { done: [L1, L2, L3, L4] })
  await page.route(`${API}/functions/v1/certificate-verify`, async (route) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    checks.push(route.request().postDataJSON().code)
    return route.fulfill({ headers: cors, json: { valid: true, participantName: null, courseTitle: COURSE.title, organizationName: 'Larkfield Foods', completedOn: '2026-12-20' } })
  })
  await page.goto('/certificates/c1')
  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  const link = await page.evaluate(() => navigator.clipboard.readText())
  expect(new URL(link).pathname + new URL(link).search).toBe('/verify-certificate?code=K7QM-3XPA-9RTD-W2HF')
  await page.goto(link)
  await expect(page.getByRole('heading', { name: 'This certificate is valid' })).toBeVisible()
  await expect(page.getByText('Name withheld (this account has been closed)')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Certificate ID' })).toHaveValue('K7QM-3XPA-9RTD-W2HF')
  expect([...new Set(checks)]).toEqual(['K7QM-3XPA-9RTD-W2HF'])
  // The answer goes as soon as another ID is typed: it was never about that one.
  await page.getByRole('textbox', { name: 'Certificate ID' }).fill('AAAA-BBBB-CCCC-DDDD')
  await expect(page.getByRole('heading', { name: 'This certificate is valid' })).toHaveCount(0)
})

/* ------------------------------------------------------------------------------------------- signing in */

test('sign-in says where it leads, and the password rules are ticked while typing', async ({ page }) => {
  await mockSupabase(page)
  await page.goto(`/sign-in?next=${encodeURIComponent(`/courses/${COURSE.id}`)}`)
  await expect(page.getByText('Then you go straight back to the course.')).toBeVisible()
  await page.goto('/sign-up')
  const password = page.getByLabel('Password', { exact: true })
  await password.fill('Bluelamps')
  await expect(password).toHaveAccessibleDescription('8 characters or more, done. Upper-case and lower-case letters, done. A number.')
  await password.fill('Bluelamps7')
  await expect(password).toHaveAccessibleDescription(/A number, done\.$/)
})

test('the confirmation email can be sent again after a minute, or the address corrected', async ({ page }) => {
  await page.clock.install()
  await mockSupabase(page)
  const sent: { type?: string; email?: string }[] = []
  let refuse = false
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }
  await page.route(new RegExp(`${API}/auth/v1/(signup|resend)`), (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const body = route.request().postDataJSON()
    if (route.request().url().includes('/resend')) {
      sent.push(body)
      if (refuse) return route.fulfill({ status: 429, headers: cors, json: { code: 429, error_code: 'over_email_send_rate_limit', msg: 'limit' } })
      return route.fulfill({ headers: cors, json: {} })
    }
    return route.fulfill({ headers: cors, json: { id: 'b2', email: body.email, aud: 'authenticated', identities: [], user_metadata: {}, app_metadata: {}, created_at: '2026-12-27T00:00:00Z' } })
  })
  await page.goto('/sign-up')
  await page.getByLabel('Full name').fill('Aline Uwera')
  await page.getByLabel('Email address').fill('aline@exmaple.test')
  await page.getByLabel('Password', { exact: true }).fill('Bluelamps7')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeFocused()
  const again = page.getByRole('button', { name: /^Send it again/ })
  await expect(again).toBeDisabled()
  for (let i = 0; i < 61; i++) await page.clock.runFor(1000)
  await expect(again).toBeEnabled()
  await again.click()
  await expect(page.getByRole('status')).toHaveText('We sent it again. Use the link in the newest email.')
  expect(sent).toMatchObject([{ type: 'signup', email: 'aline@exmaple.test' }])
  await expect(again).toBeDisabled()
  for (let i = 0; i < 61; i++) await page.clock.runFor(1000)
  refuse = true
  await again.click()
  await expect(page.getByRole('status')).toHaveText('Too many attempts. Wait a few minutes and try again.')
  // Correcting the address keeps what was typed, except the password.
  await page.getByRole('button', { name: 'Use a different address' }).click()
  await expect(page.getByLabel('Full name')).toHaveValue('Aline Uwera')
  await expect(page.getByLabel('Email address')).toHaveValue('aline@exmaple.test')
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('')
})

for (const [role, label, can] of [
  ['learner', 'Learner', 'Take the courses your organization assigns to you'],
  ['instructor', 'Instructor', 'Build courses for your organization'],
  ['org_admin', 'Organization Admin', 'Invite people and choose their roles'],
] as const) {
  test(`an invitation as ${label} says what the role can do, also on a phone`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await signIn(page)
    await mockSupabase(page, { tables: sessionTables(), rpc: { preview_invitation: () => ({ json: [{ organization_name: 'Larkfield Foods', role, expires_at: '2099-01-02T00:00:00Z', email_matches: true }] }) } })
    await page.goto(`/invite#t=${'z'.repeat(43)}`)
    await expect(page.getByRole('heading', { level: 1, name: 'Join Larkfield Foods' })).toBeVisible()
    await expect(main(page).getByRole('definition')).toHaveText([label, 'ada@example.test', '2 Jan 2099'])
    await expect(page.getByText(can)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Not your account? Use a different one' })).toBeVisible()
  })
}

/* ---------------------------------------------------------------------------------------- accessibility */

for (const width of [390, 1440]) {
  test(`the redesigned pages have no accessibility violations and fit the screen at ${width} px`, async ({ page }) => {
    test.setTimeout(60_000)
    await page.setViewportSize({ width, height: 900 })
    const check = async (state: string) => {
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), state).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), state).toBeLessThanOrEqual(0)
    }
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await learner(page, { done: [L1, L2], due: '2026-12-10T00:00:00Z', source: 'assigned', attempts: 3, shown: true })
    await page.goto(`/courses/${COURSE.id}`)
    await expect(page.getByRole('link', { name: 'Continue course' })).toBeVisible()
    await check('course')
    await page.goto(QUIZ)
    await expect(page.getByRole('button', { name: 'Review answers' })).toBeVisible()
    await check('quiz result')
    await page.getByRole('button', { name: 'Review answers' }).click()
    await expect(page.getByText('1 of 2 correct')).toBeVisible()
    await check('quiz review')
  })

  test(`the quiz steps, completion and a certificate have no accessibility violations at ${width} px`, async ({ page }) => {
    test.setTimeout(60_000)
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const check = async (state: string) => {
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), state).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), state).toBeLessThanOrEqual(0)
    }
    await learner(page, { done: [L1, L2, L3, L4] })
    await page.goto(QUIZ)
    await page.getByRole('button', { name: 'Start quiz' }).click()
    await check('question')
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Check your answers' }).click()
    await check('check your answers')
    await page.goto(`/learn/courses/${COURSE.id}/complete`)
    await expect(page.getByRole('button', { name: 'Download certificate' })).toBeVisible()
    await check('completed')
    await page.goto('/certificates/c1')
    await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible()
    await check('certificate')
  })
}

// Issue 27 narrows the course tables of the teaching and organization home pages on small laptops. The learner's own
// tables share those cell styles and were accepted as they are.
for (const width of [1024, 1199]) {
  test(`the learner’s course tables keep their full padding, headers and progress at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const second = { ...COURSE, id: '00000000-0000-4000-8000-0000000000c2', title: 'Workplace Safety', slug: 'workplace-safety', course_modules: MODULES }
    const mock = await learner(page)
    mock.tables.courses = () => ({ json: [{ ...COURSE, course_modules: MODULES }, second] })
    mock.tables.enrollments = () => ({ json: [COURSE.id, second.id].map((course_id, i) => ({ id: `en${i}`, course_id, status: 'active', source: 'self', enrolled_at: '2026-12-01T00:00:00Z', due_at: null, completed_at: null })) })
    mock.tables.lesson_progress = () => ({ json: [COURSE.id, second.id].map((course_id) => ({ course_id, lesson_id: L1 })) })
    for (const address of ['/learn', '/my-courses']) {
      await page.goto(address)
      const table = page.getByRole('table', { name: 'My courses' }).first()
      await expect(table.getByRole('progressbar').first()).toBeVisible()
      for (const cell of await table.locator('th, td').all()) {
        await expect(cell).toHaveCSS('padding-left', '20px')
        await expect(cell).toHaveCSS('padding-right', '20px')
      }
      for (const header of await table.locator('th').all()) await expect(header).toHaveCSS('white-space', 'nowrap')
      const columns = await table.getByText('1 of 4', { exact: true }).first().evaluate((value) => getComputedStyle(value.parentElement!).gridTemplateColumns.split(' ').length)
      expect(columns, `${address}: the bar and its count are side by side`).toBe(2)
    }
  })
}
