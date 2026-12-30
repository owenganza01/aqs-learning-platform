import { expect, test, type Page } from '@playwright/test'
import { build, preview, type PreviewServer } from 'vite'
import { COURSE, mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'
import { MOCK_SUPABASE_URL } from '../playwright.live.config.js'

/*
 * How fast the page answers a click, a key or a choice (target: 0.2 seconds, docs/implementation-record.md section 7).
 * It uses the app as deployed, against the mocked API, on a processor slowed four times to stand for an ordinary
 * phone. The browser reports each answer itself (Event Timing: from the click to the next picture on the screen).
 * A measurement depends on the computer, so it runs only when asked for: CLICK_SPEED=1.
 */
test.skip(!process.env.CLICK_SPEED, 'measurement: run with CLICK_SPEED=1')
const TARGET = 200
/** CLICK_SPEED=1 for a processor slowed four times; CLICK_SPEED=normal for this computer as it is. */
const SLOWER = process.env.CLICK_SPEED === 'normal' ? 1 : 4
const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Example Foods', slug: 'example', status: 'active' }
const MEMBERSHIP = [{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'instructor' }, { role: 'org_admin' }], organizations: ORG }]
const QUIZ = COURSE.course_modules[0].lessons[1]
const many = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i))
// 60 courses and 200 members: more than any organization on staging has.
const courses = [COURSE, ...many(59, (i) => ({ ...COURSE, id: `00000000-0000-4000-8000-0000000c${String(i).padStart(4, '0')}`, title: `Example course ${i + 1}` }))].map((c) => ({
  ...c,
  org_id: ORG.id,
  owner_type: 'organization',
  status: 'published',
  enrollment_policy: 'open',
  publication_requested_at: null,
  course_staff: [{ user_id: USER.id }],
}))
const question = (i: number) => ({ id: `q${i}`, prompt: `Example question ${i + 1}`, type: 'single', position: i, quiz_options: many(4, (k) => ({ id: `q${i}o${k}`, label: `Answer ${k + 1}`, position: k })) })

let server: PreviewServer
test.beforeAll(async () => {
  test.setTimeout(120_000)
  Object.assign(process.env, { VITE_SUPABASE_URL: MOCK_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key', VITE_DATA_MODE: 'live', VITE_AUTH_PROVIDERS: 'google,email' })
  const outDir = test.info().outputPath('dist')
  await build({ mode: 'production', logLevel: 'error', build: { outDir, emptyOutDir: true } })
  server = await preview({ logLevel: 'error', build: { outDir }, preview: { port: 5184, strictPort: true, open: false } })
})
test.afterAll(async () => server?.close())
test.use({ baseURL: 'http://localhost:5184' })

async function open(page: Page, path: string, { admin = false, phone = false } = {}) {
  await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1440, height: 900 })
  await page.addInitScript(() => {
    const seen: number[] = []
    Object.assign(window, { answers: seen })
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if ((e as PerformanceEntry & { interactionId?: number }).interactionId) seen.push(e.duration)
    }).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit)
  })
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables(MEMBERSHIP),
      ...(admin ? { platform_admins: () => ({ json: [{ user_id: USER.id }] }) } : {}),
      courses: ({ url }) => ({ json: url.searchParams.get('id')?.startsWith('eq.') ? courses.slice(0, 1) : courses }),
      enrollments: () => ({ json: [{ id: 'en1', course_id: COURSE.id, status: 'active', source: 'assigned', enrolled_at: '2026-10-20T00:00:00Z', due_at: null, completed_at: null }] }),
      lesson_progress: () => ({ json: [] }),
      lesson_contents: () => ({ json: [{ lesson_id: COURSE.course_modules[0].lessons[0].id, body: 'Some text. '.repeat(400), video_path: null, youtube_id: null }] }),
      lesson_resources: () => ({ json: [] }),
      invitations: () => ({ json: [] }),
      course_instructor_names: () => ({ json: [{ display_name: 'Example Instructor' }] }),
      organizations: () => ({ json: [{ ...ORG, created_at: '2026-10-01T00:00:00Z', activated_at: '2026-10-02T00:00:00Z' }] }),
      quizzes: () => ({ json: [{ id: 'q1', lesson_id: QUIZ.id, pass_mark: 70, max_attempts: 3, retake_after_pass: false, reveal_policy: 'after_final_attempt', quiz_questions: many(15, question) }] }),
    },
    rpc: {
      my_quiz_status: () => ({ json: [{ attempts_used: 0, attempts_left: 3, best_score: null, passed: false, answers_revealed: false }] }),
      course_people: () => ({ json: [] }),
      my_certificates: () => ({ json: [] }),
      course_instructor_names: () => ({ json: [{ display_name: 'Example Instructor' }] }),
      my_enrolled_course_titles: () => ({ json: [] }),
      organization_suspended_members: () => ({ json: [] }),
      organization_members: () => ({ json: many(200, (i) => ({ user_id: `u${i}`, full_name: `Example Person ${i + 1}`, email: `person${i + 1}@example.test`, roles: ['learner'], status: 'active', created_at: '2026-10-01T00:00:00Z', total_count: 200 })) }),
      platform_report: () => ({ json: many(60, (i) => ({ org_id: `o${i}`, org_name: `Example Organization ${i + 1}`, org_status: 'active', created_at: '2026-10-01T00:00:00Z', activated_at: '2026-10-02T00:00:00Z', active_org_admins: 1, active_instructors: 2, active_learners: 40, pending_org_admin_invitations: 0, pending_instructor_invitations: 1, pending_learner_invitations: 3, courses_draft: 1, courses_published: 4, courses_archived: 0 })) }),
    },
  })
  await page.goto(path)
  await page.waitForLoadState('networkidle')
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWER })
}

