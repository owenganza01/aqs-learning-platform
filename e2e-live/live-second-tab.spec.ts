import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { settleAnimations } from '../e2e/settle-animations.js'
import { COURSE_URL, draft, lessonOf, openWorkspace, type AuthoringDb } from './authoring-db.js'
import type { Mock } from './mock-supabase.js'

/*
 * Issue 84: a lesson that was saved somewhere else since it was opened is not replaced without a question. The
 * other tab is the small database itself: the test changes it behind the page. pgTAP 440 proves the real rule.
 */

const SAVED = 'This lesson has a newer version, so your changes are not saved yet.'
const MINE = 'My own text.\n\n- with a list'
const THEIRS = 'Their text.\n\n- kept as typed\n- with its lines'

const title = (page: Page) => page.getByLabel('Lesson title')
const text = (page: Page) => page.getByLabel('Lesson text')
const bar = (page: Page) => page.getByRole('group', { name: 'Save changes' })
const save = (page: Page) => bar(page).getByRole('button', { name: 'Save lesson' })
const question = (page: Page) => page.getByRole('dialog', { name: 'Replace the newer version?' })
const answer = (page: Page, name: string) => question(page).getByRole('button', { name }).click()
const views = (page: Page) => page.getByRole('group', { name: /^Write/ }).getByRole('button')
const sent = (mock: Mock, name: string) => mock.calls.filter((c) => c.name === name).map((c) => c.body)

async function noAxeIssues(page: Page) {
  await settleAnimations(page)
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map((v) => v.id)).toEqual([])
}

/** A draft with lesson l1 open. */
async function open(page: Page, { width = 1440, lesson = 'l1' } = {}) {
  await page.setViewportSize({ width, height: 900 })
  const s = draft()
  lessonOf(s, 'l1').body = 'First text.'
  const mock = await openWorkspace(page, s, `${COURSE_URL}?lesson=${lesson}`)
  await expect(title(page)).toHaveValue(lessonOf(s, lesson).title)
  return { s, mock, l: lessonOf(s, lesson) }
}
/** Anything that reads the course again while the person is typing. */
async function refresh(page: Page, s: AuthoringDb) {
  const before = s.modules.length
  await page.getByRole('button', { name: 'Add module' }).click()
  await page.getByRole('dialog', { name: 'Add a module' }).getByLabel('Module title').fill('Week two')
  await page.getByRole('dialog', { name: 'Add a module' }).getByRole('button', { name: 'Add module' }).click()
  await expect(page.getByText('Week two').first()).toBeVisible()
  expect(s.modules.length).toBe(before + 1)
}

test('a lesson that nobody else changed is saved without a question', async ({ page }) => {
  const { mock, l } = await open(page)
  await title(page).fill('New title')
  await text(page).fill(MINE)
  await save(page).click()
  await expect(bar(page)).toContainText('Lesson saved.')
  await expect(question(page)).toHaveCount(0)
  expect(l).toMatchObject({ title: 'New title', body: MINE })
  expect(sent(mock, 'rename_lesson')).toEqual([{ p_lesson: 'l1', p_title: 'New title', p_expected: 'How attackers think' }])
  expect(sent(mock, 'set_lesson_body')).toEqual([{ p_lesson: 'l1', p_body: MINE, p_expected: 'First text.' }])
  // Again, from the version that was just saved.
  await text(page).fill('Once more')
  await save(page).click()
  await expect.poll(() => l.body).toBe('Once more')
  await expect(question(page)).toHaveCount(0)
})

for (const width of [1440, 390])
  test(`a text saved elsewhere: the question, and "Replace it" at ${width} px`, async ({ page }) => {
    const { l, mock } = await open(page, { width })
    await text(page).fill(MINE)
    l.body = THEIRS
    await save(page).click()
    await expect(question(page)).toContainText('This lesson was saved in another tab or by someone else after you opened it. Saving yours replaces that version, and it can\'t be brought back.')
    await expect(question(page).getByRole('button')).toHaveText(['Keep editing', 'Replace it', 'See the saved version'])
    await expect(question(page).getByRole('button', { name: 'Keep editing' })).toBeFocused()
    expect(l.body).toBe(THEIRS)
    await noAxeIssues(page)
    await answer(page, 'Replace it')
    await expect(bar(page)).toContainText('Lesson saved.')
    expect(l.body).toBe(MINE)
    await expect(text(page)).toHaveValue(MINE)
    await expect(views(page)).toHaveText(['Write', 'Preview'])
    expect(sent(mock, 'set_lesson_body').at(-1)).toMatchObject({ p_expected: THEIRS })
    // The next save starts from there.
    await text(page).fill('Once more')
    await save(page).click()
    await expect.poll(() => l.body).toBe('Once more')
    await expect(question(page)).toHaveCount(0)
  })

