import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

// Refinement plan, Phase 3 (16 November 2026): a live workspace menu lists only pages that exist.
// Features outside the first release (messaging, instructor invitations and reports,
// the instructor profile, platform settings) are left out instead of shown dimmed, so no menu item
// leads nowhere. Each workspace also names itself, and the switcher says which workspace is current.
// Against the MOCKED Supabase API.

const ORG = {
  id: '00000000-0000-4000-8000-0000000000b1',
  name: 'ZZ Test Org A',
  slug: 'zz-a',
  status: 'active',
}
const MEMBERSHIP = [
  {
    id: 'mem1',
    org_id: ORG.id,
    status: 'active',
    membership_roles: [{ role: 'instructor' }, { role: 'org_admin' }],
    organizations: ORG,
  },
]

async function open(page: Page, path: string, admin = false) {
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables(MEMBERSHIP),
      ...(admin ? { platform_admins: () => ({ json: [{ user_id: USER.id }] }) } : {}),
      courses: () => ({ json: [] }),
      organizations: () => ({
        json: [{ ...ORG, created_at: '2026-10-01T00:00:00Z' }],
      }),
    },
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(path)
  return page.getByRole('navigation', { name: /workspace|main|primary/i }).first()
}

const CASES = [
  {
    who: 'learner',
    path: '/learn',
    admin: false,
    // A11 (0026): Certificates is built. Profile is in the header account menu (presentation snapshot, 21 November 2026).
    items: ['Home', 'My courses', 'Find courses', 'Certificates'],
  },
  {
    // Redesign (25 December 2026): someone who is both has one workspace, with everything they may do in it.
    who: 'organization admin on a teaching page',
    path: `/o/${ORG.slug}/teach`,
    admin: false,
    items: ['Overview', 'Courses', 'Learners', 'Certificates', 'Members', 'Invitations and domains', 'Organization details'],
  },
  {
    who: 'organization admin',
    path: `/o/${ORG.slug}/manage`,
    admin: false,
    items: ['Overview', 'Courses', 'Learners', 'Certificates', 'Members', 'Invitations and domains', 'Organization details'],
  },
  {
    who: 'platform admin',
    path: '/admin',
    admin: true,
    items: ['Overview', 'Organizations', 'Workspace requests', 'Courses', 'Video reviews', 'Reports', 'Support lookup'],
  },
]

for (const { who, path, admin, items } of CASES) {
  test(`${who}: the menu lists only working pages, none dimmed`, async ({ page }) => {
    const nav = await open(page, path, admin)
    await expect(nav.getByRole('link')).toHaveText(items)
    await expect(nav.locator('[aria-disabled="true"]')).toHaveCount(0)
  })
}

test('instructor: the menu lists only the teaching pages', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: { ...sessionTables([{ ...MEMBERSHIP[0], membership_roles: [{ role: 'instructor' }] }]), courses: () => ({ json: [] }) } })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/o/${ORG.slug}/teach`)
  const nav = page.getByRole('navigation', { name: 'Workspace' })
  await expect(nav.getByRole('link')).toHaveText(['Dashboard', 'Courses', 'Learners'])
  await expect(nav.locator('[aria-disabled="true"]')).toHaveCount(0)
})

test('the workspace switcher names the current workspace for screen readers', async ({ page }) => {
  await open(page, `/o/${ORG.slug}/manage`)
  const button = page.getByRole('button', { name: /Switch workspace/ })
  await expect(button).toHaveAccessibleName('Switch workspace, current: ZZ Test Org A · Organization workspace')
  await button.click()
  await expect(page.getByRole('list', { name: 'Workspaces' }).getByRole('link', { name: /Organization workspace/ })).toHaveAttribute(
    'aria-current',
    'true',
  )
})

// Phase 3, found by the journey walkthroughs: a progress bar shown without its label (the instructor's
// Learners table) must keep its width when the table becomes cards on phones and tablets.
test('a progress bar in a learners table keeps its width on phones and tablets', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables(MEMBERSHIP),
      courses: () => ({
        json: [{ ...COURSE, org_id: ORG.id, owner_type: 'organization', status: 'published', enrollment_policy: 'open', publication_requested_at: null, course_staff: [{ user_id: USER.id }] }],
      }),
      course_instructor_names: () => ({ json: [{ display_name: 'Dr. Amara N.' }] }),
      enrollments: () => ({ json: [] }),
    },
    rpc: {
      course_learners: () => ({
        json: [{ user_id: 'u1', display_name: 'Late Learner', source: 'assigned', status: 'active', enrolled_at: '2026-10-01T00:00:00Z', due_at: '2026-10-10T00:00:00Z', completed_at: null, lessons_completed: 1, lessons_total: 2 }],
      }),
      quiz_results: () => ({ json: [] }),
      course_people: () => ({ json: [] }),
    },
  })
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/o/${ORG.slug}/teach/learners`)
    const bar = page.getByRole('table').getByRole('progressbar', { name: /Late Learner progress/ })
    await expect(bar).toBeVisible()
    expect((await bar.boundingBox())!.width, `progress bar width at ${width} px`).toBeGreaterThan(80)
  }
})

// PR #67 audit (7 December 2026): the header account menu is a disclosure like the public one, Escape
// returns focus to its button, and Settings appears only where a settings page exists.
test('account menu: keyboard, Escape and Settings only where it leads somewhere', async ({ page }) => {
  const nav = await open(page, `/o/${ORG.slug}/manage`)
  await expect(nav).toBeVisible()
  const button = page.getByRole('button', { name: /^Account menu for/ })
  await expect(button).not.toHaveAttribute('aria-haspopup', /.+/)
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(button).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('[role="menu"], [role="menuitem"]')).toHaveCount(0)
  // Phase 3 (W2): the item is named like the page it opens.
  const menu = page.locator(`#${await button.getAttribute('aria-controls')}`)
  await expect(menu.getByRole('link', { name: 'Organization details', exact: true })).toHaveAttribute('href', `/o/${ORG.slug}/manage/settings`)
  await expect(menu.getByRole('link', { name: 'Settings', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  await expect(button).toBeFocused()
})

for (const { who, path, admin } of [
  { who: 'learner', path: '/learn', admin: false },
  { who: 'platform admin', path: '/admin', admin: true },
]) {
  test(`account menu: ${who} sees no Settings item, because there is no settings page`, async ({ page }) => {
    await open(page, path, admin)
    await page.getByRole('button', { name: /^Account menu for/ }).click()
    await expect(page.getByRole('link', { name: 'Profile', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveCount(0)
  })
}

// Phase 3 (staging review): on a phone, a page outside the menu (Profile) is named in the top bar by its
// own title, with the workspace under it, like the menu pages.
test('the phone top bar names Profile, with the workspace under it', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, { tables: { ...sessionTables(MEMBERSHIP), courses: () => ({ json: [] }) } })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/profile')
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible()
  const bar = page.locator('[data-workspace-identity="header"]')
  await expect(bar).toContainText('Profile')
  await expect(bar).toContainText('My learning')
})
