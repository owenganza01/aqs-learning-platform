import { expect, test, type Page } from '@playwright/test'
import { COURSE_URL, draft, lessonOf, openWorkspace, type AuthoringDb } from './authoring-db.js'
import type { Handler } from './mock-supabase.js'

/* Corrections to a published course (P4, G4), in Review and publish. The database's own rules are proven by pgTAP 075. */

const panel = (page: Page) => page.getByRole('region', { name: 'Corrections' })
const rows = (page: Page) => panel(page).getByRole('listitem')

let count = 0
/** One correction as course_corrections answers it, proposed by someone else and waiting. */
const correction = (target: string, target_id: string, rest: Record<string, unknown> = {}) => ({
  id: `c${++count}`, target, target_id, old_text: 'Old words', new_text: 'New words', reason: 'typo', note: '', status: 'pending', reverts_id: null, reverted_by_id: null,
  proposed_by_name: 'Grace Uwase', proposed_by_me: false, proposed_at: '2026-12-22T09:00:00Z', decided_by_name: null, decided_at: null, decline_reason: null, ...rest,
})

/** A published course; the person is on its staff and is an Organization Admin, unless the test says otherwise. */
function published(changes: Partial<AuthoringDb> = {}): AuthoringDb {
  const s = draft({ roles: ['instructor', 'org_admin'], ...changes })
  s.course.status = 'published'
  return s
}
const open = async (page: Page, s: AuthoringDb, { width = 1440, rpc = {} }: { width?: number; rpc?: Record<string, Handler> } = {}) => {
  await page.setViewportSize({ width, height: 900 })
  const mock = await openWorkspace(page, s, `${COURSE_URL}?tab=review`, { rpc })
  await expect(page.getByRole('heading', { name: 'Corrections', exact: true })).toBeVisible()
  return mock
}

/* Issue 78: every row said only "Lesson title". */
test('each correction says which text it is about, in the words of the form', async ({ page }) => {
  const s = published()
  s.corrections = [
    correction('lesson_title', 'l1'),
    correction('lesson_title', 'l2', { reverts_id: 'c0' }),
    correction('lesson_body', 'l3'),
    correction('module_title', 'm2'),
    correction('course_summary', 'd1'),
    correction('lesson_title', 'deleted'),
  ]
  await open(page, s)
  // The newest is first.
  await expect(rows(page).locator('strong')).toHaveText([
    'Lesson title',
    'Course summary',
    'Module: Protecting your accounts',
    'Lesson text: A phishing attempt, step by step',
    'Revert: Lesson title: Spotting suspicious messages',
    'Lesson title: How attackers think',
  ])
})

test('a long name without spaces stays inside the panel on a phone', async ({ page }) => {
  const s = published()
  lessonOf(s, 'l1').title = 'Arbeitsschutzunterweisung'.repeat(6)
  s.corrections = [correction('lesson_title', 'l1')]
  await open(page, s, { width: 390 })
  const name = rows(page).locator('strong')
  await expect(name).toContainText('Arbeitsschutzunterweisung')
  const [inner, outer] = [(await name.boundingBox())!, (await rows(page).boundingBox())!]
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + 0.5)
  // The badge moves to its own line.
  expect((await rows(page).getByText('Waiting for approval').boundingBox())!.y).toBeGreaterThanOrEqual(inner.y + inner.height)
})
