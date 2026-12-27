import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { API, COURSE, USER, mockSupabase, searchedCourses, sessionTables, signIn, type Handler } from './mock-supabase.js'
import { settleAnimations } from '../e2e/settle-animations.js'

// CM3-2 (G30): the catalog is paged by the database (.range() with count: 'exact', 12 per page)
// and searched there, against the MOCKED Supabase API. Synthetic course titles only.

const ALL = Array.from({ length: 30 }, (_, i) => ({
  ...COURSE,
  id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
  title: `ZZ Course ${String(i + 1).padStart(2, '0')}${i === 4 ? ' 100% safety' : ''}`,
}))

/** A PostgREST stand-in for GET /courses: offset/limit paging, count in Content-Range, the search. */
const courses: Handler = ({ url, headers }) => {
  const offset = Number(url.searchParams.get('offset') ?? 0)
  const limit = Number(url.searchParams.get('limit') ?? ALL.length)
  const rows = searchedCourses(url, ALL)
  const page = rows.slice(offset, offset + limit)
  const counted = (headers?.['prefer'] ?? '').includes('count=exact')
  return { json: page, headers: { 'Content-Range': `${offset}-${offset + page.length - 1}/${counted ? rows.length : '*'}` } }
}

async function openCatalog(page: Page) {
  await signIn(page)
  const mock = await mockSupabase(page, { tables: { ...sessionTables(), courses }, rpc: { my_enrolled_course_titles: () => ({ json: [] }) } })
  await page.goto('/catalog')
  await expect(page.getByRole('heading', { level: 1, name: 'Find courses', exact: true })).toBeVisible()
  return mock
}

const courseRequests = (mock: Awaited<ReturnType<typeof openCatalog>>) =>
  mock.calls.filter((c) => c.kind === 'tables' && c.name === 'courses').map((c) => new URL(c.url).searchParams).filter((p) => p.has('offset')) // the course pages, not the list of subjects

test('the catalog fetches one page of 12, counted by the database, and pages through the rest', async ({ page }) => {
  const mock = await openCatalog(page)
  const cards = page.getByRole('list', { name: 'Courses', exact: true }).getByRole('listitem')
  await expect(cards).toHaveCount(12)
  await expect(page.getByText('Showing 1–12 of 30 courses')).toBeVisible()
  const first = courseRequests(mock).at(-1)
  expect([first?.get('offset'), first?.get('limit'), first?.get('status')]).toEqual(['0', '12', 'eq.published'])
  await page.getByRole('navigation', { name: 'Course catalog pages' }).getByRole('button', { name: 'Page 2', exact: true }).click()
  await expect(page.getByText('Showing 13–24 of 30 courses')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'ZZ Course 13' })).toBeVisible()
  expect(courseRequests(mock).at(-1)?.get('offset')).toBe('12')
  await page.getByRole('navigation', { name: 'Course catalog pages' }).getByRole('button', { name: 'Page 3', exact: true }).click()
  await expect(cards).toHaveCount(6)
  await expect(page.getByText('Showing 25–30 of 30 courses')).toBeVisible()
})

test('search runs in the database, starts again at page 1 and treats % literally', async ({ page }) => {
  const mock = await openCatalog(page)
  await page.getByRole('navigation', { name: 'Course catalog pages' }).getByRole('button', { name: 'Page 2', exact: true }).click()
  await expect(page.getByText('Showing 13–24 of 30 courses')).toBeVisible()
  await page.getByLabel('Search courses').fill('100%')
  await expect(page.getByRole('status').filter({ hasText: 'match' })).toHaveText('1 course match')
  await expect(page.getByRole('heading', { name: 'ZZ Course 05 100% safety' })).toBeVisible()
  const last = courseRequests(mock).at(-1)
  expect(last?.get('or')).toContain('title.ilike."%100\\\\%%"')
  expect(last?.get('offset')).toBe('0')
  await page.getByLabel('Search courses').fill('nothing like this')
  await expect(page.getByText('No matching courses')).toBeVisible()
})

test('search also finds words in descriptions and lesson titles', async ({ page }) => {
  const lesson = { ...COURSE.course_modules[0].lessons[0], id: 'l-found', title: 'Phishing and deceptive messages' }
  const cyber = { ...COURSE, id: '00000000-0000-4000-8000-0000000000c1', title: 'Cybersecurity Awareness', tagline: 'Recognise threats and report incidents.', summary: 'Protect accounts and devices.', course_modules: [{ ...COURSE.course_modules[0], lessons: [lesson] }] }
  const hr = { ...COURSE, id: '00000000-0000-4000-8000-0000000000c2', title: 'People Essentials', tagline: 'Fair recruitment and onboarding.', summary: 'The employee lifecycle.', course_modules: [] }
  await signIn(page)
  const mock = await mockSupabase(page, { tables: { ...sessionTables(), courses: ({ url }) => ({ json: searchedCourses(url, [cyber, hr]) }) }, rpc: { my_enrolled_course_titles: () => ({ json: [] }) } })
  await page.goto('/catalog')
  const cards = page.getByRole('list', { name: 'Courses', exact: true }).getByRole('listitem')
  await expect(cards).toHaveCount(2)
  for (const [word, title] of [['phishing', cyber.title], ['recruitment', hr.title], ['devices', cyber.title]]) {
    await page.getByLabel('Search courses').fill(word)
    await expect(cards, word).toHaveCount(1)
    await expect(cards.getByRole('heading', { name: title })).toBeVisible()
  }
  // Only columns a signed-out visitor may read: an empty or wider embed is refused by the database.
  expect(courseRequests(mock).at(-1)?.get('select')).toContain('found0:course_modules(id,lessons!inner(id))')
  // Words may come in any order and from different places. A course with every one of them is a match.
  for (const words of ['cyber awareness', 'awareness, cyber', 'devices phishing']) {
    await page.getByLabel('Search courses').fill(words)
    await expect(cards, words).toHaveCount(1)
    await expect(cards.getByRole('heading', { name: cyber.title })).toBeVisible()
  }
  await page.getByLabel('Search courses').fill('phishing recruitment')
  // No course has both: each has one, and the page says that these are not full matches.
  await expect(page.getByText('No course has all of these words. These are the closest.')).toBeVisible()
  await expect(cards).toHaveCount(2)
  await page.getByLabel('Search courses').fill('scam robbery')
  await expect(page.getByText('No course matches "scam robbery". Try another word.')).toBeVisible()
  await page.getByLabel('Search courses').fill('scam')
  await expect(page.getByText('No course matches "scam". Try another word.')).toBeVisible()
  // Without a search the extra part is not asked for.
  await page.getByLabel('Search courses').fill('')
  await expect(cards).toHaveCount(2)
  expect(courseRequests(mock).at(-1)?.get('select')).not.toContain('found:')
  expect(courseRequests(mock).at(-1)?.has('or')).toBe(false)
})

