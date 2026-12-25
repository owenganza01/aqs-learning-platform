import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn } from './mock-supabase.js'

// Presentation readiness V3 (owner approval, 20 November 2026): the course filters stay inside the page at every
// width, on whole lines. Redesign (25 December 2026): they are on My courses only, not on Home as well.
// MOCKED Supabase API, synthetic data only.

async function openMyCourses(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 })
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables(),
      courses: () => ({ json: [COURSE] }),
      course_instructor_names: () => ({ json: [{ display_name: 'Dr. Amara N.' }] }),
      enrollments: () => ({
        json: [{ id: 'en1', course_id: COURSE.id, status: 'active', source: 'self', enrolled_at: '2026-10-20T00:00:00Z', due_at: null, completed_at: null }],
      }),
      lesson_progress: () => ({ json: [] }),
    },
  })
  await page.goto('/my-courses')
  await expect(page.getByRole('heading', { level: 1, name: 'My courses' })).toBeVisible()
  await expect(page.getByRole('tab')).toHaveCount(5)
}

/** Where each filter sits. */
async function measure(page: Page) {
  return page.evaluate(() => {
    const tabs = [...document.querySelectorAll('[role="tablist"][aria-label="Filter my courses by status"] [role="tab"]')].map((t) => t.getBoundingClientRect())
    return {
      lines: new Set(tabs.map((t) => Math.round(t.top))).size,
      left: Math.min(...tabs.map((t) => t.left)),
      right: Math.max(...tabs.map((t) => t.right)),
      headingLeft: document.querySelector('h1')!.getBoundingClientRect().left,
      noSideScroll: document.documentElement.scrollWidth <= window.innerWidth,
    }
  })
}

for (const width of [360, 390, 430]) {
  test(`V3 at ${width} px: the five filters stay inside the page and line up with the heading`, async ({ page }) => {
    await openMyCourses(page, width)
    const m = await measure(page)
    expect(m.lines).toBeLessThanOrEqual(3)
    expect(Math.abs(m.left - m.headingLeft)).toBeLessThan(1)
    expect(m.right).toBeLessThanOrEqual(width)
    expect(m.noSideScroll).toBe(true)
  })
}

for (const width of [768, 1440]) {
  test(`V3 at ${width} px: the filters stay on one line and the page does not scroll sideways`, async ({ page }) => {
    await openMyCourses(page, width)
    const m = await measure(page)
    expect(m.lines).toBe(1)
    expect(m.noSideScroll).toBe(true)
  })
}
