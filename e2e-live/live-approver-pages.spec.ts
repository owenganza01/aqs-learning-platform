import { expect, test, type Page } from '@playwright/test'
import { mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

/*
 * WP-8, check B on staging (24 December 2026): a Platform Admin reads another organization's draft only while
 * it waits for approval (P22, Q-07-2). So the list must open it, and the page must still say what was decided
 * after the course has gone from their sight. Page behaviour only; the database decides every write.
 */

const COURSE = '00000000-0000-4000-8000-0000000000e8'
const ORG = '00000000-0000-4000-8000-0000000000a9'

async function open(page: Page, path: string, { keepsAccess = false, platform = false, lesson = 'reading' } = {}) {
  const state = { decided: null as null | 'approved' | 'declined', reason: '' }
  const row = () => ({
    id: COURSE,
    org_id: platform ? null : ORG,
    owner_type: platform ? 'platform' : 'organization',
    title: 'Fire safety',
    slug: 'fire-safety',
    summary: '',
    thumbnail_path: null,
    status: state.decided === 'approved' ? 'published' : 'draft',
    visibility: 'private',
    enrollment_policy: 'assigned',
    publication_requested_at: state.decided ? null : '2026-12-24T20:00:00Z',
    publication_requested_by: state.decided ? null : 'someone-else',
    course_staff: [{ user_id: 'someone-else' }],
    course_modules: [{ id: 'm1', title: 'Module one', position: 0, lessons: [
      { id: 'l1', title: 'Exits', type: lesson, position: 0, is_preview: false, preview_requested_at: null, lesson_contents: [], lesson_resources: [], quizzes: [] },
    ] }],
  })
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables(),
      platform_admins: () => ({ json: [{ user_id: USER.id }] }),
      courses: ({ url }) => {
        if (url.searchParams.get('org_id') === 'is.null') return { json: [] }
        return { json: state.decided && !keepsAccess ? [] : [row()] }
      },
      enrollments: () => ({ json: [] }),
    },
    rpc: {
      course_people: () => ({ json: [] }),
      approve_course_publication: () => {
        state.decided = 'approved'
        return { json: null }
      },
      decline_course_publication: ({ body }) => {
        state.decided = 'declined'
        state.reason = (body as { p_reason: string }).p_reason
        return { json: null }
      },
    },
  })
  await page.goto(path)
  return state
}

test('a course waiting for approval opens from the Platform Admin list, on the decision', async ({ page }) => {
  await open(page, '/admin/courses')
  const waiting = page.getByRole('region', { name: 'Needs your attention' })
  await expect(waiting).toContainText('Organization course awaiting approval')
  await waiting.getByRole('link', { name: 'Review course Fire safety' }).click()
  await expect(page).toHaveURL(`/admin/courses/${COURSE}?tab=review`)
  await expect(page.getByRole('button', { name: 'Approve and publish' })).toBeVisible()
})

for (const decision of ['declined', 'approved'] as const) {
  test(`the page still says a course was ${decision} once the Platform Admin can no longer open it`, async ({ page }) => {
    const state = await open(page, `/admin/courses/${COURSE}?tab=review`)
    if (decision === 'declined') {
      await page.getByRole('button', { name: 'Decline with a reason' }).click()
      const dialog = page.getByRole('dialog', { name: 'Decline this course?' })
      await expect(dialog.getByRole('button', { name: 'Decline' })).toBeDisabled()
      await dialog.getByLabel('What must change').fill('Needs a clearer summary.')
      await dialog.getByRole('button', { name: 'Decline' }).click()
    } else {
      await page.getByRole('button', { name: 'Approve and publish' }).click()
    }
    const heading = page.getByRole('heading', { name: decision === 'declined' ? 'Request declined' : 'Course published' })
    await expect(heading).toBeVisible()
    await expect(heading).toBeFocused()
    await expect(page.getByRole('heading', { level: 1, name: 'Fire safety' })).toBeVisible()
    await expect(page.getByText("We couldn't find that page")).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Approve and publish' })).toHaveCount(0)
    if (decision === 'declined') expect(state.reason).toBe('Needs a clearer summary.')
    await page.getByRole('link', { name: 'Back to courses' }).click()
    await expect(page).toHaveURL('/admin/courses')
  })
}

test('an approver who can still open the course stays on it after deciding', async ({ page }) => {
  await open(page, `/admin/courses/${COURSE}?tab=review`, { keepsAccess: true })
  await page.getByRole('button', { name: 'Approve and publish' }).click()
  await expect(page.getByText('Course published.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Learners can take this course' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Back to courses' })).toHaveCount(0)
})

test('a course that was never there is still "not found"', async ({ page }) => {
  const state = await open(page, '/admin/courses')
  state.decided = 'declined'
  await page.goto(`/admin/courses/${COURSE}`)
  await expect(page.getByRole('heading', { name: "We couldn't find that page" })).toBeVisible()
})

test('a Platform Admin is told that lesson text is withheld, not missing', async ({ page }) => {
  await open(page, `/admin/courses/${COURSE}`)
  await expect(page.getByText("You can see this course's outline, but not its lesson text or files.")).toBeVisible()
})

// Findings of 31 December 2026: the preview of a withheld lesson was an empty page.
const WITHHELD = 'Only the organization’s own admins and course staff can open this lesson.'
for (const lesson of ['reading', 'video', 'quiz'])
  test(`the preview says that a ${lesson} lesson is withheld, below its title`, async ({ page }) => {
    await open(page, `/admin/courses/${COURSE}/preview`, { lesson })
    const title = page.getByRole('heading', { level: 2, name: 'Exits' })
    await expect(title).toBeVisible()
    await expect(title.locator('xpath=following-sibling::*[1]')).toHaveText(WITHHELD)
    await expect(title.locator('xpath=following-sibling::*')).toHaveCount(1)
    const [above, banner] = [(await title.boundingBox())!, (await page.getByRole('status').filter({ hasText: WITHHELD }).boundingBox())!]
    expect(banner.y - (above.y + above.height)).toBeGreaterThanOrEqual(24)
    await expect(title.locator('xpath=preceding-sibling::*')).toHaveCount(1) // the small line; no player
    await expect(page.getByText('Preview as learner. Nothing is recorded')).toBeVisible()
  })

test('at 768 px the withheld note is as wide as "Course content" below it', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 })
  await open(page, `/admin/courses/${COURSE}/preview`)
  const note = (await page.getByRole('status').filter({ hasText: WITHHELD }).boundingBox())!
  const outline = (await page.getByRole('button', { name: 'Course content' }).boundingBox())!
  expect(note.width).toBeCloseTo(outline.width, 0)
})

test('a Platform Admin sees an empty lesson of a platform course as empty, not withheld', async ({ page }) => {
  await open(page, `/admin/courses/${COURSE}/preview`, { platform: true })
  await expect(page.getByRole('heading', { level: 2, name: 'Exits' })).toBeVisible()
  await expect(page.getByText(WITHHELD)).toHaveCount(0)
})
