import { expect, test, type Locator, type Page } from '@playwright/test'
import { API, COURSE, mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

/*
 * Issue 50 (test round 2): the picture of a members-only course is private, so the page asks for a signed address.
 * While it waits the plain box shows; the course's artwork takes over only after a refusal or a failure.
 */
const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Larkfield Foods', slug: 'larkfield', status: 'active' }
const SIGNED = 'https://media.test/cover.svg'
const MEMBERS = {
  ...COURSE, owner_type: 'organization', org_id: ORG.id, visibility: 'organization', enrollment_policy: 'assigned', category: 'Cybersecurity', summary: 'Spot scams early.',
  thumbnail_path: `course-files/${COURSE.id}/thumbnail-1.png`, publication_requested_at: null, updated_at: '2026-12-26T00:00:00Z', published_at: '2026-12-26T00:00:00Z', course_staff: [{ user_id: USER.id }],
}
type Setup = { roles?: string[]; enrolled?: boolean; path?: string | null; picture?: [number, number]; refuse?: boolean; broken?: boolean; hold?: Promise<void> }

async function setup(page: Page, { roles = ['learner'], enrolled = false, path = MEMBERS.thumbnail_path, picture = [1600, 900], refuse = false, broken = false, hold }: Setup = {}) {
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: roles.map((role) => ({ role })), organizations: ORG }]),
      courses: () => ({ json: [{ ...MEMBERS, thumbnail_path: path }], headers: { 'Content-Range': '0-0/1' } }),
      course_instructor_names: () => ({ json: [] }),
      enrollments: () => ({ json: enrolled ? [{ id: 'en1', course_id: COURSE.id, status: 'active', source: 'assigned', enrolled_at: '2026-12-01T00:00:00Z', due_at: null, completed_at: null }] : [] }),
      lesson_progress: () => ({ json: [] }),
      lesson_contents: () => ({ json: [] }),
      lesson_resources: () => ({ json: [] }),
    },
    rpc: { claim_domain_membership: () => ({ json: { status: 'not_eligible' } }), my_certificates: () => ({ json: [] }), my_enrolled_course_titles: () => ({ json: [] }), course_learning_summary: () => ({ json: [] }), course_people: () => ({ json: [] }), course_publication_checklist: () => ({ json: [] }) },
  })
  const svg = { contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${picture[0]}" height="${picture[1]}"><rect width="100%" height="100%" fill="teal"/></svg>` }
  await page.route('https://media.test/**', (route) => (broken ? route.fulfill({ status: 403, body: '' }) : route.fulfill(svg)))
  await page.route(`${API}/storage/v1/object/public/**`, (route) => route.fulfill(svg))
  const asked: unknown[] = []
  await page.route(`${API}/functions/v1/media-url`, async (route) => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    asked.push(route.request().postDataJSON())
    await hold
    return refuse
      ? route.fulfill({ status: 403, headers, json: { error: { kind: 'forbidden', message: 'Not permitted' } } })
      : route.fulfill({ headers, json: { url: SIGNED, expiresAt: new Date(Date.now() + 9e5).toISOString() } })
  })
  return asked
}

const main = (page: Page) => page.getByRole('main')
const artwork = (place: Locator) => place.locator('[data-cover-theme]')
const drawn = (place: Locator) => expect.poll(() => place.locator(`img[src="${SIGNED}"]`).first().evaluate((i: HTMLImageElement) => i.naturalWidth), 'the picture is drawn').toBeGreaterThan(0)

const PLACES: Array<[string, string, Setup]> = [
  ['the learner’s home', '/learn', { enrolled: true }],
  ['Find courses', '/catalog', {}],
  ['My courses', '/my-courses', { enrolled: true }],
  ['the course page', `/courses/${COURSE.id}`, {}],
  ['a teaching list', '/o/larkfield/teach/courses', { roles: ['instructor'] }],
  ['the teaching home', '/o/larkfield/teach', { roles: ['instructor'] }],
  ['the card in the course editor', `/o/larkfield/teach/courses/${COURSE.id}?tab=page`, { roles: ['instructor'] }],
]
for (const [where, path, options] of PLACES) {
  test(`${where} shows the picture of a members-only course, and asks for it once`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const asked = await setup(page, options)
    await page.goto(path)
    await drawn(main(page))
    await expect(artwork(main(page))).toHaveCount(0)
    expect(asked).toEqual([{ kind: 'thumbnail', id: COURSE.id }])
  })
}

test('going from page to page does not ask for the same picture again', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const asked = await setup(page, { enrolled: true })
  await page.goto('/learn')
  await drawn(main(page))
  await page.getByRole('navigation').getByRole('link', { name: 'My courses', exact: true }).first().click()
  await expect(page).toHaveURL('/my-courses')
  await drawn(main(page))
  expect(asked).toHaveLength(1)
})

test('while it waits a card shows a plain box and its subject line, and keeps its height when the picture comes', async ({ page }) => {
  let arrive = () => {}
  const hold = new Promise<void>((resolve) => (arrive = resolve))
  const asked = await setup(page, { hold })
  await page.goto('/catalog')
  const card = main(page).getByRole('article').filter({ hasText: COURSE.title })
  await expect.poll(() => asked.length).toBe(1)
  await expect(card.getByText('Cybersecurity', { exact: true })).not.toHaveClass(/visually-hidden/)
  await expect(artwork(card)).toHaveCount(0)
  await expect(card.locator('img')).toHaveCount(0)
  const before = (await card.boundingBox())!.height
  arrive()
  await drawn(card)
  expect((await card.boundingBox())!.height).toBe(before)
})

for (const [why, options] of [['a refusal', { refuse: true }], ['a picture that fails to load', { broken: true }]] as Array<[string, Setup]>) {
  test(`after ${why} the artwork takes over, without a message`, async ({ page }) => {
    await setup(page, options)
    await page.goto('/catalog')
    const card = main(page).getByRole('article').filter({ hasText: COURSE.title })
    await expect(artwork(card)).toHaveCount(1)
    await expect(card.locator('img')).toHaveCount(0)
    await expect(card.locator('p', { hasText: 'Cybersecurity' })).toHaveClass(/visually-hidden/)
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
}

for (const width of [1440, 768, 390]) {
  test(`on the learner’s home no picture changes the height of its box at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const heights: Record<string, number> = {}
    const hero = page.getByRole('region', { name: 'Start learning' })
    for (const [shape, path, picture] of [
      ['artwork', null, [16, 9]],
      ['members, wide', MEMBERS.thumbnail_path, [1600, 900]],
      ['members, square', MEMBERS.thumbnail_path, [1000, 1000]],
      ['members, tall', MEMBERS.thumbnail_path, [900, 1600]],
      ['public, tall', `course-thumbnails/${COURSE.id}/cover.png`, [900, 1600]],
    ] as Array<[string, string | null, [number, number]]>) {
      await page.unrouteAll()
      await setup(page, { enrolled: true, path, picture })
      await page.goto('/learn')
      await expect(hero).toBeVisible()
      if (path) await expect.poll(() => hero.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(picture[0])
      heights[shape] = Math.round((await hero.boundingBox())!.height)
    }
    expect(heights).toEqual(Object.fromEntries(Object.keys(heights).map((shape) => [shape, heights.artwork])))
  })
}

test('the course editor says who sees the cover image', async ({ page }) => {
  await setup(page, { roles: ['instructor'] })
  await page.goto(`/o/larkfield/teach/courses/${COURSE.id}?tab=page`)
  await expect(page.getByText('A cover image is set. Only members see it.', { exact: true })).toBeVisible()
})
