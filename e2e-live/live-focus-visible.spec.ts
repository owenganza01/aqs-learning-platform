import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn } from './mock-supabase.js'

/*
 * Where the keyboard is can always be seen (audit, 30 December 2026): on the menu link of the page you are on, and in
 * Windows contrast themes, which draw no shadows. MOCKED Supabase API, synthetic data.
 */
const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Test Org', slug: 'abc', status: 'active' }
const member = (role: string) => [{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role }], organizations: ORG }]

const focusedShadow = (page: Page) => page.evaluate(() => getComputedStyle(document.activeElement!).boxShadow)

test('the menu link of the current page shows the keyboard focus', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: { ...sessionTables(member('learner')), courses: () => ({ json: [COURSE] }), enrollments: () => ({ json: [] }), lesson_progress: () => ({ json: [] }) } })
  await page.goto('/my-courses')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const current = page.getByRole('complementary').or(page.getByRole('navigation')).locator('a[aria-current="page"]').first()
  for (let i = 0; i < 15 && !(await current.evaluate((link) => link === document.activeElement)); i += 1) await page.keyboard.press('Tab')
  await expect(current).toBeFocused()
  expect(await focusedShadow(page)).not.toBe('none')
})

/* ------------------------------------------------------------------------------------------ contrast themes */

const LESSON = '00000000-0000-4000-8000-0000000000e4'
const QUIZ = {
  id: 'q1', lesson_id: LESSON, pass_mark: 70, max_attempts: 3, retake_after_pass: false, reveal_policy: 'after_final_attempt',
  quiz_questions: [{ id: 'qa', prompt: 'Where do you meet?', type: 'single', position: 0, quiz_options: [{ id: 'a1', label: 'Assembly point', position: 0 }, { id: 'a2', label: 'Lift', position: 1 }] }],
}
const QUIZ_COURSE = { ...COURSE, course_modules: [{ id: 'm1', title: 'Start here', position: 0, lessons: [{ id: LESSON, title: 'Final quiz', type: 'quiz', position: 0, is_preview: false }] }] }

async function open(page: Page, path: string, role: string | null = 'org_admin', course: object = COURSE) {
  if (role) await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables(role ? member(role) : []),
      courses: () => ({ json: [course], headers: { 'Content-Range': '0-0/1' } }),
      enrollments: () => ({ json: [{ id: 'e1', course_id: COURSE.id, status: 'active', source: 'self', enrolled_at: '2026-12-01T00:00:00Z', due_at: null, completed_at: null }] }),
      invitations: () => ({ json: [] }),
      lesson_progress: () => ({ json: [] }),
      quizzes: () => ({ json: [QUIZ] }),
      quiz_attempts: () => ({ json: [] }),
      course_instructor_names: () => ({ json: [] }),
    },
    rpc: {
      organization_members: () => ({ json: [{ user_id: 'u1', full_name: 'Test Member', email: 'member@example.test', roles: ['learner'], member_since: '2026-12-01T00:00:00Z' }] }),
      organization_suspended_members: () => ({ json: [] }),
      organization_domains: () => ({ json: [] }),
      certificate_templates: () => ({ json: [] }),
      org_certificates: () => ({ json: [] }),
      my_certificates: () => ({ json: [] }),
      my_quiz_status: () => ({ json: [{ attempts_used: 0, attempts_left: 3, best_score: null, passed: false, answers_revealed: false }] }),
      claim_domain_membership: () => ({ json: { status: 'not_eligible' } }),
    },
  })
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

/** The widest solid outline that shows where the focus is: on the control, on a card drawn by the control, or on its label. */
const focusOutline = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement
    if (!at || at === document.body) return null
    const width = (style: CSSStyleDeclaration) => (style.outlineStyle === 'solid' ? parseFloat(style.outlineWidth) : 0)
    const hidden = at.classList.contains('visually-hidden')
    const drawn = [hidden ? 0 : width(getComputedStyle(at)), width(getComputedStyle(at, '::after')), hidden && at.parentElement ? width(getComputedStyle(at.parentElement)) : 0]
    return { name: `${at.tagName} ${at.getAttribute('aria-label') ?? (at.textContent || at.id)}`.slice(0, 60), width: Math.max(...drawn), rings: drawn.filter((w) => w >= 2).length }
  })

