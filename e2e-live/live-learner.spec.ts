import { expect, test } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

const READING = COURSE.course_modules[0].lessons[0]
const QUIZ_LESSON = COURSE.course_modules[0].lessons[1]

function learnerTables(state: { enrolled: boolean; done: string[] }) {
  return {
    ...sessionTables(),
    courses: () => ({ json: [COURSE] }),
    course_instructor_names: () => ({ json: [{ display_name: 'Dr. Amara N.' }] }),
    enrollments: () => ({
      json: state.enrolled
        ? [{ id: 'en1', course_id: COURSE.id, status: 'active', source: 'self', enrolled_at: '2026-10-20T00:00:00Z', due_at: null, completed_at: null }]
        : [],
    }),
    lesson_progress: () => ({ json: state.done.map((id) => ({ course_id: COURSE.id, lesson_id: id })) }),
    lesson_contents: () => ({ json: [{ lesson_id: READING.id, body: 'Regression predicts one value from another.\n\nSee https://example.org/regression', video_path: null, youtube_id: null }] }),
    lesson_resources: () => ({ json: [] }),
  }
}

test.describe('live mode, signed out', () => {
  test('the header offers sign-in and private pages redirect to it', async ({ page }) => {
    await mockSupabase(page, { tables: learnerTables({ enrolled: false, done: [] }) })
    await page.goto('/')
    // Scoped to the header: the landing page also links "Sign in" for invited staff (Concept C).
    await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in', exact: true })).toBeVisible()
    await page.goto('/learn')
    await expect(page).toHaveURL(/\/sign-in\?next=%2Flearn/)
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled()
  })

  test('the catalog and course page show public courses with a preview and sign-in to enroll', async ({ page }) => {
    await mockSupabase(page, { tables: learnerTables({ enrolled: false, done: [] }) })
    await page.goto('/catalog')
    await expect(page.getByRole('heading', { name: COURSE.title })).toBeVisible()
    await page.getByRole('link', { name: COURSE.title, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: COURSE.title })).toBeVisible()
    await expect(page.getByText('Dr. Amara N.').first()).toBeVisible()
    await expect(page.getByRole('link', { name: 'Sign in to enroll' })).toHaveAttribute('href', `/sign-in?next=%2Fcourses%2F${COURSE.id}`)
    await page.getByRole('button', { name: /^Preview/ }).click()
    await expect(page.getByText('Regression predicts one value from another.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'https://example.org/regression' })).toHaveAttribute('rel', 'noopener noreferrer')
  })
})

test.describe('live mode, signed-in learner', () => {
  test('dashboard greets the learner and shows the empty state', async ({ page }) => {
    await signIn(page)
    await mockSupabase(page, { tables: learnerTables({ enrolled: false, done: [] }) })
    await page.goto('/learn')
    await expect(page.getByRole('heading', { name: 'Welcome, Ada' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Start your first course' }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Account menu for Ada Learner, Learner' })).toBeVisible()
  })

  test('a knowledge check is called one, although it is stored as a reading', async ({ page }) => {
    await signIn(page)
    const [module, ...rest] = COURSE.course_modules
    const [first, ...others] = module.lessons
    const course = { ...COURSE, course_modules: [{ ...module, lessons: [{ ...first, title: 'Module 1 knowledge check' }, ...others] }, ...rest] }
    await mockSupabase(page, { tables: { ...learnerTables({ enrolled: true, done: [] }), courses: () => ({ json: [course] }) } })
    await page.goto(`/courses/${COURSE.id}`)
    const row = page.getByRole('main').getByRole('listitem').filter({ hasText: 'Module 1 knowledge check' }).last()
    await expect(row.getByText('Knowledge check', { exact: true })).toBeVisible()
    await expect(row.getByText('Reading', { exact: true })).toHaveCount(0)
  })

  // WP1 1-7 and 1-8: the removed filler copy stays gone, and certificates have one signal only
  // (the dimmed sidebar item). See docs/review-artifacts/wp1/.
  test('the dashboard shows no filler copy and no certificate stat card', async ({ page }) => {
    await signIn(page)
    await mockSupabase(page, { tables: learnerTables({ enrolled: true, done: [] }) })
    await page.goto('/learn')
    await expect(page.getByRole('heading', { name: 'Welcome back, Ada' })).toBeVisible()
    for (const gone of [
      'A little progress, every day.',
      'Keep your momentum going',
      'Every lesson is a step forward',
      'Your learning, all in one place.',
      'Certificates earned',
      'Certificates are coming later',
    ]) {
      await expect(page.getByText(gone)).toHaveCount(0)
    }
  })

  // A10: course documents on the course page. The page asks only for files with no lesson; only the
  // downloadable ones are listed (the database refuses the others anyway).
  test('an enrolled learner sees the downloadable course documents on the course page', async ({ page }) => {
    await signIn(page)
    const mock = await mockSupabase(page, {
      tables: {
        ...learnerTables({ enrolled: true, done: [] }),
        lesson_resources: ({ url }) => ({
          json: url.searchParams.get('lesson_id') === 'is.null'
            ? [
                { id: 'cd1', file_name: 'handbook.pdf', content_type: 'application/pdf', size_bytes: 4096, downloadable: true },
                { id: 'cd2', file_name: 'notes.pdf', content_type: 'application/pdf', size_bytes: 2048, downloadable: false },
              ]
            : [],
        }),
      },
    })
    await page.goto(`/courses/${COURSE.id}`)
    const section = page.getByRole('region', { name: /Course documents/ })
    await expect(section).toBeVisible()
    await expect(section.getByText('handbook.pdf')).toBeVisible()
    await expect(section.getByText('notes.pdf')).toHaveCount(0)
    expect(mock.calls.some((c) => c.name === 'lesson_resources' && c.url.includes(`course_id=eq.${COURSE.id}`))).toBe(true)
  })

  test('a learner who is not enrolled sees no course documents section', async ({ page }) => {
    await signIn(page)
    await mockSupabase(page, { tables: learnerTables({ enrolled: false, done: [] }) })
    await page.goto(`/courses/${COURSE.id}`)
    await expect(page.getByRole('heading', { name: COURSE.title })).toBeVisible()
    await expect(page.getByRole('region', { name: /Course documents/ })).toHaveCount(0)
  })

  test('enrolling calls enrol_in_course and then offers to start', async ({ page }) => {
    const state = { enrolled: false, done: [] as string[] }
    await signIn(page)
    const mock = await mockSupabase(page, {
      tables: learnerTables(state),
      rpc: {
        enrol_in_course: ({ body }) => {
          expect(body).toEqual({ p_course: COURSE.id })
          state.enrolled = true
          return { json: 'en1' }
        },
      },
    })
    await page.goto(`/courses/${COURSE.id}`)
    await page.getByRole('button', { name: 'Enroll' }).click()
    await expect(page.getByRole('link', { name: 'Start course' })).toBeVisible()
    expect(mock.calls.some((c) => c.name === 'enrol_in_course')).toBe(true)
  })

  test('a lesson renders as text and Mark as done records completion', async ({ page }) => {
    const state = { enrolled: true, done: [] as string[] }
    await signIn(page)
    await mockSupabase(page, {
      tables: learnerTables(state),
      rpc: {
        complete_lesson: ({ body }) => {
          expect(body).toEqual({ p_lesson: READING.id })
          state.done.push(READING.id)
          return { json: null }
        },
      },
    })
    await page.goto(`/learn/courses/${COURSE.id}/lessons/${READING.id}`)
    await expect(page.getByRole('heading', { name: READING.title })).toBeVisible()
    await expect(page.getByText('Regression predicts one value from another.')).toBeVisible()
    await page.getByRole('button', { name: 'Mark as done' }).click()
    await expect(page.getByRole('button', { name: 'Completed' })).toBeDisabled()
    await expect(page.getByRole('link', { name: 'Go to quiz' })).toHaveAttribute('href', `/learn/courses/${COURSE.id}/quizzes/${QUIZ_LESSON.id}`)
  })

  test('a refused action shows the database message, without technical detail', async ({ page }) => {
    await signIn(page)
    await mockSupabase(page, {
      tables: learnerTables({ enrolled: true, done: [] }),
      rpc: { complete_lesson: () => ({ status: 403, json: { code: '42501', message: 'AQS: not permitted' } }) },
    })
    await page.goto(`/learn/courses/${COURSE.id}/lessons/${READING.id}`)
    await page.getByRole('button', { name: 'Mark as done' }).click()
    await expect(page.getByText('You do not have permission to do that.')).toBeVisible()
  })

  test('a quiz is answered, graded by the server and shows the result', async ({ page }) => {
    const status = { attempts_used: 0, attempts_left: 3, best_score: null as number | null, passed: false, answers_revealed: false }
    await signIn(page)
    const mock = await mockSupabase(page, {
      tables: {
        ...learnerTables({ enrolled: true, done: [] }),
        quizzes: () => ({
          json: [
            {
              id: 'q1',
              lesson_id: QUIZ_LESSON.id,
              pass_mark: 70,
              max_attempts: 3,
              retake_after_pass: false,
              reveal_policy: 'after_final_attempt',
              quiz_questions: [
                { id: 'qq1', prompt: 'What does a slope of 2.5 mean?', type: 'single', position: 0, quiz_options: [
                  { id: 'o1', label: 'y rises 2.5 per unit of x', position: 0 },
                  { id: 'o2', label: 'y is 2.5 when x is 0', position: 1 },
                ] },
              ],
            },
          ],
        }),
      },
      rpc: {
        my_quiz_status: () => ({ json: [status] }),
        submit_quiz_attempt: ({ body }) => {
          const b = body as { p_option_ids: string[]; p_idempotency_key: string }
          expect(b.p_option_ids).toEqual(['o1'])
          expect(b.p_idempotency_key).toMatch(/^attempt-[0-9a-f-]{36}$/)
          Object.assign(status, { attempts_used: 1, attempts_left: 2, best_score: 100, passed: true, answers_revealed: true })
          return { json: { attempt_id: 'a1', attempt_number: 1, score: 100, passed: true, replay: false } }
        },
      },
    })
    await page.goto(`/learn/courses/${COURSE.id}/quizzes/${QUIZ_LESSON.id}`)
    // Phase 4 staging check (22 Dec 2026): the quiz heading is styled in capitals; the tab title keeps its own words.
    await expect(page).toHaveTitle(`${QUIZ_LESSON.title} · AQS E-Learning`)
    await page.getByRole('button', { name: 'Start quiz' }).click()
    await page.getByText('y rises 2.5 per unit of x').click()
    await page.getByRole('button', { name: 'Check your answers' }).click()
    await page.getByRole('button', { name: 'Submit answers' }).click()
    await expect(page.locator('#main-content').getByText('100%')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'You passed' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0) // G5: no retake after passing
    expect(mock.calls.filter((c) => c.name === 'submit_quiz_attempt')).toHaveLength(1)
  })

  // 14-course import (15 December 2026): long reading lessons are several paragraphs; they must not run together.
  test('a reading lesson keeps a visible gap between paragraphs', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signIn(page)
    await mockSupabase(page, { tables: learnerTables({ enrolled: true, done: [] }) })
    await page.goto(`/learn/courses/${COURSE.id}/lessons/${READING.id}`)
    const paragraphs = page.getByRole('region', { name: 'Lesson text' }).locator('p')
    await expect(paragraphs).toHaveCount(2)
    const gap = await paragraphs.nth(1).evaluate((el) => parseFloat(getComputedStyle(el).marginTop))
    expect(gap).toBeGreaterThanOrEqual(12)
  })

  // Role verification (15 December 2026): learners cannot enrol themselves in an assigned course, so the locked
  // lesson page must not tell them to enrol.
  test('an unassigned lesson of an assigned course says to ask the organization admin', async ({ page }) => {
    await signIn(page)
    const assigned = { ...COURSE, visibility: 'organization', enrollment_policy: 'assigned', owner_type: 'organization', org_id: 'org-b' }
    await mockSupabase(page, { tables: { ...learnerTables({ enrolled: false, done: [] }), courses: () => ({ json: [assigned] }) } })
    await page.goto(`/learn/courses/${COURSE.id}/lessons/${READING.id}`)
    await expect(page.getByText('Ask your organization admin to assign it to you to open its lessons.')).toBeVisible()
    await expect(page.getByText('Enroll in this course to open its lessons.')).toHaveCount(0)
  })

  test('sign out leaves the app', async ({ page }) => {
    await signIn(page)
    await mockSupabase(page, { tables: learnerTables({ enrolled: false, done: [] }) })
    await page.goto('/learn')
    // Sign out is in the header account menu (presentation snapshot, 21 November 2026).
    await page.getByRole('button', { name: /^Account menu for/ }).click()
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(page).toHaveURL('/')
    // The session ends just after the page changes: wait for the stored token to go
    await expect.poll(() => page.evaluate(() => localStorage.getItem('sb-127-auth-token'))).toBeNull()
    // and the person stays on the home page, not sent to sign-in
    await page.waitForTimeout(500)
    await expect(page).toHaveURL('/')
  })

  // The home page is drawn at low priority, so on a slow device the session used to end first and the
  // old page's guard sent the person to sign-in (4 times in 6 at this speed).
  test('sign out opens the home page on a slow device too', async ({ page }) => {
    await signIn(page)
    await mockSupabase(page, { tables: learnerTables({ enrolled: false, done: [] }) })
    await page.goto('/learn')
    await page.getByRole('button', { name: /^Account menu for/ }).click()
    const visited: string[] = []
    page.on('framenavigated', (frame) => visited.push(new URL(frame.url()).pathname))
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 12 })
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    // Slowed 12 times on a busy machine this can take longer than the usual 5 seconds; how long is not what is tested.
    await expect.poll(() => page.evaluate(() => localStorage.getItem('sb-127-auth-token')), { timeout: 20_000 }).toBeNull()
    // The session has ended, so the order no longer matters: draw the rest at full speed.
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    await expect(page.getByRole('heading', { level: 1, name: /Workplace training/ })).toBeVisible()
    expect(visited).not.toContain('/sign-in')
    await expect(page).toHaveURL('/')
  })

  // UAT-D02 (audit of 24 December 2026): a blank name is refused on the page, nothing is sent; the database
  // refuses it too (0045), and its message reaches the person in plain words.
  test('D02: a blank display name is refused before anything is sent', async ({ page }) => {
    await signIn(page)
    const mock = await mockSupabase(page, { tables: learnerTables({ enrolled: false, done: [] }) })
    await page.goto('/profile')
    for (const blank of ['', '    ']) {
      await page.getByLabel('Display name').fill(blank)
      await page.getByRole('button', { name: 'Save name' }).click()
      await expect(page.getByLabel('Display name')).toBeFocused()
      await expect(page.getByLabel('Display name')).toHaveAccessibleDescription(/Enter a display name\./)
      await expect(page.getByText('Your name was saved.')).toHaveCount(0)
    }
    expect(mock.calls.filter((c) => c.name === 'profiles' && c.method === 'PATCH')).toEqual([])
    await page.getByLabel('Display name').fill('Ada L.')
    await expect(page.getByText('Enter a display name.')).toHaveCount(0)
  })

  test('D02: when the database refuses a name, its message is shown and no success is claimed', async ({ page }) => {
    await signIn(page)
    const tables = learnerTables({ enrolled: false, done: [] })
    const profiles = sessionTables().profiles
    await mockSupabase(page, {
      tables: { ...tables, profiles: (req) => (req.method === 'PATCH' ? { status: 400, json: { code: '23514', message: 'AQS: enter a display name' } } : profiles(req)) },
    })
    await page.goto('/profile')
    await page.getByLabel('Display name').fill('Ada L.')
    await page.getByRole('button', { name: 'Save name' }).click()
    await expect(page.getByRole('alert')).toContainText('Enter a display name')
    await expect(page.getByText('Your name was saved.')).toHaveCount(0)
  })

  test('the profile saves the display name only', async ({ page }) => {
    await signIn(page)
    const mock = await mockSupabase(page, { tables: learnerTables({ enrolled: false, done: [] }) })
    await page.goto('/profile')
    await page.getByLabel('Display name').fill('Ada L.')
    await page.getByRole('button', { name: 'Save name' }).click()
    await expect(page.getByText('Your name was saved.')).toBeVisible()
    const patch = mock.calls.find((c) => c.name === 'profiles' && c.body && typeof c.body === 'object')
    expect(patch?.body).toEqual({ full_name: 'Ada L.' })
    expect(patch?.url).toContain(`id=eq.${USER.id}`)
  })

  // Issue 97: a membership whose organization can't be read said only "Organization not available".
  const member = (n: number, status: string, org: string | null) => ({
    id: `mem${n}`, org_id: `org${n}`, status, membership_roles: [{ role: 'learner' }],
    organizations: org ? { id: `org${n}`, name: org, slug: `org-${n}`, status: 'active' } : null,
  })
  const KEPT = "Your records are kept. Ask the organization's administrator if you have questions."

  test('the profile names every organization and explains each state', async ({ page }) => {
    await signIn(page)
    await mockSupabase(page, {
      tables: sessionTables([member(1, 'active', 'ZZ Open Org'), member(2, 'suspended', null), member(3, 'removed', null), member(4, 'active', null)]),
      rpc: { my_organization_names: () => ({ json: [{ org_id: 'org2', name: 'ZZ Paused Org' }, { org_id: 'org3', name: 'ZZ Former Org' }, { org_id: 'org4', name: 'ZZ Closed Org' }] }) },
    })
    await page.goto('/profile')
    const row = (name: string) => page.getByRole('table', { name: 'Your organizations' }).getByRole('row').filter({ hasText: name })
    await expect(row('ZZ Open Org')).toContainText('Active')
    await expect(row('ZZ Paused Org')).toContainText('Suspended')
    await expect(row('ZZ Former Org')).toContainText('Removed')
    await expect(row('ZZ Closed Org')).toContainText('Not available')
    await expect(row('ZZ Closed Org')).not.toContainText('Active')
    await expect(page.getByText('Your account and your organizations.', { exact: true })).toBeVisible()
    for (const text of ['Suspended: your access is paused.', 'Removed: your access has ended.', 'Not available: the organization is closed for the moment.', KEPT]) {
      await expect(page.getByText(text, { exact: true })).toBeVisible()
    }
  })

  test('the profile explains only the states that are there', async ({ page }) => {
    await signIn(page)
    const memberships = [member(1, 'active', 'ZZ Open Org'), member(2, 'suspended', null)]
    const mock = await mockSupabase(page, {
      tables: sessionTables(memberships),
      rpc: { my_organization_names: () => ({ json: [{ org_id: 'org2', name: 'ZZ Paused Org' }] }) },
    })
    await page.goto('/profile')
    await expect(page.getByText('Suspended: your access is paused.')).toBeVisible()
    await expect(page.getByText(KEPT)).toBeVisible()
    await expect(page.getByText(/^(Removed|Not available):/)).toHaveCount(0)
    // With every organization open there is nothing to ask for and nothing to explain.
    memberships.pop()
    const asked = mock.calls.filter((c) => c.name === 'my_organization_names').length
    await page.reload()
    await expect(page.getByText('ZZ Open Org')).toBeVisible()
    await expect(page.getByText(KEPT)).toHaveCount(0)
    expect(mock.calls.filter((c) => c.name === 'my_organization_names')).toHaveLength(asked)
  })

  for (const [when, answer] of [
    ['before migration 0053', { status: 404, json: { code: 'PGRST202', message: 'Could not find the function' } }],
    ['when the names do not load', { status: 500, json: { code: 'XX000', message: 'failed' } }],
  ] as const) {
    test(`the profile says that a name is not available ${when}`, async ({ page }) => {
      await signIn(page)
      await mockSupabase(page, { tables: sessionTables([member(2, 'suspended', null)]), rpc: { my_organization_names: () => answer } })
      await page.goto('/profile')
      await expect(page.getByRole('table', { name: 'Your organizations' })).toContainText('Organization name not available')
      await expect(page.getByText('Suspended: your access is paused.')).toBeVisible()
    })
  }
})
