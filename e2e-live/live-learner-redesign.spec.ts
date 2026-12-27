import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { API, COURSE, mockSupabase, sessionTables, signIn } from './mock-supabase.js'

/*
 * Redesign of the learner and sign-in pages, 27 December 2026 (docs/redesign/learner-and-sign-in.md, Figma page
 * 12 L1 to N6): course details, quiz, completion, certificates, signing in, passwords and invitations.
 */

const L = (id: string, title: string, type = 'reading', position = 0) => ({ id, title, type, position, is_preview: false })
const MODULES = [
  { id: 'm1', title: 'Start here', position: 0, lessons: [L('l1', 'About this course'), L('l2', 'Who does what', 'reading', 1)] },
  { id: 'm2', title: 'Reporting an incident', position: 1, lessons: [L('l3', 'The first ten minutes', 'video'), L('l4', 'Final quiz', 'quiz', 1)] },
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
      quizzes: () => ({ json: [{
        id: 'q1', lesson_id: 'l4', pass_mark: 70, max_attempts: 3, retake_after_pass: false, reveal_policy: reveal,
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

const QUIZ = `/learn/courses/${COURSE.id}/quizzes/l4`
const main = (page: Page) => page.getByRole('main')
const module = (page: Page, name: string) => main(page).getByRole('button', { name: new RegExp(name) })

/* ---------------------------------------------------------------------------------------- course details */

test('a learner’s course page opens at the next lesson, with when it is due and where it stands', async ({ page }) => {
  await learner(page, { done: ['l1', 'l2'], due: '2026-12-10T00:00:00Z', source: 'assigned' })
  await page.goto(`/courses/${COURSE.id}`)
  await expect(main(page)).toContainText(/Was due 10 Dec 2026/)
  await expect(main(page).getByText('Overdue')).toBeVisible()
  await expect(main(page)).toContainText('Up next · Module 2')
  await expect(page.getByRole('link', { name: 'Continue course' })).toHaveAttribute('href', `/learn/courses/${COURSE.id}/lessons/l3`)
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
  await learner(page, { done: ['l1'], status: 'archived', due: '2026-12-10T00:00:00Z', source: 'assigned', attempts: 1 })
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

test('when the correct answers are not shown, a sentence says so and there is no button', async ({ page }) => {
  await learner(page, { attempts: 1, reveal: 'never' })
  await page.goto(QUIZ)
  await expect(page.getByText('The correct answers are not shown for this quiz.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Review answers' })).toHaveCount(0)
})

/* ------------------------------------------------------------------------- completion and certificates */

test('finishing a course says what the learner can now do, with the certificate beside it', async ({ page }) => {
  await learner(page, { done: ['l1', 'l2', 'l3', 'l4'] })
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
  await learner(page, { done: ['l1', 'l2', 'l3', 'l4'] })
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
    await learner(page, { done: ['l1', 'l2'], due: '2026-12-10T00:00:00Z', source: 'assigned', attempts: 3, shown: true })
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
    await learner(page, { done: ['l1', 'l2', 'l3', 'l4'] })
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
