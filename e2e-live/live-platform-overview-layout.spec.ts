import { expect, test, type Page } from '@playwright/test'
import { mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

// Presentation readiness V1 (owner approval, 20 November 2026), on the redesigned Platform overview (25 December
// 2026; Figma page 12, screen A): the figures and the organizations table share the page's full width, with one
// even gap between them. MOCKED Supabase API, synthetic data only.

const REPORT = [
  { org_id: '00000000-0000-4000-8000-0000000000b1', org_name: 'ZZ Training Co', org_status: 'active', created_at: '2026-10-01T00:00:00Z', activated_at: '2026-10-02T00:00:00Z', active_org_admins: 1, active_instructors: 2, active_learners: 40, pending_org_admin_invites: 0, pending_instructor_invites: 1, pending_learner_invites: 3, courses_draft: 1, courses_published: 4, courses_archived: 0, platform_admins: null },
  { org_id: null, org_name: null, org_status: null, created_at: null, activated_at: null, active_org_admins: null, active_instructors: null, active_learners: null, pending_org_admin_invites: null, pending_instructor_invites: null, pending_learner_invites: null, courses_draft: 0, courses_published: 2, courses_archived: 0, platform_admins: 2 },
]

async function openOverview(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 })
  await signIn(page)
  await mockSupabase(page, {
    tables: { ...sessionTables(), platform_admins: () => ({ json: [{ user_id: USER.id }] }) },
    rpc: { platform_report: () => ({ json: REPORT }) },
  })
  await page.goto('/admin')
  await expect(page.getByRole('heading', { level: 1, name: 'Platform overview' })).toBeVisible()
  await expect(page.getByRole('table', { name: 'Organizations' })).toBeVisible()
}

for (const width of [1440, 768, 390]) {
  test(`V1 at ${width} px: figures and organizations line up at the page's full width, evenly spaced`, async ({ page }) => {
    await openOverview(page, width)
    const m = await page.evaluate(() => {
      const box = (el: Element) => el.getBoundingClientRect()
      const figures = document.querySelector('dl[aria-label="Platform figures"]')!
      const section = document.querySelector('section[aria-labelledby="organizations-heading"]')!
      const f = box(figures)
      const s = box(section)
      const cells = [...figures.children].map((c) => Math.round(box(c).width))
      return { gap: Math.round(s.top - f.bottom), left: Math.abs(f.left - s.left), right: Math.abs(f.right - s.right), cells, fits: document.documentElement.scrollWidth <= window.innerWidth }
    })
    expect(m.gap).toBeGreaterThanOrEqual(24)
    expect(m.gap).toBeLessThanOrEqual(40)
    expect(m.left).toBeLessThan(1)
    expect(m.right).toBeLessThan(1)
    expect(m.cells).toHaveLength(4)
    expect(Math.max(...m.cells) - Math.min(...m.cells), 'the four figures have the same width').toBeLessThanOrEqual(1)
    expect(m.fits).toBe(true)
  })
}
