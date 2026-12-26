import { expect, test, type Page } from '@playwright/test'
import { mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

/*
 * UAT-D03 (audit of 24 December 2026): after Move up or Move down in the course outline, keyboard
 * focus stays on the moved item's arrow (the other arrow when it reaches the top or bottom), the new
 * position is announced in a polite live region, and the order sent to the database is the new one.
 */

const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ABC Corporation', slug: 'abc', status: 'active' }
const ID = '00000000-0000-4000-8000-0000000000d1'
const URL = `/o/abc/teach/courses/${ID}`

const TITLES: Record<string, string> = { m1: 'Week one', m2: 'Week two', m3: 'Week three', l1: 'Fire exits', l2: 'Assembly points', l3: 'Final words' }

function state() {
  return { modules: ['m1', 'm2', 'm3'], lessons: ['l1', 'l2', 'l3'], fail: false, sent: [] as Array<{ fn: string; ids: string[] }> }
}
type State = ReturnType<typeof state>

async function setup(page: Page, s: State) {
  const lesson = (id: string, position: number) => ({
    id, title: TITLES[id], type: 'reading', position, is_preview: false, preview_requested_at: null,
    lesson_contents: [{ body: 'Some text.', video_path: null, youtube_id: null }], lesson_resources: [], quizzes: [],
  })
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'instructor' }], organizations: ORG }]),
      courses: () => ({ json: [{
        id: ID, org_id: ORG.id, owner_type: 'organization', title: 'Safety basics', slug: 'safety-basics', summary: 'A summary', thumbnail_path: null,
        status: 'draft', visibility: 'organization', enrollment_policy: 'assigned', publication_requested_at: null, publication_requested_by: null,
        created_by: USER.id, updated_at: '2026-10-27T00:00:00Z', published_at: null, course_staff: [{ user_id: USER.id }],
        course_modules: s.modules.map((id, position) => ({
          id, title: TITLES[id], position,
          lessons: id === 'm1' ? s.lessons.map((l, i) => lesson(l, i)) : [lesson(`${id}-only`, 0)].map((l) => ({ ...l, title: `${TITLES[id]} lesson` })),
        })),
      }] }),
      enrollments: () => ({ json: [] }),
    },
    rpc: {
      course_people: () => ({ json: [] }),
      reorder_course_modules: ({ body }) => {
        if (s.fail) return { status: 400, json: { code: 'P0001', message: 'AQS: the outline changed' } }
        s.modules = (body as { p_modules: string[] }).p_modules
        s.sent.push({ fn: 'modules', ids: s.modules })
        return { json: null }
      },
      reorder_lessons: ({ body }) => {
        s.lessons = (body as { p_lessons: string[] }).p_lessons
        s.sent.push({ fn: 'lessons', ids: s.lessons })
        return { json: null }
      },
    },
  })
  await page.goto(URL)
  await expect(page.getByRole('region', { name: 'Course modules' })).toBeVisible()
}

const outline = (page: Page) => page.getByRole('region', { name: 'Course modules' })
const arrow = (page: Page, title: string, dir: 'up' | 'down') => outline(page).getByRole('button', { name: `Move ${title} ${dir}`, exact: true })
const status = (page: Page) => outline(page).getByRole('status')
const moduleOrder = (page: Page) => outline(page).locator('ol > li > div > div > span:first-child')

test('a module moved down keeps focus on its Move down arrow and the new position is announced', async ({ page }) => {
  const s = state()
  await setup(page, s)
  await arrow(page, 'Week one', 'down').click()
  await expect(status(page)).toHaveText('Week one moved to position 2 of 3.')
  await expect(arrow(page, 'Week one', 'down')).toBeFocused()
  await expect(moduleOrder(page)).toHaveText(['Week two', 'Week one', 'Week three'])
  expect(s.sent).toEqual([{ fn: 'modules', ids: ['m2', 'm1', 'm3'] }])
})

test('a module moved up by keyboard keeps focus, and at the top focus moves to its other arrow', async ({ page }) => {
  const s = state()
  await setup(page, s)
  await arrow(page, 'Week three', 'up').focus()
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText('Week three moved to position 2 of 3.')
  await expect(arrow(page, 'Week three', 'up')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(status(page)).toHaveText('Week three moved to position 1 of 3.')
  // First place: Move up is unavailable now, so focus goes to the same module's Move down, never elsewhere.
  await expect(arrow(page, 'Week three', 'up')).toBeDisabled()
  await expect(arrow(page, 'Week three', 'down')).toBeFocused()
  await expect(moduleOrder(page)).toHaveText(['Week three', 'Week one', 'Week two'])
  expect(s.sent.map((c) => c.ids)).toEqual([['m1', 'm3', 'm2'], ['m3', 'm1', 'm2']])
})

test('a lesson moved up and down keeps focus on its arrows; at the bottom focus moves to Move up', async ({ page }) => {
  const s = state()
  await setup(page, s)
  await arrow(page, 'Assembly points', 'up').focus()
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText('Assembly points moved to position 1 of 3 in Week one.')
  await expect(arrow(page, 'Assembly points', 'down')).toBeFocused() // top reached: the other arrow
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText('Assembly points moved to position 2 of 3 in Week one.')
  await expect(arrow(page, 'Assembly points', 'down')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText('Assembly points moved to position 3 of 3 in Week one.')
  await expect(arrow(page, 'Assembly points', 'down')).toBeDisabled()
  await expect(arrow(page, 'Assembly points', 'up')).toBeFocused()
  expect(s.sent.map((c) => c.ids)).toEqual([['l2', 'l1', 'l3'], ['l1', 'l2', 'l3'], ['l1', 'l3', 'l2']])
})

test('focus never lands on a hidden element after a move', async ({ page }) => {
  await setup(page, state())
  await arrow(page, 'Fire exits', 'down').focus()
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText('Fire exits moved to position 2 of 3 in Week one.')
  const focused = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    return { label: el?.querySelector('[aria-label]')?.getAttribute('aria-label') ?? el?.textContent, visible: !!el && el.offsetParent !== null }
  })
  expect(focused).toEqual({ label: 'Move Fire exits down', visible: true })
})

test('the first and last arrows stay unavailable, and a refused move keeps focus and announces nothing', async ({ page }) => {
  const s = state()
  await setup(page, s)
  await expect(arrow(page, 'Week one', 'up')).toBeDisabled()
  await expect(arrow(page, 'Week three', 'down')).toBeDisabled()
  await expect(arrow(page, 'Fire exits', 'up')).toBeDisabled()
  await expect(arrow(page, 'Final words', 'down')).toBeDisabled()
  s.fail = true
  await arrow(page, 'Week two', 'down').focus()
  await page.keyboard.press('Enter')
  await expect(outline(page).getByRole('alert')).toBeVisible()
  await expect(arrow(page, 'Week two', 'down')).toBeFocused()
  await expect(status(page)).toHaveText('')
  await expect(moduleOrder(page)).toHaveText(['Week one', 'Week two', 'Week three'])
})
