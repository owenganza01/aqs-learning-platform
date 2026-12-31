import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { chooseAction, invite } from './admin-steps.js'
import { COURSE, mockSupabase, sessionTables, signIn, USER, type Mock } from './mock-supabase.js'
import { settleAnimations } from '../e2e/settle-animations.js'

// Handoff Assignment 2 (16 November 2026): the Organization Workspace, against a MOCKED Supabase API.
// - every revoke, suspend and remove asks through the one high-impact confirmation, and Cancel sends nothing;
// - the overview heading names the organization; no page says "Welcome back";
// - after an invitation with no email sent, the link and Copy link are the next step, on screen at 390 px;
// - "Organization details" (read-only), without the empty Branding card;
// - links into the Teaching Studio say so; at most one primary button per page;
// - axe is clean on the four pages at 1440, 768 and 390 px, and on the open dialog.
// Synthetic data only.

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ZZ Training Co', slug: 'abc', status: 'active' }
const OTHER = { user_id: '00000000-0000-4000-8000-0000000000a7', full_name: 'ZZ Other Person', email: 'other@example.test', roles: ['learner'], status: 'active', created_at: '2026-10-01T00:00:00Z' }
const PENDING = { id: 'i1', org_id: ORG.id, email: 'new.person@example.test', role: 'learner', status: 'pending', created_at: '2026-10-28T00:00:00Z', expires_at: '2099-01-01T00:00:00Z', accepted_at: null }
const LINK = 'http://localhost/invite#t=zz-test-link'
const PAGES = [
  { path: '/o/abc/manage', heading: 'ZZ Training Co overview' },
  { path: '/o/abc/manage/members', heading: 'People' },
  { path: '/o/abc/manage/members?tab=invitations', heading: 'People' },
  { path: '/o/abc/manage/members?tab=domains', heading: 'People' },
  { path: '/o/abc/manage/settings', heading: 'Organization details' },
]

async function setup(page: Page): Promise<Mock> {
  await signIn(page)
  page.on('dialog', (d) => {
    throw new Error(`a native browser dialog appeared: ${d.message()}`)
  })
  return mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'org_admin' }], organizations: ORG }]),
      invitations: () => ({ json: [PENDING] }),
      courses: () => ({
        json: [{ ...COURSE, org_id: ORG.id, owner_type: 'organization', status: 'published', enrollment_policy: 'open', publication_requested_at: null, course_staff: [{ user_id: USER.id }] }],
      }),
    },
    rpc: {
      organization_suspended_members: () => ({ json: [] }),
      organization_members: () => ({
        json: [{ user_id: USER.id, full_name: USER.name, email: USER.email, roles: ['org_admin'], status: 'active', created_at: '2026-10-01T00:00:00Z' }, OTHER],
      }),
      set_membership_status: () => ({ json: null }),
      revoke_invitation: () => ({ json: null }),
      organization_profile: () => ({ json: [] }),
      course_people: () => ({ json: [] }),
    },
    functions: {
      invitations: () => ({ json: { invitationId: 'inv2', emailSent: false, link: LINK } }),
    },
  })
}

async function ready(page: Page, heading: string) {
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
  await page.waitForLoadState('networkidle')
}

/** Cancel and Escape send nothing; the dialog has the pattern's parts; confirming sends one call. */
async function confirmsThroughPattern(page: Page, mock: Mock, open: () => Promise<void>, trigger: ReturnType<Page['getByRole']>, title: string, confirmLabel: string, rpcName: string, undoable: boolean) {
  await open()
  const dialog = page.getByRole('dialog', { name: title })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  // An opaque card: the page must not show through the message
  expect(await dialog.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)')
  const confirmButton = dialog.getByRole('button', { name: confirmLabel })
  await expect(confirmButton).toHaveClass(/_danger_/)
  await expect(dialog.locator('[data-undo]')).toHaveAttribute('data-undo', undoable ? 'yes' : 'no')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await open()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
  expect(mock.calls.filter((c) => c.name === rpcName)).toHaveLength(0)
  await open()
  await confirmButton.click()
  await expect.poll(() => mock.calls.filter((c) => c.name === rpcName).length).toBe(1)
}

