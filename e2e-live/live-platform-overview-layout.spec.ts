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

// Issue 26 (staging audit, December 2026): on small laptops the other columns squeezed the organization's
// name until its words broke in the middle. The Suspended row has the widest status, so it leaves the least room.
const LONG_NAME = 'Z'.repeat(80)
const NAMES = ['ZZ Manufacturing Co', 'ZZ Suspended Co', LONG_NAME]
const NAMED = NAMES.map((org_name, i) => ({ ...REPORT[0], org_id: `00000000-0000-4000-8000-0000000000d${i}`, org_name, org_status: i === 1 ? 'suspended' : 'active' }))

/** Opens the page with these organizations and measures its table. `broken` lists each word that is on more than one line. */
async function measureNames(page: Page, address: string, width: number, rows: typeof NAMED) {
  await page.setViewportSize({ width, height: 900 })
  await signIn(page)
  await mockSupabase(page, {
    tables: { ...sessionTables(), platform_admins: () => ({ json: [{ user_id: USER.id }] }) },
    rpc: { platform_report: () => ({ json: [...rows, REPORT[1]] }) },
  })
  await page.goto(address)
  await expect(page.getByRole('table', { name: 'Organizations' })).toBeVisible()
  // Test browsers draw no scrollbar; this stands in for the 15 px it takes from the page on Windows.
  await page.addStyleTag({ content: 'html { padding-right: 15px; }' })
  await page.evaluate(() => document.fonts.ready)
  return page.getByRole('table', { name: 'Organizations' }).evaluate((table) => {
    const box = table.parentElement!
    const broken: string[] = []
    for (const link of table.querySelectorAll('tbody a')) {
      const text = link.firstChild!
      for (const word of text.textContent!.matchAll(/\S+/g)) {
        const range = document.createRange()
        range.setStart(text, word.index)
        range.setEnd(text, word.index + word[0].length)
        if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) broken.push(word[0])
      }
    }
    const root = document.documentElement
    return { names: table.querySelectorAll('tbody a').length, broken, room: box.clientWidth, tableOverflow: box.scrollWidth - box.clientWidth, pageOverflow: root.scrollWidth - root.clientWidth }
  })
}

for (const address of ['/admin', '/admin/organizations']) {
  for (const width of [1024, 1100, 1199, 1200, 1280]) {
    test(`${address} at ${width} px keeps each word of an organization's name on one line, without sideways scrolling`, async ({ page }) => {
      // With and without the long name: its row alone would widen the name column and hide the fault.
      for (const rows of [NAMED.slice(0, 2), NAMED]) {
        const m = await measureNames(page, address, width, rows)
        expect(m.names).toBe(rows.length)
        expect(m.broken.filter((word) => word !== LONG_NAME), `words broken in a table of ${m.room} px`).toEqual([])
        expect(m.tableOverflow, `sideways scroll in a table of ${m.room} px`).toBeLessThanOrEqual(0)
      }
    })
  }

  for (const width of [1024, 768, 390]) {
    test(`${address} at ${width} px: a long organization name without a space makes neither the page nor the table overflow`, async ({ page }) => {
      const m = await measureNames(page, address, width, NAMED)
      expect(m.names).toBe(NAMED.length)
      expect(m.tableOverflow).toBeLessThanOrEqual(0)
      expect(m.pageOverflow).toBeLessThanOrEqual(0)
    })
  }
}
