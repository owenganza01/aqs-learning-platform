import { expect, test, type Page, type Route } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn, USER, type Mock } from './mock-supabase.js'

// WP-3: coming back to a list or dashboard shows it at once while it is asked for again, and a page's code is
// fetched while the profile loads. MOCKED Supabase API, synthetic data only. The rules for what may be kept are
// unit-tested in tests/unit/kept-data.test.mjs; the database still checks every request (D21).

const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ZZ Training Co', slug: 'abc', status: 'active' }
const OTHER = { ...COURSE, id: '00000000-0000-4000-8000-0000000000c2', title: 'ZZ Second Course', slug: 'zz-second' }

async function learner(page: Page): Promise<Mock> {
  await signIn(page)
  return mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'learner' }], organizations: ORG }]),
      courses: () => ({ json: [COURSE] }),
      course_instructor_names: () => ({ json: [] }),
      enrollments: () => ({
        json: [{ id: 'en1', course_id: COURSE.id, status: 'active', source: 'self', enrolled_at: '2026-10-20T00:00:00Z', due_at: null, completed_at: null }],
      }),
      lesson_progress: () => ({ json: [] }),
    },
    rpc: { my_enrolled_course_titles: () => ({ json: [] }), claim_domain_membership: () => ({ json: { status: 'not_eligible' } }) },
  })
}

/** Holds every later answer for these tables until release() is called. */
async function hold(page: Page, ...tables: string[]) {
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  let asked = 0
  for (const table of tables) {
    await page.route(`**/rest/v1/${table}?**`, async (route: Route) => {
      if (route.request().method() !== 'OPTIONS') {
        asked += 1
        await gate
      }
      await route.fallback()
    })
  }
  return { release: () => release(), asked: () => asked }
}

const main = (page: Page) => page.locator('main')
const go = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name, exact: true }).first().click()

async function visitMyCoursesThenProfile(page: Page) {
  await page.goto('/my-courses')
  await expect(main(page).getByText(COURSE.title).first()).toBeVisible()
  await page.evaluate(() => {
    history.pushState({}, '', '/profile')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.getByRole('heading', { level: 1, name: /profile/i })).toBeVisible()
}

test('coming back shows the last list at once, then the fresh answer', async ({ page }) => {
  const mock = await learner(page)
  await visitMyCoursesThenProfile(page)
  mock.tables.courses = () => ({ json: [{ ...COURSE, title: 'ZZ Renamed Course' }] })
  const held = await hold(page, 'enrollments')
  await go(page, 'My courses')
  // Nothing has answered yet: this is the list from the first visit, and no loading placeholder.
  await expect(main(page).getByText(COURSE.title).first()).toBeVisible()
  await expect(main(page).locator('[aria-busy="true"]')).toHaveCount(0)
  await expect.poll(held.asked).toBeGreaterThan(0)
  held.release()
  await expect(main(page).getByText('ZZ Renamed Course').first()).toBeVisible()
  await expect(main(page).getByText(COURSE.title)).toHaveCount(0)
})

test('after a change is saved, the next visit waits for the fresh list', async ({ page }) => {
  const mock = await learner(page)
  await visitMyCoursesThenProfile(page)
  const name = page.getByRole('textbox', { name: /name/i }).first()
  await name.fill('Ada Changed')
  await page.getByRole('button', { name: /save/i }).first().click()
  await expect.poll(() => mock.calls.some((c) => c.name === 'profiles' && c.method === 'PATCH')).toBe(true)
  const held = await hold(page, 'enrollments')
  await go(page, 'My courses')
  await expect.poll(held.asked).toBeGreaterThan(0)
  await expect(main(page).getByText(COURSE.title)).toHaveCount(0)
  held.release()
  await expect(main(page).getByText(COURSE.title).first()).toBeVisible()
})

test('when the refresh is refused, the old list goes', async ({ page }) => {
  const mock = await learner(page)
  await visitMyCoursesThenProfile(page)
  mock.tables.enrollments = () => ({ status: 403, json: { code: '42501', message: 'AQS: not permitted' } })
  await go(page, 'My courses')
  await expect(main(page).getByText('You do not have permission to do that.')).toBeVisible()
  await expect(main(page).getByText(COURSE.title)).toHaveCount(0)
})

test('the next person to sign in on the same page never sees the last one\'s list', async ({ page }) => {
  const mock = await learner(page)
  await visitMyCoursesThenProfile(page)
  // The next person signs in without the page reloading, as when another tab changes the account.
  const second = { id: '00000000-0000-4000-8000-0000000000a2', email: 'ben@example.test' }
  mock.tables.profiles = () => ({ json: [{ id: second.id, email: second.email, full_name: 'Ben Second', status: 'active' }] })
  mock.tables.courses = () => ({ json: [OTHER] })
  mock.tables.enrollments = () => ({
    json: [{ id: 'en2', course_id: OTHER.id, status: 'active', source: 'self', enrolled_at: '2026-10-20T00:00:00Z', due_at: null, completed_at: null }],
  })
  await page.evaluate(
    ([person, from]) => {
      const key = 'sb-127-auth-token'
      const session = JSON.parse(localStorage.getItem(key) as string)
      session.user = { ...session.user, id: person.id, email: person.email }
      const channel = new BroadcastChannel(key)
      channel.postMessage({ event: 'SIGNED_IN', session })
      channel.close()
      return from
    },
    [second, USER.id] as const,
  )
  await expect(page.getByText('Ben Second').first()).toBeAttached()
  const held = await hold(page, 'enrollments')
  await go(page, 'My courses')
  await expect.poll(held.asked).toBeGreaterThan(0)
  await expect(main(page).getByText(COURSE.title)).toHaveCount(0)
  held.release()
  await expect(main(page).getByText(OTHER.title).first()).toBeVisible()
})

test("a page's code is fetched while the profile is still loading", async ({ page }) => {
  await learner(page)
  const held = await hold(page, 'profiles')
  const code = page.waitForRequest((r) => r.url().includes('/LiveMyCourses'))
  await page.goto('/my-courses')
  await code
  await expect(page.getByText('Loading your account')).toBeAttached()
  held.release()
  await expect(main(page).getByText(COURSE.title).first()).toBeVisible()
})

for (const start of ['/my-courses', '/home']) {
  test(`opening ${start}: code that arrives after the profile brings no second placeholder`, async ({ page }) => {
    await learner(page)
    await page.addInitScript(() => {
      const seen: string[] = []
      ;(window as unknown as { seen: string[] }).seen = seen
      new MutationObserver(() => {
        for (const el of document.querySelectorAll('[aria-busy="true"] .visually-hidden')) {
          if (el.textContent && !seen.includes(el.textContent)) seen.push(el.textContent)
        }
      }).observe(document, { subtree: true, childList: true })
    })
    await page.route(/\/(LiveMyCourses|LiveLearnerDashboard)\.tsx/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600))
      await route.fallback()
    })
    await page.goto(start)
    await expect(main(page).getByText(COURSE.title).first()).toBeVisible()
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen)
    expect(seen).toContain('Loading your account')
    expect(seen).not.toContain('Loading page')
  })
}
