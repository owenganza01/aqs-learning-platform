import { expect, test, type Locator, type Page } from '@playwright/test'
import { settleAnimations } from '../e2e/settle-animations.js'
import { COURSE_ID, COURSE_URL, draft, lessonOf, openWorkspace, type AuthoringDb } from './authoring-db.js'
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

/* Issue 77: what an action did was said at the top of the panel, out of sight of its button. */
const WAITING = 'A correction of this text is already waiting for approval.'
const refused = (message: string): Handler => () => ({ status: 400, json: { code: 'P0001', message: `AQS: ${message}` } })
const attest = (page: Page) => page.getByLabel('I confirm this correction does not change the meaning.')
/** The distance from the bottom of the first to the top of the second. */
const gap = async (above: Locator, below: Locator) => {
  const [a, b] = [(await above.boundingBox())!, (await below.boundingBox())!]
  return b.y - (a.y + a.height)
}

for (const width of [1440, 390]) {
  test(`a refused approval stands under the buttons of its row at ${width} px`, async ({ page }) => {
    const s = published()
    s.corrections = ['l1', 'l2', 'l5', 'l7'].map((id) => correction('lesson_title', id))
    await open(page, s, { width, rpc: { decide_course_correction: refused('the text has changed since this correction was proposed; propose it again') } })
    const row = rows(page).last()
    const approve = row.getByRole('button', { name: 'Approve' })
    await approve.evaluate((b) => b.scrollIntoView({ block: 'center' }))
    await approve.click()
    const alert = panel(page).getByRole('alert')
    await expect(alert).toHaveCount(1)
    await expect(row.getByRole('alert')).toContainText('The text has changed since this correction was proposed')
    await settleAnimations(page)
    expect(await gap(approve, alert)).toBeCloseTo(8, 0)
    await expect(alert).toBeInViewport({ ratio: 1 })
    await expect(approve).toBeFocused()
  })

  test(`a refused proposal stands at the end of the form, and its result where the form was, at ${width} px`, async ({ page }) => {
    const s = published()
    s.corrections = ['l1', 'l2', 'l5', 'l7'].map((id) => correction('lesson_title', id))
    const answers = [refused('only a published course takes corrections'), () => ({ json: 'c9' })]
    await open(page, s, { width, rpc: { propose_course_correction: (request) => answers.shift()!(request) } })
    const suggest = panel(page).getByRole('button', { name: 'Suggest a correction' })
    await suggest.click()
    await page.getByLabel('Corrected text').fill('Cybersecurity essentials for everyday work')
    await attest(page).check()
    const propose = page.getByRole('button', { name: 'Propose correction' })
    await propose.evaluate((b) => b.scrollIntoView({ block: 'center' }))
    await propose.press('Enter')
    const alert = panel(page).getByRole('alert')
    await expect(alert).toContainText('Only a published course takes corrections')
    await settleAnimations(page)
    expect(await gap(propose, alert)).toBeCloseTo(16, 0)
    await expect(alert).toBeInViewport({ ratio: 1 })
    await expect(propose).toBeFocused()

    await propose.press('Enter')
    const done = panel(page).getByText('Correction proposed. Another person must approve it.')
    await expect(done).toBeVisible()
    await expect(alert).toHaveCount(0)
    await expect(page.getByRole('form', { name: 'New correction' })).toHaveCount(0)
    await settleAnimations(page)
    expect(await gap(suggest, done.locator('..'))).toBeCloseTo(16, 0)
    // The button that was pressed is gone, so its result is read and the keyboard goes on from there.
    await expect(page.locator(':focus')).toHaveText('Correction proposed. Another person must approve it.')
    // Nothing old stands under a new correction.
    await suggest.click()
    await expect(done).toHaveCount(0)
  })
}

test('the result of an approval is in its row, has the focus, and gives way to the next one', async ({ page }) => {
  const s = published()
  const [one, two] = [correction('lesson_title', 'l1'), correction('lesson_title', 'l2')]
  s.corrections = [one, two]
  await open(page, s, {
    rpc: {
      decide_course_correction: ({ body }) => {
        const { p_correction, p_approve } = body as { p_correction: string; p_approve: boolean }
        s.corrections = s.corrections.map((c) => ((c as typeof one).id === p_correction ? { ...(c as typeof one), status: p_approve ? 'applied' : 'declined', decided_by_name: 'Ada Learner' } : c))
        return { json: null }
      },
    },
  })
  const [second, first] = [rows(page).nth(0), rows(page).nth(1)]
  await first.getByRole('button', { name: 'Approve' }).press('Enter')
  await expect(first.getByText('Correction applied.')).toBeVisible()
  await expect(first.getByRole('button', { name: 'Approve' })).toHaveCount(0)
  await expect(page.locator(':focus')).toHaveText('Correction applied.')

  await second.getByRole('button', { name: 'Decline' }).click()
  const dialog = page.getByRole('dialog', { name: 'Decline this correction?' })
  await dialog.getByLabel('Reason for declining').fill('Changes the meaning')
  await dialog.getByRole('button', { name: 'Decline correction' }).click()
  await expect(second.getByText('Correction declined.')).toBeVisible()
  await expect(panel(page).getByText('Correction applied.')).toHaveCount(0)
  await expect(page.locator(':focus')).toHaveText('Correction declined.')
})

test('a text whose correction is already waiting says so at once, and nothing is sent', async ({ page }) => {
  const s = published()
  s.corrections = [correction('course_title', COURSE_ID), correction('course_summary', COURSE_ID, { status: 'declined', decline_reason: 'No' })]
  const mock = await open(page, s)
  await panel(page).getByRole('button', { name: 'Suggest a correction' }).click()
  const what = page.getByLabel('What to correct')
  await expect(what).toHaveAccessibleDescription(WAITING)
  await page.getByLabel('Corrected text').fill('Cybersecurity essentials for everyday work')
  await attest(page).check()
  const propose = page.getByRole('button', { name: 'Propose correction' })
  await expect(propose).toBeDisabled()
  expect(mock.calls.some((c) => c.name === 'propose_course_correction')).toBe(false)

  await what.selectOption({ label: 'Course summary' })
  await page.getByRole('dialog', { name: 'Discard this correction?' }).getByRole('button', { name: 'Discard text' }).click()
  await expect(panel(page).getByText(WAITING)).toHaveCount(0)
  await page.getByLabel('Corrected text').fill('Recognize common threats.')
  await expect(propose).toBeEnabled()
})

test('a list that could not be refreshed stays, with the result, and says it may be out of date', async ({ page }) => {
  const s = published()
  s.corrections = [correction('lesson_title', 'l1')]
  let down = false
  await open(page, s, {
    rpc: {
      course_corrections: () => (down ? { status: 500, json: { message: 'down' } } : { json: s.corrections }),
      decide_course_correction: () => {
        down = true
        s.corrections = [{ ...(s.corrections[0] as object), status: 'applied' }]
        return { json: null }
      },
    },
  })
  await rows(page).getByRole('button', { name: 'Approve' }).click()
  const notice = panel(page).getByText(/We couldn't refresh this page, so it may be out of date/)
  await expect(notice).toBeVisible()
  await expect(rows(page).getByText('Correction applied.')).toBeVisible()
  expect(await gap(notice, rows(page))).toBeGreaterThanOrEqual(0)
  down = false
  await panel(page).getByRole('button', { name: 'Try again' }).click()
  await expect(notice).toHaveCount(0)
  await expect(rows(page).getByText('Applied', { exact: true })).toBeVisible()
})