test('revoking an invitation asks first, naming the address; Cancel and Escape send nothing', async ({ page }) => {
  const mock = await setup(page)
  await page.goto('/o/abc/manage/invitations')
  await ready(page, 'People')
  await confirmsThroughPattern(
    page,
    mock,
    () => page.getByRole('button', { name: 'Revoke the invitation for new.person@example.test' }).click(),
    page.getByRole('button', { name: 'Revoke the invitation for new.person@example.test' }),
    'Revoke the invitation for new.person@example.test?',
    'Revoke invitation',
    'revoke_invitation',
    false,
  )
})

test('suspend and remove ask through the same pattern, and say how to undo', async ({ page }) => {
  const mock = await setup(page)
  await page.goto('/o/abc/manage/members')
  await ready(page, 'People')
  await confirmsThroughPattern(page, mock, () => chooseAction(page, 'Actions for ZZ Other Person', 'Suspend…'), page.getByRole('button', { name: 'Actions for ZZ Other Person' }), 'Suspend ZZ Other Person?', 'Suspend member', 'set_membership_status', true)
  mock.calls.length = 0
  await confirmsThroughPattern(
    page,
    mock,
    () => chooseAction(page, 'Actions for ZZ Other Person', 'Remove from the organization…'),
    page.getByRole('button', { name: 'Actions for ZZ Other Person' }),
    'Remove ZZ Other Person from ZZ Training Co?',
    'Remove member',
    'set_membership_status',
    true,
  )
})

for (const width of [1440, 390]) {
  // CHANGED (26 December 2026): a row had up to five buttons. They are one menu now, in the order of their consequences.
  test(`a member's actions are one menu that fits the screen at ${width} px, removal last and marked`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await setup(page)
    await page.goto('/o/abc/manage/members')
    await ready(page, 'People')
    await page.getByRole('button', { name: 'Actions for ZZ Other Person' }).click()
    const menu = page.getByRole('menu', { name: 'Actions for ZZ Other Person' })
    const items = menu.getByRole('menuitem')
    await expect(items).toHaveText(['Change role…', 'Suspend…', 'Remove from the organization…'])
    await expect(items.last()).toHaveClass(/_danger_/)
    await expect(items.first()).toBeFocused()
    const box = (await menu.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
  })
}

