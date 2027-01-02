import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

/*
 * The main pages must keep looking like their approved pictures (redesign phase 2). Each page is drawn at laptop,
 * tablet and phone width with sample data and compared with the picture kept in e2e-live/approved-pictures.
 *
 * Computers draw the edges of letters differently, so the pictures are compared as a grid of 8 px squares by their
 * average colour: letter edges disappear in the average, while something moved, missing, resized or recoloured does not.
 *
 * After a change of design that was meant: run with APPROVE_PICTURES=1, look at every changed picture, then commit it.
 * The pictures were compared with the Figma screens (page 12) by eye when they were added.
 */
test.use({
  timezoneId: 'Africa/Kigali',
  locale: 'en-GB',
  deviceScaleFactor: 1,
  contextOptions: { reducedMotion: 'reduce' },
  // Chromium on Linux otherwise rounds the width of every letter to whole pixels, so lines wrap elsewhere than on Windows.
  launchOptions: { args: ['--font-render-hinting=none'] },
})

const FOLDER = path.join(import.meta.dirname, 'approved-pictures')
const NOW = new Date('2026-12-28T10:00:00Z')
const SQUARE = 8
/** A square differs when any colour channel is this far off (of 255)… */
const FAR = 26
/** …and the page differs when more than this share of its squares do. Drawing the letters another way changed none; a new button colour changes 0.15 % or more. */
const SHARE = 0.001

const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Larkfield Foods', slug: 'larkfield', status: 'active' }
const MEMBERSHIP = [{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'instructor' }, { role: 'org_admin' }], organizations: ORG }]
// Lesson ids are uuids, as in the database: an address with any other id is not a page.
const [L1, L2, L3, L4, L5] = ['e1', 'e2', 'e3', 'e4', 'e5'].map((n) => `00000000-0000-4000-8000-0000000000${n}`)
const lesson = (id: string, title: string, type: string, position: number, is_preview = false) => ({ id, title, type, position, is_preview })
const MODULES = [
  { id: 'm1', title: 'Start here', position: 0, lessons: [lesson(L1, 'About this course', 'reading', 0, true), lesson(L2, 'Who does what after an incident', 'reading', 1), lesson(L3, 'Module 1 knowledge check', 'reading', 2)] },
  { id: 'm2', title: 'Reporting an incident', position: 1, lessons: [lesson(L4, 'The first ten minutes', 'video', 0), lesson(L5, 'Final quiz', 'quiz', 1)] },
]
const course = (n: number, title: string, summary: string, more = {}) => ({
  ...COURSE, id: n === 1 ? COURSE.id : `00000000-0000-4000-8000-0000000000c${n}`, title, summary, slug: `course-${n}`,
  org_id: ORG.id, owner_type: 'organization', status: 'published', enrollment_policy: 'open', publication_requested_at: null,
  course_staff: [{ user_id: USER.id }], outcomes: ['Recognize what must be reported', 'Write a report others can act on'], course_modules: MODULES, ...more,
})
const COURSES = [
  course(1, 'Workplace Incident Reporting', 'Report incidents clearly, find the real cause and stop them happening again.'),
  course(2, 'Food Safety Fundamentals', 'Keep food safe from delivery to service.'),
  course(3, 'Cybersecurity Awareness', 'Spot false messages and protect your account.'),
]
const question = (n: number, prompt: string, answers: string[]) => ({ id: `q${n}`, prompt, type: 'single', position: n, quiz_options: answers.map((label, k) => ({ id: `q${n}o${k}`, label, position: k })) })
const PEOPLE = ['Test Person One', 'Test Person Two', 'Test Person Three'].map((full_name, i) => ({ user_id: `u${i}`, full_name, email: `person${i + 1}@example.test`, roles: [i ? 'learner' : 'instructor'], member_since: `2026-10-0${i + 1}T00:00:00Z` }))
const REPORT = {
  org_id: ORG.id, org_name: ORG.name, org_status: 'active', created_at: '2026-10-01T00:00:00Z', activated_at: '2026-10-02T00:00:00Z',
  active_org_admins: 1, active_instructors: 2, active_learners: 40, pending_org_admin_invites: 0, pending_instructor_invites: 1, pending_learner_invites: 3,
  courses_draft: 1, courses_published: 4, courses_archived: 0, platform_admins: null,
}

