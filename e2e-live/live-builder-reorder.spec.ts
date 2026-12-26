import { expect, test, type Page } from '@playwright/test'
import { mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

/*
 * UAT-D03, in the course workspace: a module or lesson is moved from its menu, by dragging, or to another
 * module. Keyboard focus stays on the moved item's menu button, the new position is announced in a polite live
 * region, and the order sent to the database is the new one.
 */

const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ABC Corporation', slug: 'abc', status: 'active' }
const ID = '00000000-0000-4000-8000-0000000000d1'
const URL = `/o/abc/teach/courses/${ID}`

const TITLES: Record<string, string> = { m1: 'Week one', m2: 'Week two', m3: 'Week three', l1: 'Fire exits', l2: 'Assembly points', l3: 'Final words', 'm2-only': 'Week two lesson', 'm3-only': 'Week three lesson' }

function state() {
  return { modules: ['m1', 'm2', 'm3'], lessons: ['l1', 'l2', 'l3'], fail: false, others: ['m2-only'], sent: [] as Array<{ fn: string; ids: string[] }> }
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
          lessons: (id === 'm1' ? s.lessons : id === 'm2' ? s.others : ['m3-only']).map((l, i) => lesson(l, i)),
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
        if ((body as { p_module: string }).p_module !== 'm1') {
          s.others = (body as { p_lessons: string[] }).p_lessons
          s.sent.push({ fn: 'lessons of m2', ids: s.others })
          return { json: null }
        }
        s.lessons = (body as { p_lessons: string[] }).p_lessons
        s.sent.push({ fn: 'lessons', ids: s.lessons })
        return { json: null }
      },
      move_lesson: ({ body }) => {
        const { p_lesson, p_module } = body as { p_lesson: string; p_module: string }
        s.sent.push({ fn: `move to ${p_module}`, ids: [p_lesson] })
        s.lessons = s.lessons.filter((id) => id !== p_lesson)
        s.others.push(p_lesson)
        return { json: null }
      },
    },
  })
  await page.goto(URL)
  await expect(page.getByRole('region', { name: 'Course modules' })).toBeVisible()
}

const outline = (page: Page) => page.getByRole('region', { name: 'Course modules' })
const more = (page: Page, item: string) => outline(page).getByRole('button', { name: `Actions for ${item}`, exact: true })
const action = (page: Page, name: string) => page.getByRole('menuitem', { name })
const status = (page: Page) => outline(page).locator('p[role="status"]')
const moduleOrder = (page: Page) => outline(page).getByRole('button', { name: /^\d\. / })
const rows = (page: Page, module: string) => outline(page).getByRole('listitem').filter({ has: page.getByRole('button', { name: `Actions for the module ${module}` }) }).getByRole('listitem')

test('a module moved from its menu keeps focus on that menu, and the new position is announced', async ({ page }) => {
  const s = state()
  await setup(page, s)
  await more(page, 'the module Week one').click()
  await action(page, 'Move down').click()
  await expect(status(page)).toHaveText('Week one moved to position 2 of 3.')
  await expect(more(page, 'the module Week one')).toBeFocused()
  await expect(moduleOrder(page)).toHaveText(['1. Week two', '2. Week one', '3. Week three'])
  expect(s.sent).toEqual([{ fn: 'modules', ids: ['m2', 'm1', 'm3'] }])
})

test('by keyboard a lesson goes up and down; at the ends the menu says why it can go no further', async ({ page }) => {
  const s = state()
  await setup(page, s)
  const menu = more(page, 'Assembly points')
  await menu.focus()
  await page.keyboard.press('Enter')
  await expect(action(page, 'Rename')).toBeFocused()
  await page.keyboard.press('m') // the first letter goes to "Move up"
  await expect(action(page, 'Move up')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText('Assembly points moved to position 1 of 3 in Week one.')
  await expect(menu).toBeFocused()
  await page.keyboard.press('ArrowDown')
  // First place: "Move up" stays in the menu with the reason, and choosing it does nothing.
  await expect(action(page, 'Move up')).toHaveAttribute('aria-disabled', 'true')
  await expect(action(page, 'Move up')).toContainText('It is the first in its module.')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  expect(s.sent).toHaveLength(1)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText('Assembly points moved to position 2 of 3 in Week one.')
  await expect(menu).toBeFocused()
  expect(s.sent.map((c) => c.ids)).toEqual([['l2', 'l1', 'l3'], ['l1', 'l2', 'l3']])
})

test('Escape and Tab close the menu and leave focus where it was', async ({ page }) => {
  await setup(page, state())
  await more(page, 'Fire exits').click()
  await expect(page.getByRole('menu', { name: 'Actions for Fire exits' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(more(page, 'Fire exits')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(action(page, 'Delete lesson…')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('menu')).toHaveCount(0)
})

test('a lesson goes to another module, with focus on its menu there', async ({ page }) => {
  const s = state()
  await setup(page, s)
  await more(page, 'Fire exits').click()
  await action(page, 'Move to another module…').click()
  const dialog = page.getByRole('dialog', { name: 'Move “Fire exits”' })
  await dialog.getByRole('radio', { name: 'Week two' }).check()
  await dialog.getByRole('button', { name: 'Move lesson' }).click()
  await expect(status(page)).toHaveText('Fire exits moved to position 2 of 2 in Week two.')
  await expect(more(page, 'Fire exits')).toBeFocused()
  expect(s.sent).toEqual([{ fn: 'move to m2', ids: ['l1'] }])
})

test('dragging a lesson changes its place, also into another module', async ({ page }) => {
  const s = state()
  await setup(page, s)
  await rows(page, 'Week one').nth(0).dragTo(rows(page, 'Week one').nth(2), { targetPosition: { x: 60, y: 35 } })
  await expect(status(page)).toHaveText('Fire exits moved to position 3 of 3 in Week one.')
  await rows(page, 'Week one').nth(0).dragTo(rows(page, 'Week two').nth(0), { targetPosition: { x: 60, y: 3 } })
  await expect(status(page)).toHaveText('Assembly points moved to position 1 of 2 in Week two.')
  expect(s.sent).toEqual([
    { fn: 'lessons', ids: ['l2', 'l3', 'l1'] },
    { fn: 'move to m2', ids: ['l2'] },
    { fn: 'lessons of m2', ids: ['l2', 'm2-only'] },
  ])
})

test('a refused move keeps the order and focus, says why, and announces nothing', async ({ page }) => {
  const s = state()
  await setup(page, s)
  s.fail = true
  await more(page, 'the module Week two').click()
  await action(page, 'Move down').click()
  await expect(outline(page).getByRole('alert')).toBeVisible()
  await expect(more(page, 'the module Week two')).toBeFocused()
  await expect(status(page)).toHaveText('')
  await expect(moduleOrder(page)).toHaveText(['1. Week one', '2. Week two', '3. Week three'])
})
