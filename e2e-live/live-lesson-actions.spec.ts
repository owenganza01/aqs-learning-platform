import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn } from './mock-supabase.js'

// The owner's own try, 30 December 2026: "Mark as done" stood under the course list and the other two buttons at the
// far edge of the screen. All three belong to the lesson, so they line up with its text (Figma page 12, G).

const lessons = [1, 2, 3].map((n) => ({ ...COURSE.course_modules[0].lessons[0], id: `00000000-0000-4000-8000-00000000010${n}`, title: `Lesson number ${n}`, position: n, type: 'reading' }))
const THREE = { ...COURSE, course_modules: [{ ...COURSE.course_modules[0], lessons }] }

async function open(page: Page, width: number, done: string[] = [], course = THREE) {
  await page.setViewportSize({ width, height: 900 })
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables(),
      courses: () => ({ json: [course] }),
      enrollments: () => ({ json: [{ id: 'e', course_id: COURSE.id, status: 'active', source: 'self', enrolled_at: '2026-12-01T00:00:00Z', due_at: null, completed_at: null }] }),
      lesson_progress: () => ({ json: done.map((lesson_id) => ({ course_id: COURSE.id, lesson_id })) }),
      lesson_contents: () => ({ json: [{ lesson_id: lessons[1].id, body: 'Text of the lesson.', video_path: null, youtube_id: null }] }),
      lesson_resources: () => ({ json: [] }),
      course_instructor_names: () => ({ json: [] }),
      quizzes: () => ({ json: [] }),
    },
  })
  await page.goto(`/learn/courses/${COURSE.id}/lessons/${lessons[1].id}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Lesson number 2' })).toBeVisible()
  const box = async (name: string) => (await page.getByRole('region', { name: 'Page actions' }).getByText(name, { exact: true }).locator('xpath=ancestor-or-self::*[self::a or self::button][1]').boundingBox())!
  return { article: (await page.getByRole('article').boundingBox())!, previous: await box('Previous lesson'), mark: await box(done.length ? 'Completed' : 'Mark as done'), next: await box('Next lesson') }
}

for (const width of [1024, 1365, 1920]) {
  for (const done of [[], [lessons[1].id]]) {
    test(`at ${width} px the actions line up with the lesson${done.length ? ', once it is done too' : ''}`, async ({ page }) => {
      const { article, previous, mark, next } = await open(page, width, done)
      expect(Math.abs(previous.x - article.x), 'Previous starts where the text starts').toBeLessThanOrEqual(1)
      expect(Math.abs(next.x + next.width - (article.x + article.width)), 'Next ends where the text column ends').toBeLessThanOrEqual(1)
      const gap = next.x - (mark.x + mark.width)
      expect(gap, 'Mark as done stands right beside Next').toBeGreaterThan(0)
      expect(gap).toBeLessThanOrEqual(16)
      expect(Math.abs(mark.y - next.y), 'on one line').toBeLessThanOrEqual(1)
    })
  }
}

for (const width of [320, 390]) {
  test(`at ${width} px "Mark as done" keeps its own full row above the other two`, async ({ page }) => {
    const { previous, mark, next } = await open(page, width)
    expect(mark.width).toBeGreaterThanOrEqual(width - 34)
    expect(previous.y).toBeGreaterThanOrEqual(mark.y + mark.height)
    expect(Math.abs(previous.y - next.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(previous.width - next.width)).toBeLessThanOrEqual(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  })
}

test('the keyboard reaches them in the order they are read', async ({ page }) => {
  await open(page, 1365)
  await page.getByRole('link', { name: 'Previous lesson' }).focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Mark as done' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Next lesson' })).toBeFocused()
})

// Audit, 30 December 2026: on a phone held sideways, or at 400% zoom, the two bars left a strip of the lesson to read.
// The top bar scrolls away there. The actions stay at the bottom at every size (owner's decision).
async function afterScrolling(page: Page, width: number, height: number) {
  await open(page, width)
  await page.setViewportSize({ width, height })
  // Enough text to scroll through, whatever the window.
  await page.getByRole('article').evaluate((article) => { article.style.minHeight = '2000px' })
  await page.evaluate(() => window.scrollTo(0, 300))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(300)
  return { header: (await page.locator('header').first().boundingBox())!, actions: (await page.getByRole('region', { name: 'Page actions' }).boundingBox())! }
}

for (const [width, height] of [[667, 375], [844, 390], [1280, 360]]) {
  test(`in a low window of ${width} by ${height} the top bar scrolls away and the actions stay at the bottom`, async ({ page }) => {
    const { header, actions } = await afterScrolling(page, width, height)
    expect(header.y + header.height, 'the top bar is out of view').toBeLessThanOrEqual(0)
    expect(Math.abs(actions.y + actions.height - height), 'the actions end at the bottom of the window').toBeLessThanOrEqual(1)
    if (width < 1024) return
    // The course list moves up into the room the top bar left; its height limit stays the normal one.
    const list = page.getByRole('complementary', { name: 'Course content' })
    expect(await list.evaluate((el) => [getComputedStyle(el).top, getComputedStyle(el).maxHeight])).toEqual(['24px', `${height - 182}px`])
  })
}

test('in a window of the usual height the top bar stays in view', async ({ page }) => {
  expect((await afterScrolling(page, 1280, 900)).header.y).toBe(0)
})

const twelve = Array.from({ length: 12 }, (_, i) => lessons[i] ?? { ...lessons[0], id: `00000000-0000-4000-8000-0000000002${String(i).padStart(2, '0')}`, title: `Lesson number ${i + 1}`, position: i + 1 })
const TWELVE = { ...THREE, course_modules: [{ ...THREE.course_modules[0], lessons: twelve }] }

// At the top of the page the list starts below the top bar, so the taller limit of a scrolled page put its end under the actions.
for (const [width, height] of [[1280, 360], [1024, 400], [1280, 480]]) {
  test(`in a low window of ${width} by ${height}, at the top of the page, a long course list ends above the actions`, async ({ page }) => {
    await open(page, width, [], TWELVE)
    await page.setViewportSize({ width, height })
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    const list = page.getByRole('complementary', { name: 'Course content' })
    expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight), 'the list is longer than its limit').toBeGreaterThan(0)
    const box = (await list.boundingBox())!
    const actions = (await page.getByRole('region', { name: 'Page actions' }).boundingBox())!
    expect(box.y + box.height, 'the list ends above the actions').toBeLessThanOrEqual(actions.y)
  })
}

// Below 1024 px the list opens under the lesson and the page itself scrolls: a low window must not cut it.
test('in a low, narrow window the opened course list is shown in full', async ({ page }) => {
  await open(page, 667, [], TWELVE)
  await page.setViewportSize({ width: 667, height: 375 })
  await page.getByRole('button', { name: /course content/i }).click()
  const list = page.getByRole('complementary', { name: 'Course content' })
  await expect(list.getByText('Lesson number 12')).toBeVisible()
  const { full, shown } = await list.evaluate((el) => ({ full: el.scrollHeight, shown: el.clientHeight }))
  expect(full, 'the list is longer than the window').toBeGreaterThan(375)
  expect(shown, 'none of the list is cut').toBe(full)
})
