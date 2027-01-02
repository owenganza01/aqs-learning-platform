import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn, USER, type Mock } from './mock-supabase.js'

/*
 * What course_tasks (0053) brings to the lists and home pages: a declined draft is told apart (issue 74).
 * MOCKED Supabase API, synthetic data only. Who gets which row is decided by the database (pgTAP 441).
 */

const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ZZ Training Co', slug: 'abc', status: 'active' }
const course = (n: number, title: string, more: object = {}) => ({
  ...COURSE, id: `00000000-0000-4000-8000-0000000000d${n}`, title, slug: `zz-${n}`, org_id: ORG.id, owner_type: 'organization', status: 'draft',
  publication_requested_at: null, course_staff: [{ user_id: USER.id }], ...more,
})
const REFUSED = course(1, 'ZZ Refused course')
const PROPOSED = course(2, 'ZZ Proposed course', { publication_requested_at: '2026-12-28T09:00:00Z' })
const PLAIN = course(3, 'ZZ Plain course')
const PUBLISHED = course(4, 'ZZ Published course', { status: 'published' })

const task = (c: { id: string; title: string }, more: object = {}) => ({
  course_id: c.id, course_title: c.title, to_approve: false, declined_at: null, captions_to_check: 0, corrections_to_decide: 0, ...more,
})
const DECLINED = task(REFUSED, { declined_at: '2026-12-27T09:00:00Z' })
const MISSING = { status: 404, json: { code: 'PGRST202', message: 'Could not find the function' } }
const FAILED = { status: 500, json: { code: 'XX000', message: 'failed' } }

interface Setup {
  role?: 'org_admin' | 'instructor'
  platform?: boolean
  courses?: unknown[]
  rpc?: Mock['rpc']
}

async function setup(page: Page, { role = 'org_admin', platform = false, courses = [REFUSED, PROPOSED, PLAIN, PUBLISHED], rpc = {} }: Setup): Promise<Mock> {
  await signIn(page)
  return mockSupabase(page, {
    tables: {
      ...sessionTables(platform ? [] : [{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role }], organizations: ORG }]),
      ...(platform ? { platform_admins: () => ({ json: [{ user_id: USER.id }] }) } : {}),
      invitations: () => ({ json: [] }),
      // The platform's own courses are asked for without an organization; organization courses by what waits.
      courses: ({ url }) => ({ json: platform && url.searchParams.get('org_id') !== 'is.null' ? [] : courses }),
      enrollments: () => ({ json: [] }),
    },
    rpc: {
      organization_members: () => ({ json: [{ user_id: USER.id, full_name: USER.name, email: USER.email, roles: [role, 'learner', 'instructor'], member_since: '2026-10-01T00:00:00Z' }] }),
      org_learning_summary: () => ({ json: [] }),
      course_learning_summary: () => ({ json: [] }),
      course_people: () => ({ json: [] }),
      course_tasks: () => ({ json: [] }),
      ...rpc,
    },
  })
}

const LISTS = [
  { name: 'the teaching home', path: '/o/abc/teach', org: ORG.id, role: 'instructor' as const },
  { name: 'the course list', path: '/o/abc/teach/courses', org: ORG.id, role: 'instructor' as const },
  { name: 'the organization overview', path: '/o/abc/manage', org: ORG.id, role: 'org_admin' as const },
  { name: 'the platform courses', path: '/admin/courses', org: null, platform: true },
]

const row = (page: Page, title: string) => page.getByRole('row').filter({ hasText: title })

// Issue 74: a declined course looked like any other draft.
for (const { name, path, org, ...who } of LISTS) {
  test(`${name} says which draft was not approved`, async ({ page }) => {
    const mock = await setup(page, { ...who, rpc: { course_tasks: () => ({ json: [DECLINED] }) } })
    await page.goto(path)
    await expect(row(page, 'ZZ Refused course')).toContainText('Not approved')
    await expect(row(page, 'ZZ Proposed course')).toContainText('Awaiting approval')
    await expect(row(page, 'ZZ Plain course')).toContainText('Draft')
    expect(mock.calls.find((c) => c.name === 'course_tasks')?.body).toEqual({ p_org: org })
  })

  for (const [when, answer] of [['before migration 0053', MISSING], ['when the question fails', FAILED]] as const) {
    test(`${name} stays as it was ${when}`, async ({ page }) => {
      await setup(page, { ...who, rpc: { course_tasks: () => answer } })
      await page.goto(path)
      await expect(row(page, 'ZZ Refused course')).toContainText('Draft')
      await expect(row(page, 'ZZ Proposed course')).toContainText('Awaiting approval')
    })
  }
}

test('a course proposed again after a decline is awaiting approval', async ({ page }) => {
  await setup(page, { role: 'instructor', rpc: { course_tasks: () => ({ json: [task(PROPOSED, { declined_at: '2026-12-27T09:00:00Z' })] }) } })
  await page.goto('/o/abc/teach/courses')
  await expect(row(page, 'ZZ Proposed course')).toContainText('Awaiting approval')
})

test('the Drafts tab and the draft figure keep counting a course that was not approved', async ({ page }) => {
  await setup(page, { role: 'instructor', rpc: { course_tasks: () => ({ json: [DECLINED] }) } })
  await page.goto('/o/abc/teach')
  await expect(page.getByText('3 in draft')).toBeVisible()
  await page.goto('/o/abc/teach/courses?status=draft')
  await expect(page.getByRole('tab', { name: 'Drafts' })).toContainText('3')
  await expect(row(page, 'ZZ Refused course')).toContainText('Not approved')
})

test('the list asks for both at the same time and never shows Draft first', async ({ page }) => {
  await setup(page, { role: 'instructor', rpc: { course_tasks: () => ({ json: [DECLINED] }) } })
  const gate: Record<string, () => void> = {}
  const asked: string[] = []
  for (const [name, pattern] of [['courses', '**/rest/v1/courses?**'], ['tasks', '**/rest/v1/rpc/course_tasks']] as const) {
    const open = new Promise<void>((resolve) => (gate[name] = resolve))
    await page.route(pattern, async (route) => {
      if (route.request().method() !== 'OPTIONS') {
        asked.push(name)
        await open
      }
      await route.fallback()
    })
  }
  await page.goto('/o/abc/teach/courses')
  await expect.poll(() => [...new Set(asked)].sort()).toEqual(['courses', 'tasks'])
  gate.courses()
  await page.waitForResponse('**/rest/v1/courses?**')
  await expect(page.getByText('ZZ Refused course')).toHaveCount(0)
  gate.tasks()
  await expect(row(page, 'ZZ Refused course')).toContainText('Not approved')
})

test('the course itself carries the same badge as the lists', async ({ page }) => {
  await setup(page, {
    role: 'instructor',
    courses: [{ ...REFUSED, course_modules: [] }],
    rpc: {
      course_last_decline: () => ({ json: [{ reason: 'Add the emergency numbers.', declined_at: '2026-12-27T09:00:00Z' }] }),
      course_publication_checklist: () => ({ json: [] }),
    },
  })
  await page.goto(`/o/abc/teach/courses/${REFUSED.id}`)
  await expect(page.getByRole('heading', { level: 1 }).getByText('Not approved', { exact: true })).toBeVisible()
})