/** Does one thing on the page and returns the slowest answer the browser reported for it, in milliseconds. */
async function answer(page: Page, act: () => Promise<unknown>) {
  await page.evaluate(() => ((window as unknown as { answers: number[] }).answers.length = 0))
  await act()
  await page.waitForTimeout(700)
  return page.evaluate(() => Math.max(0, ...(window as unknown as { answers: number[] }).answers))
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).first()
type Step = [string, (page: Page) => Promise<unknown>]
const JOURNEYS: { name: string; path: string; admin?: boolean; phone?: boolean; steps: Step[] }[] = [
  { name: 'find a course', path: '/catalog', steps: [['type in the search', (p) => p.getByRole('searchbox').or(p.getByLabel('Search courses')).first().pressSequentially('reg', { delay: 120 })], ['open a course', (p) => p.getByRole('main').getByRole('link', { name: COURSE.title }).first().click()]] },
  { name: 'menu on a phone', path: '/learn', phone: true, steps: [['open the menu', (p) => button(p, /menu/i).click()], ['go to My courses', (p) => p.getByRole('link', { name: 'My courses' }).first().click()]] },
  { name: 'account menu', path: '/learn', steps: [['open it', (p) => button(p, /Account menu/).click()]] },
  { name: 'lesson', path: `/learn/courses/${COURSE.id}/lessons/${COURSE.course_modules[0].lessons[0].id}`, steps: [['go to the quiz', (p) => p.getByRole('link', { name: /Go to quiz/ }).or(button(p, /Go to quiz/)).first().click()]] },
  { name: 'final quiz', path: `/learn/courses/${COURSE.id}/quizzes/${QUIZ.id}`, steps: [['start', (p) => button(p, 'Start quiz').click()], ['choose an answer', (p) => p.getByRole('radio').first().click({ force: true })], ['next question', (p) => button(p, /Next/).click()]] },
  { name: 'people', path: '/o/example/manage/members', steps: [['type in the search', (p) => p.getByLabel('Search by name or email').pressSequentially('per', { delay: 120 })], ['open Invite people', (p) => button(p, 'Invite people').click()]] },
  { name: 'people tabs', path: '/o/example/manage/members', steps: [['open Invitations', (p) => p.getByRole('tab', { name: /Invitations/ }).or(p.getByRole('link', { name: /Invitations/ })).first().click()]] },
  { name: 'teaching courses', path: '/o/example/teach/courses', steps: [['type in the search', (p) => p.getByLabel('Search by title').pressSequentially('exa', { delay: 120 })], ['open a course', (p) => p.getByRole('main').getByRole('table').getByRole('link').first().click()]] },
  { name: 'course workspace', path: `/o/example/teach/courses/${COURSE.id}`, steps: [['next area', (p) => p.getByRole('link', { name: 'Course page' }).or(p.getByRole('tab', { name: 'Course page' })).first().click()]] },
  { name: 'platform organizations', path: '/admin/organizations', admin: true, steps: [['filter', (p) => button(p, /^Active/).click()], ['open Reports', (p) => p.getByRole('link', { name: 'Reports' }).first().click()]] },
]

for (const { name, path, steps, ...options } of JOURNEYS) {
  test(`answers within ${TARGET} ms: ${name}`, async ({ browser }) => {
    test.setTimeout(90_000)
    // One reading can be spoilt by anything else the computer does, so each step is timed five times, each on a fresh page.
    const readings = steps.map((): number[] => [])
    for (let round = 0; round < 5; round++) {
      const context = await browser.newContext({ baseURL: 'http://localhost:5184' })
      const page = await context.newPage()
      page.setDefaultTimeout(10_000)
      await open(page, path, options)
      for (const [i, [, act]] of steps.entries()) readings[i].push(await answer(page, () => act(page)))
      await context.close()
    }
    const middle = readings.map((all) => [...all].sort((x, y) => x - y)[2])
    for (const [i, [step]] of steps.entries()) console.log(`${name} | ${step} | ${middle[i]} ms | ${readings[i].join(', ')}`)
    expect(steps.map(([step], i) => `${step}: ${middle[i]} ms`).filter((_, i) => middle[i] > TARGET)).toEqual([])
  })
}