/** Every place Tab stops at, once round the page or dialog. */
async function tabStops(page: Page) {
  await page.evaluate(() => Object.assign(window, { stops: new Set() }))
  const found: Array<NonNullable<Awaited<ReturnType<typeof focusOutline>>>> = []
  for (let i = 0; i < 80; i += 1) {
    await page.keyboard.press('Tab')
    const isNew = await page.evaluate(() => {
      const { stops } = window as unknown as { stops: Set<Element | null> }
      const seen = stops.has(document.activeElement)
      stops.add(document.activeElement)
      return !seen
    })
    if (!isNew) break
    const stop = await focusOutline(page)
    if (stop) found.push(stop)
  }
  return found
}
const everyStopShows = async (page: Page, atLeast: number) => {
  const stops = await tabStops(page)
  expect(stops.length).toBeGreaterThanOrEqual(atLeast)
  expect(stops.filter((s) => s.width < 2).map((s) => s.name)).toEqual([])
  // One ring for each place: the title link of a course card leaves it to the card.
  expect(stops.filter((s) => s.rings !== 1).map((s) => s.name)).toEqual([])
}

test.describe('in a contrast theme', () => {
  test.beforeEach(({ page }) => page.emulateMedia({ forcedColors: 'active' }))

  test('every stop in the catalog has an outline', async ({ page }) => {
    await open(page, '/catalog', 'learner')
    await expect(page.getByRole('list', { name: 'Courses' }).getByRole('listitem')).toHaveCount(1)
    await everyStopShows(page, 6)
  })

  test('every stop on People and in its invite dialog has an outline', async ({ page }) => {
    await open(page, '/o/abc/manage/members')
    await everyStopShows(page, 6)
    // Drawn inside the tab, because the row of tabs would cut it off.
    await page.getByRole('tab', { name: /^Members/ }).focus()
    expect(await page.getByRole('tab', { name: /^Members/ }).evaluate((tab) => getComputedStyle(tab).outlineOffset)).toBe('-2px')
    await page.getByRole('button', { name: 'Invite people' }).first().click()
    await expect(page.getByRole('dialog', { name: 'Invite people' })).toBeVisible()
    await everyStopShows(page, 4)
  })

  test('every stop on a quiz question has an outline, and its heading, focused for the reader, has none', async ({ page }) => {
    await open(page, `/learn/courses/${COURSE.id}/quizzes/${LESSON}`, 'learner', QUIZ_COURSE)
    await page.getByRole('button', { name: 'Start quiz' }).press('Enter')
    const heading = page.getByRole('heading', { level: 1, name: 'Where do you meet?' })
    await expect(heading).toBeFocused()
    expect(await heading.evaluate((h) => getComputedStyle(h).outlineStyle)).toBe('none')
    await everyStopShows(page, 2)
  })

  test('every stop on Get started has an outline', async ({ page }) => {
    await open(page, '/get-started', null)
    await everyStopShows(page, 5)
  })

  test('an upload box has an outline while its hidden file field has the focus', async ({ page }) => {
    await open(page, '/o/abc/manage/certificates')
    await page.getByRole('button', { name: 'Add a design' }).first().click()
    await expect(page.getByLabel('Design file')).toBeFocused()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    await expect(page.getByLabel('Design file')).toBeFocused()
    expect((await focusOutline(page))!.width).toBeGreaterThanOrEqual(2)
  })
})

test('in normal colours a button keeps its ring and has no outline', async ({ page }) => {
  await open(page, '/o/abc/manage/members')
  const button = page.getByRole('button', { name: 'Invite people' }).first()
  for (let i = 0; i < 30 && !(await button.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press('Tab')
  await expect(button).toBeFocused()
  expect(await button.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none')
  expect(await focusedShadow(page)).not.toBe('none')
})