// A phone's keyboard covers about the lower 40% of the screen, so results must start above it.
for (const visitor of [true, false]) {
  test(`on a phone, a ${visitor ? 'visitor' : 'signed-in person'} sees the results without scrolling`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    if (!visitor) await signIn(page)
    await mockSupabase(page, { tables: { ...sessionTables(), courses }, rpc: { my_enrolled_course_titles: () => ({ json: [] }) } })
    await page.goto('/catalog')
    const box = page.getByLabel('Search courses')
    await expect(page.getByText('Showing 1–12 of 30 courses')).toBeAttached()
    await box.click()
    await box.pressSequentially('safety')
    const result = page.getByRole('heading', { name: 'ZZ Course 05 100% safety' })
    await expect(page.getByRole('status').filter({ hasText: '1 course match' })).toBeInViewport()
    await expect(result).toBeVisible()
    const list = page.getByRole('list').filter({ has: result })
    await expect.poll(async () => (await list.boundingBox())?.y ?? 999).toBeLessThan(844 * 0.45)
    // The words stay in sight, below the sticky header, and the person can go on typing.
    expect((await box.boundingBox())?.y).toBeGreaterThan(72)
    await expect(box).toBeFocused()
    // Someone who scrolls away is not pulled back.
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(400)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
  })
}

for (const path of ['/catalog', `/courses/${COURSE.id}`]) {
  test(`someone signed in never sees the visitors' version of ${path.split('/')[1]}`, async ({ page }) => {
    await signIn(page)
    // Record every page title and header that is ever on screen, however briefly.
    await page.addInitScript(() => {
      const seen = new Set<string>()
      ;(window as unknown as { seen: Set<string> }).seen = seen
      new MutationObserver(() => {
        if (document.querySelector('a[href="/request-workspace"]')) seen.add('visitor page')
        if (document.querySelector('header nav[aria-label="Main"], header a[href="/verify-certificate"]')) seen.add('visitor header')
        for (const h1 of document.querySelectorAll('h1')) seen.add(`h1: ${h1.textContent}`)
      }).observe(document, { childList: true, subtree: true })
    })
    const askedAs: Array<string | undefined> = []
    await mockSupabase(page, {
      tables: { ...sessionTables(), courses: ({ url, headers }) => (askedAs.push(headers?.['authorization']), { json: searchedCourses(url, [COURSE]) }), course_instructor_names: () => ({ json: [] }), enrollments: () => ({ json: [] }), lesson_progress: () => ({ json: [] }), lesson_contents: () => ({ json: [] }), lesson_resources: () => ({ json: [] }) },
      rpc: { my_enrolled_course_titles: () => ({ json: [] }) },
    })
    // The usual cause: the sign-in is an hour old, so it is renewed first, which takes a moment.
    await page.addInitScript(() => {
      const kept = JSON.parse(localStorage.getItem('sb-127-auth-token') ?? '{}')
      localStorage.setItem('sb-127-auth-token', JSON.stringify({ ...kept, expires_at: 1 }))
    })
    await page.route(`${API}/auth/v1/token**`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600))
      const user = { id: USER.id, email: USER.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-10-01T00:00:00Z' }
      const json = { access_token: 'renewed', refresh_token: 'renewed', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }
      await route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, json })
    })
    await page.goto(path)
    const title = path === '/catalog' ? 'Find courses' : COURSE.title
    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Workspace' })).toBeVisible()
    expect(await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen])).toEqual([`h1: ${title}`])
    // Nothing was asked for as a visitor first, only to be thrown away.
    expect([...new Set(askedAs)]).toEqual(['Bearer renewed'])
  })
}

for (const width of [1440, 390]) {
  test(`the paged catalog has no axe violations at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await openCatalog(page)
    await expect(page.getByText('Showing 1–12 of 30 courses')).toBeVisible()
    await settleAnimations(page)
    // YouTube's own player document (tutorial embeds) is third-party markup; axe skips that frame; its title is checked separately below.
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .exclude('iframe[src^="https://www.youtube-nocookie.com/"]')
      .analyze()
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
    const ytTitles = await page.locator('iframe[src^="https://www.youtube-nocookie.com/"]').evaluateAll((els) => els.map((e) => e.getAttribute('title') ?? ''))
    expect(ytTitles.every((t) => t.trim().length > 0)).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
  })
}
