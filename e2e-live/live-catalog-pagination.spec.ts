import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, searchedCourses, sessionTables, signIn, type Handler } from './mock-supabase.js'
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
  expect(courseRequests(mock).at(-1)?.get('select')).toContain('found:course_modules(id,lessons!inner(id))')
  await page.getByLabel('Search courses').fill('scam')
  await expect(page.getByText('No course matches "scam". Try another word.')).toBeVisible()
  // Without a search the extra part is not asked for.
  await page.getByLabel('Search courses').fill('')
  await expect(cards).toHaveCount(2)
  expect(courseRequests(mock).at(-1)?.get('select')).not.toContain('found:')
  expect(courseRequests(mock).at(-1)?.has('or')).toBe(false)
})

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
