import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn } from './mock-supabase.js'

// The owner's own try, 30 December 2026: "Mark as done" stood under the course list and the other two buttons at the
// far edge of the screen. All three belong to the lesson, so they line up with its text (Figma page 12, G).

const lessons = [1, 2, 3].map((n) => ({ ...COURSE.course_modules[0].lessons[0], id: `00000000-0000-4000-8000-00000000010${n}`, title: `Lesson number ${n}`, position: n, type: 'reading' }))
const THREE = { ...COURSE, course_modules: [{ ...COURSE.course_modules[0], lessons }] }

async function open(page: Page, width: number, done: string[] = []) {
  await page.setViewportSize({ width, height: 900 })
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables(),
      courses: () => ({ json: [THREE] }),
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