async function setup(page: Page, who: Who) {
  if (who !== 'visitor') await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables(MEMBERSHIP),
      ...(who === 'platform' ? { platform_admins: () => ({ json: [{ user_id: USER.id }] }) } : {}),
      courses: ({ url }) => ({ json: url.searchParams.get('id')?.startsWith('eq.') ? COURSES.slice(0, 1) : COURSES }),
      course_instructor_names: () => ({ json: [{ display_name: 'Test Instructor' }] }),
      enrollments: () => ({ json: [{ id: 'en1', course_id: COURSE.id, status: 'active', source: 'assigned', enrolled_at: '2026-12-01T00:00:00Z', due_at: '2027-01-15T00:00:00Z', completed_at: null }] }),
      lesson_progress: () => ({ json: [L1, L2].map((lesson_id) => ({ course_id: COURSE.id, lesson_id })) }),
      lesson_contents: () => ({ json: [{ lesson_id: L2, body: 'After an incident, everyone has a part to play.\n\nThe first person there makes the area safe, then calls for help.\n\n- Look after anyone who is hurt\n- Keep others away\n- Tell your supervisor', video_path: null, youtube_id: null }] }),
      lesson_resources: () => ({ json: [] }),
      organizations: () => ({ json: [{ ...ORG, created_at: '2026-10-01T00:00:00Z', activated_at: '2026-10-02T00:00:00Z' }] }),
      invitations: () => ({ json: [{ id: 'i1', org_id: ORG.id, email: 'new.person@example.test', role: 'learner', status: 'pending', created_at: '2026-12-20T00:00:00Z', expires_at: '2099-01-01T00:00:00Z', accepted_at: null }] }),
      quizzes: () => ({ json: [{ id: 'q', lesson_id: L5, pass_mark: 70, max_attempts: 3, retake_after_pass: false, reveal_policy: 'after_final_attempt', quiz_questions: [question(0, 'A shelf falls and nobody is hurt. What do you do first?', ['Make the area safe', 'Carry on working', 'Go home']), question(1, 'Who should read your report?', ['Your supervisor', 'Nobody'])] }] }),
    },
    rpc: {
      my_quiz_status: () => ({ json: [{ attempts_used: 0, attempts_left: 3, best_score: null, passed: false, answers_revealed: false }] }),
      my_certificates: () => ({ json: [] }),
      my_enrolled_course_titles: () => ({ json: [] }),
      claim_domain_membership: () => ({ json: { status: 'not_eligible' } }),
      course_people: () => ({ json: [] }),
      course_tasks: () => ({ json: [] }),
      lesson_caption_status: () => ({ json: [] }),
      lesson_spoken_language: () => ({ json: [] }),
      organization_members: () => ({ json: PEOPLE }),
      organization_suspended_members: () => ({ json: [] }),
      course_learners: () => ({ json: PEOPLE.map((p, i) => ({ user_id: p.user_id, display_name: p.full_name, source: 'assigned', status: i ? 'active' : 'completed', enrolled_at: '2026-12-01T00:00:00Z', due_at: '2027-01-15T00:00:00Z', completed_at: i ? null : '2026-12-20T00:00:00Z', lessons_completed: 5 - i * 2, lessons_total: 5 })) }),
      quiz_results: () => ({ json: [] }),
      org_learning_summary: () => ({ json: COURSES.map((c, i) => ({ course_id: c.id, course_title: c.title, course_status: 'published', learners: 40 - i * 10, completed: 20 - i * 5, overdue: i })) }),
      course_learning_summary: () => ({ json: COURSES.map((c, i) => ({ course_id: c.id, learners: 40 - i * 10, completed: 20 - i * 5, overdue: i, quiz_attempted: 20, quiz_passed: 15 })) }),
      platform_report: () => ({ json: [REPORT, { ...Object.fromEntries(Object.keys(REPORT).map((k) => [k, null])), courses_draft: 0, courses_published: 2, courses_archived: 0, platform_admins: 2 }] }),
      organization_requests: () => ({ json: [] }),
      video_review_queue: () => ({ json: [] }),
    },
  })
}

type Who = 'visitor' | 'learner' | 'staff' | 'platform'
const O = `/o/${ORG.slug}`
const PAGES: { name: string; who: Who; path: string; then?: (page: Page) => Promise<unknown> }[] = [
  { name: 'front-page', who: 'visitor', path: '/' },
  { name: 'public-courses', who: 'visitor', path: '/catalog' },
  { name: 'course-details', who: 'visitor', path: `/courses/${COURSE.id}` },
  { name: 'sign-in', who: 'visitor', path: '/sign-in' },
  { name: 'learner-home', who: 'learner', path: '/learn' },
  { name: 'my-courses', who: 'learner', path: '/my-courses' },
  { name: 'lesson', who: 'learner', path: `/learn/courses/${COURSE.id}/lessons/${L2}` },
  { name: 'quiz-question', who: 'learner', path: `/learn/courses/${COURSE.id}/quizzes/${L5}`, then: (page) => page.getByRole('button', { name: 'Start quiz' }).click() },
  { name: 'organization-overview', who: 'staff', path: `${O}/manage` },
  { name: 'people', who: 'staff', path: `${O}/manage/members` },
  { name: 'teaching-courses', who: 'staff', path: `${O}/teach/courses` },
  { name: 'course-workspace', who: 'staff', path: `${O}/teach/courses/${COURSE.id}` },
  { name: 'learners', who: 'staff', path: `${O}/teach/learners` },
  { name: 'platform-overview', who: 'platform', path: '/admin' },
  { name: 'platform-reports', who: 'platform', path: '/admin/reports' },
]