test('a one-time link stays on screen after revoking another invitation and after looking at another tab', async ({ page }) => {
  await setup(page)
  await page.goto('/o/abc/manage/members')
  await ready(page, 'People')
  await invite(page, 'sam@example.test')
  const link = page.getByLabel('Invitation link', { exact: true })
  await expect(link).toHaveValue(LINK)
  await page.getByRole('button', { name: 'Revoke the invitation for new.person@example.test' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Revoke invitation' }).click()
  await expect(page.getByText('The invitation for new.person@example.test was revoked.')).toBeVisible()
  await expect(link).toHaveValue(LINK)
  await page.getByRole('tab', { name: /^Members/ }).click()
  await page.getByRole('tab', { name: /^Invitations/ }).click()
  await expect(link).toHaveValue(LINK)
})

test('at 390 px, an invitation with no email sent shows the link and Copy link on screen, with the expiry date', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await setup(page)
  await page.goto('/o/abc/manage/invitations')
  await ready(page, 'People')
  await invite(page, 'sam@example.test')
  const result = page.locator('[data-invitation-link]')
  await expect(result.getByRole('heading', { name: 'Copy the invitation link for sam@example.test' })).toBeVisible()
  const copy = page.getByRole('button', { name: 'Copy link' })
  await expect(copy).toBeFocused()
  await expect(copy).toBeInViewport({ ratio: 1 })
  await expect(page.getByLabel('Invitation link', { exact: true })).toHaveValue(LINK)
  await expect(page.getByLabel('Invitation link', { exact: true })).toBeInViewport({ ratio: 1 })
  await expect(result).toContainText(/work until \d{1,2} \w+ \d{4}/)
  // The link is the clear next step: focus is on it; the page keeps its one primary button.
  await expect(page.locator('#main-content [class*="_primary_"]')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
})

test('the overview heading names the organization, and no Organization Workspace page says "Welcome back"', async ({ page }) => {
  await setup(page)
  for (const { path, heading } of PAGES) {
    await page.goto(path)
    await ready(page, heading)
    await expect(page.getByText(/Welcome back/)).toHaveCount(0)
  }
})

test('Organization details: menu and heading, read-only, no Branding card, same address', async ({ page }) => {
  await setup(page)
  await page.goto('/o/abc/manage')
  await ready(page, 'ZZ Training Co overview')
  await page.getByRole('link', { name: 'Organization details' }).first().click()
  await expect(page).toHaveURL(/\/o\/abc\/manage\/settings$/)
  await ready(page, 'Organization details')
  await expect(page.getByRole('heading', { name: 'Branding' })).toHaveCount(0)
  await expect(page.getByText('Coming later.')).toHaveCount(0)
  await expect(page.locator('#main-content').getByRole('textbox')).toHaveCount(0)
})

// Redesign (25 December 2026): an admin's workspace includes its courses, so there is no other studio to announce;
// each link is named after what it opens.
test('links from the overview to courses and results say where they go', async ({ page }) => {
  await setup(page)
  await page.goto('/o/abc/manage')
  await ready(page, 'ZZ Training Co overview')
  const main = page.locator('#main-content')
  await expect(main.getByRole('link', { name: 'Quiz results', exact: true })).toHaveAttribute('href', '/o/abc/teach/learners?tab=results')
  await expect(main.getByRole('link', { name: 'All courses', exact: true })).toHaveAttribute('href', '/o/abc/teach/courses')
  await expect(main.getByRole('link', { name: COURSE.title, exact: true })).toHaveAttribute('href', `/o/abc/teach/courses/${COURSE.id}`)
})

test('at most one primary button on each Organization Workspace page', async ({ page }) => {
  await setup(page)
  for (const { path, heading } of PAGES) {
    await page.goto(path)
    await ready(page, heading)
    expect(await page.locator('#main-content [class*="_primary_"]').count(), path).toBeLessThanOrEqual(1)
  }
})

async function expectAccessible(page: Page) {
  await settleAnimations(page)
  const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([])
}

for (const width of [1440, 768, 390]) {
  test.describe(`Organization Workspace accessibility at ${width} px`, () => {
    for (const { path, heading } of PAGES) {
      test(`${path} has no axe violations`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 })
        await setup(page)
        await page.goto(path)
        await ready(page, heading)
        await expectAccessible(page)
      })
    }

    test('the open revoke and remove dialogs have no axe violations', async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await setup(page)
      await page.goto('/o/abc/manage/invitations')
      await ready(page, 'People')
      await page.getByRole('button', { name: 'Revoke the invitation for new.person@example.test' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await expectAccessible(page)
      await page.keyboard.press('Escape')
      await page.goto('/o/abc/manage/members')
      await ready(page, 'People')
      await chooseAction(page, 'Actions for ZZ Other Person', 'Remove from the organization…')
      await expect(page.getByRole('dialog')).toBeVisible()
      await expectAccessible(page)
    })

    test('the invitation link result has no axe violations', async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await setup(page)
      await page.goto('/o/abc/manage/invitations')
      await ready(page, 'People')
      await invite(page, 'sam@example.test')
      await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible()
      await expectAccessible(page)
    })
  })
}