test('"Keep editing" and Escape keep both versions, say so, and the next save asks again', async ({ page }) => {
  const { l } = await open(page)
  await text(page).fill(MINE)
  l.body = THEIRS
  await save(page).click()
  await answer(page, 'Keep editing')
  await expect(question(page)).toHaveCount(0)
  await expect(bar(page).getByRole('alert')).toHaveText(SAVED)
  await expect(bar(page)).toContainText('Unsaved changes')
  await expect(text(page)).toHaveValue(MINE)
  // The keyboard goes on from the bar.
  await expect(bar(page).getByText('Unsaved changes')).toBeFocused()
  await text(page).fill(`${MINE}\n- and more`)
  await save(page).click()
  await expect(question(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(question(page)).toHaveCount(0)
  await expect(bar(page).getByRole('alert')).toHaveText(SAVED)
  expect(l.body).toBe(THEIRS)
})

for (const width of [1440, 390])
  test(`"See the saved version" opens it beside Write and Preview, and Discard takes it, at ${width} px`, async ({ page }) => {
    const { l } = await open(page, { width })
    await text(page).fill(MINE)
    l.body = THEIRS
    await save(page).click()
    await answer(page, 'See the saved version')
    await expect(views(page)).toHaveText(['Write', 'Preview', 'Saved'])
    await expect(views(page).nth(2)).toHaveAttribute('aria-pressed', 'true')
    const heading = page.getByText('Lesson text, the saved version')
    await expect(heading).toBeFocused()
    await expect(heading).toBeInViewport()
    await expect(page.getByText('To use this version, choose Discard. To use parts of it, copy them into your text under Write.')).toBeVisible()
    // Exactly as it was typed, so a copied part keeps its list.
    expect(await page.getByText('Their text.').evaluate((e) => (e as HTMLElement).innerText)).toBe(THEIRS)
    await noAxeIssues(page)
    // The heading and the switch don't cover each other, and nothing is wider than the page.
    const [a, b] = [(await heading.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().toJSON() })) as DOMRect, (await page.getByRole('group', { name: /^Write/ }).boundingBox())!]
    expect(a.right <= b.x || a.top >= b.y + b.height).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
    await views(page).nth(0).click()
    await expect(text(page)).toHaveValue(MINE)
    await views(page).nth(2).click()
    await expect(views(page).nth(2)).toBeFocused()
    await bar(page).getByRole('button', { name: 'Discard' }).click()
    await expect(text(page)).toHaveValue(THEIRS)
    await expect(views(page)).toHaveText(['Write', 'Preview'])
    await expect(bar(page)).toContainText('Changes discarded.')
    await text(page).fill('From theirs')
    await save(page).click()
    await expect.poll(() => l.body).toBe('From theirs')
    await expect(question(page)).toHaveCount(0)
  })

test('the description of a video has the same question and its own heading', async ({ page }) => {
  const { l } = await open(page, { lesson: 'l3' })
  await page.getByLabel('Description', { exact: true }).fill('Mine')
  l.body = ''
  await save(page).click()
  await answer(page, 'See the saved version')
  await expect(page.getByText('Description, the saved version')).toBeFocused()
  await expect(page.getByText('Nothing written yet.')).toBeVisible()
})

test('only the title: the question names the other title', async ({ page }) => {
  const { s, l, mock } = await open(page)
  await title(page).fill('My title')
  l.title = 'Their title'
  await save(page).click()
  await expect(question(page)).toContainText('The lesson title was changed to “Their title” in another tab or by someone else. Saving yours replaces it.')
  await expect(question(page).getByRole('button')).toHaveText(['Keep editing', 'Replace it'])
  await answer(page, 'Keep editing')
  await expect(bar(page).getByRole('alert')).toHaveText(SAVED)
  await expect(title(page)).toHaveValue('My title')
  await save(page).click()
  await answer(page, 'Replace it')
  await expect.poll(() => lessonOf(s, 'l1').title).toBe('My title')
  expect(sent(mock, 'rename_lesson').at(-1)).toMatchObject({ p_expected: 'Their title' })
  expect(sent(mock, 'set_lesson_body')).toEqual([])
})

test('a change of the other field is no reason to ask', async ({ page }) => {
  const { l } = await open(page)
  await title(page).fill('My title')
  l.body = THEIRS
  await save(page).click()
  await expect(bar(page)).toContainText('Lesson saved.')
  expect(l).toMatchObject({ title: 'My title', body: THEIRS })
  await expect(text(page)).toHaveValue(THEIRS)
})

test('title and text both changed: one question for the lesson', async ({ page }) => {
  const { l } = await open(page)
  await title(page).fill('My title')
  await text(page).fill(MINE)
  Object.assign(l, { title: 'Their title', body: THEIRS })
  await save(page).click()
  await expect(question(page)).toContainText('This lesson was saved in another tab or by someone else')
  expect(l).toMatchObject({ title: 'Their title', body: THEIRS })
  await answer(page, 'Replace it')
  await expect(bar(page)).toContainText('Lesson saved.')
  await expect(question(page)).toHaveCount(0)
  expect(l).toMatchObject({ title: 'My title', body: MINE })
})

