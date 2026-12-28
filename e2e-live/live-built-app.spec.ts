import { expect, test, type Page } from '@playwright/test'
import { build, preview, type PreviewServer } from 'vite'
import { COURSE, mockSupabase, sessionTables, signIn } from './mock-supabase.js'
import { MOCK_SUPABASE_URL } from '../playwright.live.config.js'

/*
 * The app as it is deployed. The other live tests use the development server, where a page's styles are part of its
 * code; in a build they are files of their own, which can fail on their own. Found on staging, 27 December 2026: a
 * connection dropped for a moment, the page's code was fetched again but its styles were not, and every lesson stayed
 * unstyled until the tab was reloaded.
 */
const LESSON = COURSE.course_modules[0].lessons[0]
let server: PreviewServer
test.beforeAll(async () => {
  test.setTimeout(120_000)
  Object.assign(process.env, { VITE_SUPABASE_URL: MOCK_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key', VITE_DATA_MODE: 'live', VITE_AUTH_PROVIDERS: 'google,email' })
  const outDir = test.info().outputPath('dist')
  await build({ mode: 'production', logLevel: 'error', build: { outDir, emptyOutDir: true } })
  server = await preview({ logLevel: 'error', build: { outDir }, preview: { port: 5183, strictPort: true, open: false } })
})
test.afterAll(async () => server?.close())
test.use({ baseURL: 'http://localhost:5183' })

async function openLesson(page: Page, refusals: number, file = 'FocusLayout-*.css') {
  const enrolment = { id: 'e1', course_id: COURSE.id, status: 'active', source: 'self', enrolled_at: '2026-12-01T00:00:00Z', due_at: null, completed_at: null }
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables(),
      courses: () => ({ json: [COURSE] }),
      enrollments: () => ({ json: [enrolment] }),
      lesson_progress: () => ({ json: [] }),
      lesson_contents: () => ({ json: [{ lesson_id: LESSON.id, body: 'Some text.' }] }),
      lesson_resources: () => ({ json: [] }),
      course_instructor_names: () => ({ json: [] }),
      quizzes: () => ({ json: [] }),
    },
    rpc: { my_certificates: () => ({ json: [] }), my_enrolled_course_titles: () => ({ json: [] }), claim_domain_membership: () => ({ json: { status: 'not_eligible' } }) },
  })
  let refused = 0
  await page.route(`**/assets/${file}`, (route) => (refused++ < refusals ? route.abort('connectionclosed') : route.continue()))
  await page.goto(`/courses/${COURSE.id}`)
  await page.getByRole('main').getByRole('link', { name: LESSON.title }).click()
  return () => refused
}

test('a page whose styles fail to download once is still shown with its styles', async ({ page }) => {
  const refused = await openLesson(page, 1)
  const header = page.locator('header').filter({ hasText: 'Back to course' })
  await expect(header).toBeVisible()
  expect(refused(), 'the first download was refused, the second was not').toBe(2)
  // Without its styles the header is a plain stack of its parts.
  await expect(header).toHaveCSS('position', 'sticky')
})

test('a page whose code fails to download twice is opened by the third try', async ({ page }) => {
  const refused = await openLesson(page, 2, 'LiveLessonPage-*.js')
  await expect(page.getByRole('heading', { level: 1, name: LESSON.title })).toBeVisible()
  expect(refused()).toBeGreaterThanOrEqual(3)
})

test('a page whose styles cannot be downloaded says so, instead of showing without them', async ({ page }) => {
  await openLesson(page, Infinity)
  await expect(page.getByRole('heading', { name: "This page didn't load" })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reload the page' })).toBeVisible()
})
