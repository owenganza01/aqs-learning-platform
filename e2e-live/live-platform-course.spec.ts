import { expect, test } from '@playwright/test'
import { mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

/*
 * Q-08-7 (D38 #13): nobody can assign a platform course (Q-08-4), so a platform draft with the
 * "assigned" enrolment policy cannot be proposed until staff open it. Page behaviour only; the
 * database still decides every write.
 */

const COURSE = '00000000-0000-4000-8000-0000000000d7'

function platformDraft(policy: 'assigned' | 'open', staff: string[], status: 'draft' | 'published' | 'archived') {
  return {
    id: COURSE,
    org_id: null,
    owner_type: 'platform',
    title: 'Data literacy',
    slug: 'data-literacy',
    summary: '',
    thumbnail_path: null,
    status,
    visibility: 'public',
    enrollment_policy: policy,
    publication_requested_at: null,
    course_staff: staff.map((user_id) => ({ user_id })),
    course_modules: [{ id: 'm1', title: 'Week one', position: 0, lessons: [
      { id: 'l1', title: 'Charts', type: 'reading', position: 0, is_preview: false, preview_requested_at: null,
        lesson_contents: [{ body: 'Read charts.', video_path: null, youtube_id: null }], lesson_resources: [], quizzes: [] },
    ] }],
  }
}

async function open(page: import('@playwright/test').Page, policy: 'assigned' | 'open', staff: string[] = [USER.id], status: 'draft' | 'published' | 'archived' = 'draft') {
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables(),
      platform_admins: () => ({ json: [{ user_id: USER.id }] }),
      courses: () => ({ json: [platformDraft(policy, staff, status)] }),
      enrollments: () => ({ json: [] }),
    },
    rpc: { course_people: () => ({ json: [] }) },
  })
  await page.goto(`/admin/courses/${COURSE}?tab=review`)
  await expect(page.getByRole('heading', { level: 1, name: /Data literacy/ })).toBeVisible()
}

test('a platform draft that only allows assignment cannot be proposed, and says why', async ({ page }) => {
  await open(page, 'assigned')
  await expect(page.getByText('Platform courses can’t be assigned, so nobody could take this one.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Propose for approval' })).toBeDisabled()
})

test('a platform draft with open enrollment can be proposed', async ({ page }) => {
  await open(page, 'open')
  await expect(page.getByText('Platform courses can’t be assigned, so nobody could take this one.')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Propose for approval' })).toBeEnabled()
})

for (const [who, staff, text] of [
  ['the only person', [USER.id], 'You are the only person on the course staff.'],
  ['one of two', [USER.id, 'u2'], 'You and 1 other person are on the course staff. Names aren’t shown here.'],
  ['one of three', [USER.id, 'u2', 'u3'], 'You and 2 other people are on the course staff. Names aren’t shown here.'],
  ['not on it, with one person', ['u2'], 'You aren’t on the course staff. 1 other person is. Names aren’t shown here.'],
  ['not on it, with two people', ['u2', 'u3'], 'You aren’t on the course staff. 2 other people are. Names aren’t shown here.'],
] as const) {
  test(`a platform course says who is on its staff: ${who}`, async ({ page }) => {
    await open(page, 'open', [...staff])
    await page.getByRole('tab', { name: 'Access and people' }).click()
    const panel = page.getByRole('region', { name: 'Course staff' })
    await expect(panel.getByText('Course staff write the lessons and propose the course. They can’t approve their own proposal.')).toBeVisible()
    await expect(panel.getByText(text, { exact: true })).toBeVisible()
    await expect(panel.getByRole('button')).toHaveCount(0)
  })
}

// Issue 104: the lessons of a published course are fixed, and an archived one takes no proposals.
for (const [status, texts] of [
  ['published', ['Course staff propose corrections. They can’t approve their own proposals.', 'You and 2 other people are on the course staff. Names aren’t shown here.']],
  ['archived', ['You and 2 other people are on the course staff. Names aren’t shown here.']],
] as const) {
  test(`a platform course says what its staff can still do: ${status}`, async ({ page }) => {
    await open(page, 'open', [USER.id, 'u2', 'u3'], status)
    await page.getByRole('tab', { name: 'Access and people' }).click()
    await expect(page.getByRole('region', { name: 'Course staff' }).getByRole('paragraph')).toHaveText([...texts])
  })
}