test('a version saved while the question was open is asked about too', async ({ page }) => {
  const { l } = await open(page)
  await text(page).fill(MINE)
  l.body = THEIRS
  await save(page).click()
  await expect(question(page)).toBeVisible()
  l.body = 'A third text.'
  await answer(page, 'Replace it')
  await answer(page, 'See the saved version')
  await expect(page.getByText('A third text.')).toBeVisible()
  expect(l.body).toBe('A third text.')
})

test('the same save sent again after a lost reply needs no question', async ({ page }) => {
  const { l } = await open(page)
  await text(page).fill(MINE)
  let lost = 0
  await page.route('**/rest/v1/rpc/set_lesson_body', async (route) => {
    if (lost++ > 0) return route.fallback()
    l.body = MINE // It arrived; only the answer is lost.
    await route.abort('connectionreset')
  })
  await save(page).click()
  await expect(bar(page).getByRole('alert')).toHaveText('Something went wrong. Please try again.')
  await save(page).click()
  await expect(bar(page)).toContainText('Lesson saved.')
  await expect(question(page)).toHaveCount(0)
  expect(lost).toBe(2)
})

test('a refresh that finds the newer version first says nothing, and the next save asks', async ({ page }) => {
  const { s, l, mock } = await open(page)
  await text(page).fill(MINE)
  l.body = THEIRS
  await refresh(page, s)
  await expect(text(page)).toHaveValue(MINE)
  await expect(question(page)).toHaveCount(0)
  await expect(views(page)).toHaveText(['Write', 'Preview'])
  await expect(bar(page).getByRole('alert')).toHaveCount(0)
  await save(page).click()
  await expect(question(page)).toBeVisible()
  expect(sent(mock, 'set_lesson_body')).toEqual([])
  await answer(page, 'Replace it')
  await expect.poll(() => l.body).toBe(MINE)
})

test('when the newer version can’t be read, the save bar says it, and the next save asks', async ({ page }) => {
  const { l } = await open(page)
  await text(page).fill(MINE)
  l.body = THEIRS
  await page.route('**/rest/v1/courses?**', (route) => route.fulfill({ status: 400, json: { message: 'down' } }))
  await save(page).click()
  await expect(bar(page).getByRole('alert')).toHaveText(SAVED)
  await expect(question(page)).toHaveCount(0)
  await expect(text(page)).toHaveValue(MINE)
  await page.unroute('**/rest/v1/courses?**')
  await save(page).click()
  await expect(question(page)).toBeVisible()
})

test('"Save and continue" asks above the leave question; only replacing leaves', async ({ page }) => {
  const { l } = await open(page)
  const leave = page.getByRole('dialog', { name: 'Leave without saving?' })
  const next = page.getByRole('button', { name: /^Spotting suspicious messages/ })
  await text(page).fill(MINE)
  l.body = THEIRS
  await next.click()
  await leave.getByRole('button', { name: 'Save and continue' }).click()
  await expect(question(page).getByRole('button', { name: 'Keep editing' })).toBeFocused()
  await answer(page, 'Keep editing')
  await expect(leave).toHaveCount(0)
  await expect(text(page)).toHaveValue(MINE)
  await expect(bar(page).getByRole('alert')).toHaveText(SAVED)
  await next.click()
  await leave.getByRole('button', { name: 'Save and continue' }).click()
  await answer(page, 'See the saved version')
  await expect(leave).toHaveCount(0)
  await expect(page.getByText('Lesson text, the saved version')).toBeFocused()
  await next.click()
  await leave.getByRole('button', { name: 'Save and continue' }).click()
  await answer(page, 'Replace it')
  await expect(title(page)).toHaveValue('Spotting suspicious messages')
  expect(l.body).toBe(MINE)
})

test('the course page sends no access setting, and the access choice no title or summary', async ({ page }) => {
  const s = draft()
  const mock = await openWorkspace(page, s, `${COURSE_URL}?tab=page`)
  await page.getByLabel('Summary').fill('A new summary.')
  s.course.title = 'Renamed in another tab'
  s.course.visibility = 'public'
  await bar(page).getByRole('button', { name: 'Save course page' }).click()
  await expect(bar(page)).toContainText('Course page saved.')
  expect(s.course).toMatchObject({ title: 'Renamed in another tab', summary: 'A new summary.', visibility: 'public' })
  await page.getByRole('tab', { name: 'Access' }).click()
  await page.getByLabel('Everyone can find it and join').check()
  s.course.summary = 'Written in another tab.'
  await bar(page).getByRole('button', { name: 'Save access' }).click()
  await expect(bar(page)).toContainText('Access saved.')
  expect(s.course).toMatchObject({ title: 'Renamed in another tab', summary: 'Written in another tab.', visibility: 'public', enrollment_policy: 'open' })
  expect(sent(mock, 'update_course_details')).toMatchObject([{ p_title: null, p_summary: 'A new summary.', p_visibility: null, p_enrollment_policy: null }, { p_title: null, p_summary: null, p_visibility: 'public', p_enrollment_policy: 'open' }])
})