/** The share of squares whose average colour differs, or 1 when the pictures have different sizes, and where they are. */
async function difference(page: Page, before: Buffer, after: Buffer) {
  const blank = await page.context().newPage()
  const result = await blank.evaluate(
    async ({ sources, square, far }) => {
      const [a, b] = await Promise.all(
        sources.map(async (src) => {
          const image = new Image()
          image.src = src
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.width
          canvas.height = image.height
          const context = canvas.getContext('2d')!
          context.drawImage(image, 0, 0)
          return context.getImageData(0, 0, image.width, image.height)
        }),
      )
      if (a.width !== b.width || a.height !== b.height) return { share: 1, where: `sizes ${a.width} x ${a.height} and ${b.width} x ${b.height}` }
      const averages = (image: ImageData) => {
        const columns = Math.ceil(image.width / square)
        const sums = new Float64Array(columns * Math.ceil(image.height / square) * 4)
        for (let y = 0; y < image.height; y++)
          for (let x = 0; x < image.width; x++) {
            const from = (y * image.width + x) * 4
            const to = (Math.floor(y / square) * columns + Math.floor(x / square)) * 4
            for (let c = 0; c < 3; c++) sums[to + c] += image.data[from + c]
            sums[to + 3]++
          }
        return sums
      }
      const [p, q] = [averages(a), averages(b)]
      const columns = Math.ceil(a.width / square)
      const rows = new Map<number, number[]>()
      let different = 0
      for (let i = 0; i < p.length; i += 4) {
        const off = Math.max(...[0, 1, 2].map((c) => Math.abs(p[i + c] - q[i + c]) / p[i + 3]))
        if (off <= far) continue
        different++
        const row = Math.floor(i / 4 / columns)
        rows.set(row, [...(rows.get(row) ?? []), ((i / 4) % columns) * square, Math.round(off)])
      }
      const where = [...rows].slice(0, 30).map(([row, found]) => {
        const across = found.filter((_, n) => n % 2 === 0)
        return `y ${row * square}: x ${Math.min(...across)}-${Math.max(...across) + square}, ${across.length} squares, up to ${Math.max(...found.filter((_, n) => n % 2 === 1))} off`
      })
      return { share: different / (p.length / 4), where: where.join('\n') }
    },
    { sources: [before, after].map((b) => `data:image/jpeg;base64,${b.toString('base64')}`), square: SQUARE, far: FAR },
  )
  await blank.close()
  return result
}

for (const [width, height] of [[1440, 900], [768, 1024], [390, 844]]) {
  for (const { name, who, path: address, then } of PAGES) {
    test(`${name} at ${width} px looks like its approved picture`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.clock.setFixedTime(NOW)
      // A quiz shows its answers in an order that depends on the attempt's random number.
      await page.addInitScript(() => (crypto.randomUUID = () => '00000000-0000-4000-8000-000000000001'))
      await setup(page, who)
      await page.goto(address)
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      await page.waitForLoadState('networkidle')
      await then?.(page)
      await page.evaluate(() => document.fonts.ready)
      await expect(page.getByText(/not available right now|Something went wrong/)).toHaveCount(0)
      const now = await page.screenshot({ type: 'jpeg', quality: 80, animations: 'disabled' })
      const file = path.join(FOLDER, `${name}-${width}.jpg`)
      if (process.env.APPROVE_PICTURES) {
        mkdirSync(FOLDER, { recursive: true })
        return writeFileSync(file, now)
      }
      expect(existsSync(file), `there is no approved picture ${path.basename(file)}`).toBe(true)
      const approved = readFileSync(file)
      const { share, where } = await difference(page, approved, now)
      if (share > SHARE) {
        await test.info().attach('approved', { body: approved, contentType: 'image/jpeg' })
        await test.info().attach('now', { body: now, contentType: 'image/jpeg' })
        writeFileSync(test.info().outputPath(`${name}-${width}-now.jpg`), now)
      }
      expect(share, `share of the page that looks different, at\n${where}\n`).toBeLessThanOrEqual(SHARE)
    })
  }
}
