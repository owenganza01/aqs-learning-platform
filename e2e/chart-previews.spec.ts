import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { settleAnimations } from './settle-animations.js'

// Handoff 2, Phase C (Revision 2 Phase 8, charts only; Decision 12): the chart component (7-2) in the design
// system, and the Organization Admin (7-3), Instructor (7-4) and Platform counts (7-5) chart previews with
// sample data, in the development preview. Every preview chart says it is sample data.

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const NOTE = 'Sample chart data · not real figures'
const PREVIEWS = [
  { name: 'Organization Admin', path: '/o/sample-org/manage', charts: ['Course completion', 'Overdue assignments by course'] },
  { name: 'Instructor', path: '/o/sample-org/teach', charts: ['Course completion', 'Quiz attempts passed, by course'] },
]
// Redesign phase 2 (approved Figma Data visualisation board): parts of one whole are donut charts.
const DONUTS = [
  { path: '/o/sample-org/manage', title: 'Invitations by status' },
  { path: '/admin', title: 'Organizations by status' },
  { path: '/admin', title: 'Courses by status' },
]

const chart = (page: Page, title: string) => page.getByRole('figure', { name: title })

test('the design system has a Charts section with values, all zero, one item, long labels, loading and empty', async ({ page }) => {
  await page.goto('/design-system')
  const section = page.locator('#charts')
  await expect(section.getByRole('heading', { name: 'Charts' })).toBeVisible()
  for (const title of ['With values', 'All zero', 'One item', 'Long labels', 'Loading', 'Empty']) {
    await expect(section.getByRole('figure', { name: title })).toBeVisible()
  }
  await expect(section.getByRole('figure', { name: 'Loading' }).getByRole('status')).toBeVisible()
  await expect(section.getByRole('figure', { name: 'Empty' })).toContainText('Nothing to show yet.')
  // All zero: no bar has length, each value still reads 0 on the chart and in the table
  // (C4, changed assertion: the drawn length of each bar is measured, not the old "0%" width attribute).
  const zero = section.getByRole('figure', { name: 'All zero' })
  await expect(zero.locator('[data-chart-bar]')).toHaveCount(3)
  for (const width of await zero.locator('[data-chart-bar]').evaluateAll((els) => els.map((e) => (e as SVGGraphicsElement).getBBox().width))) {
    expect(width).toBe(0)
  }
  await expect(zero.locator('[data-chart-value]')).toHaveText(['0', '0', '0'])
  await expect(zero.getByRole('table').getByRole('cell')).toHaveText(['0', '0', '0'])
})

test('the donut handles values, a tiny share, one status, all zero and loading (redesign phase 2)', async ({ page }) => {
  await page.goto('/design-system')
  const states = page.locator('#donut-states')
  const values = states.getByRole('figure', { name: 'Donut: statuses' })
  await expect(values.locator('[data-chart-slice]')).toHaveCount(4)
  await expect(values.getByRole('table').locator('tbody tr')).toHaveText(['Accepted18688%', 'Pending147%', 'Expired94%', 'Revoked21%'])
  await expect(values.getByRole('table').locator('tfoot tr')).toHaveText('Total211100%')
  // A tiny share is still drawn and never prints as 0%.
  const tiny = states.getByRole('figure', { name: 'Donut: a tiny share' })
  await expect(tiny.locator('[data-chart-slice]')).toHaveCount(3)
  await expect(tiny.getByRole('table').locator('tbody td:nth-child(3)')).toHaveText(['>99%', '<1%', '<1%'])
  for (const box of await tiny.locator('[data-chart-slice]').evaluateAll((els) => els.map((e) => { const b = (e as SVGGraphicsElement).getBBox(); return { width: b.width, height: b.height } }))) {
    expect(box.width * box.height).toBeGreaterThan(0)
  }
  // One status: a full ring, the zero statuses still listed with 0%.
  const one = states.getByRole('figure', { name: 'Donut: one status' })
  await expect(one.locator('[data-chart-slice]')).toHaveCount(1)
  await expect(one.getByRole('table').locator('tbody tr')).toHaveText(['Active12100%', 'Draft00%', 'Suspended00%'])
  // All zero: no ring, no "Show as table", the empty message instead.
  const zero = states.getByRole('figure', { name: 'Donut: nothing yet' })
  await expect(zero).toContainText('No invitations sent yet.')
  await expect(zero.locator('[data-chart-donut]')).toHaveCount(0)
  await expect(zero.getByRole('button', { name: 'Show as table' })).toHaveCount(0)
  // Loading: a status for screen readers, no numbers yet.
  const loading = states.getByRole('figure', { name: 'Donut: waiting for data' })
  await expect(loading.getByRole('status', { name: 'Loading Donut: waiting for data' })).toBeVisible()
  await expect(loading.locator('[data-chart-slice]')).toHaveCount(0)
})

test('cards keep 32 px of inner space on desktop and 20 px on phones (Phase 3 staging review)', async ({ page }) => {
  const card = () => page.locator('#donut-states').getByRole('figure', { name: 'Donut: statuses' }).locator('xpath=..')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/design-system')
  await expect(card()).toHaveCSS('padding-top', '32px')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(card()).toHaveCSS('padding-top', '20px')
  await expect(card()).toHaveCSS('padding-left', '20px')
})

for (const width of [1440, 768, 390]) {
  test(`donuts fit at ${width} px: the ring keeps its size and the legend is never cut off`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/design-system')
    const figure = page.locator('#donut-states').getByRole('figure', { name: 'Donut: statuses' })
    await figure.scrollIntoViewIfNeeded()
    const ring = await figure.locator('svg').boundingBox()
    expect(ring?.width).toBe(136)
    const fig = await figure.boundingBox()
    for (const row of await figure.locator('li').all()) {
      const box = await row.boundingBox()
      expect(box && fig && box.x + box.width <= fig.x + fig.width + 0.5).toBe(true)
    }
  })
}

for (const { name, path, charts } of PREVIEWS) {
  test(`${name} preview shows its charts, each labelled as sample data, with every value as text`, async ({ page }) => {
    await page.goto(path)
    for (const title of charts) {
      const figure = chart(page, title)
      await expect(figure).toBeVisible()
      await expect(figure).toContainText(NOTE)
      // Every bar's value is in the table alternative (screen readers) and drawn on the bar, and every
      // label drawn on the chart is a row heading of the table (C4: the values and labels are located by
      // their drawn text, not by the old chart's SVG structure).
      await expect(figure.locator('[data-chart-value]').first()).toBeVisible()
      const values = await figure.locator('[data-chart-value]').allTextContents()
      const table = figure.getByRole('table', { includeHidden: true })
      const cells = await table.locator('td').allTextContents()
      expect(values.length).toBeGreaterThan(0)
      expect(cells).toEqual(values)
      const drawnLabels = await figure.locator('[data-chart-label]').evaluateAll((els) => els.map((e) => [...e.querySelectorAll('tspan')].map((t) => t.textContent).join(' ')))
      expect(drawnLabels).toEqual(await table.locator('tbody th').allTextContents())
    }
  })
}

for (const { path, title } of DONUTS) {
  test(`${title} (${path}) is a donut: sample data, every slice in the legend and the table, with its share`, async ({ page }) => {
    await page.goto(path)
    const figure = chart(page, title)
    await expect(figure).toBeVisible()
    await expect(figure).toContainText(NOTE)
    const table = figure.getByRole('table', { includeHidden: true })
    const rows = await table.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('th, td')].map((c) => c.textContent?.trim() ?? '')))
    const total = rows.reduce((n, r) => n + Number(r[1].replace(/,/g, '')), 0)
    expect(total).toBeGreaterThan(0)
    // Every row is in the legend with the same count and share, and the centre shows the total.
    const legend = await figure.locator('[data-chart-donut] li').evaluateAll((lis) => lis.map((li) => [...li.querySelectorAll('span')].map((s) => s.textContent?.trim() ?? '').filter(Boolean)))
    expect(legend).toEqual(rows.map(([label, value, share]) => [label, value, share]))
    for (const [, value, share] of rows) expect(share).toBe(`${Math.round((Number(value.replace(/,/g, '')) * 100) / total)}%`)
    await expect(figure.locator('[data-chart-donut]')).toContainText(total.toLocaleString('en-GB'))
    // One slice per non-zero value; the drawing and legend are hidden from screen readers, the table is not.
    await expect(figure.locator('[data-chart-slice]')).toHaveCount(rows.filter((r) => Number(r[1].replace(/,/g, '')) > 0).length)
    await expect(figure.locator('[data-chart-donut] svg')).toHaveAttribute('aria-hidden', 'true')
    await figure.getByRole('button', { name: 'Show as table' }).click()
    await expect(figure.getByRole('table')).toBeVisible()
    await expect(figure.locator('[data-chart-donut]')).toHaveCount(0)
    await figure.getByRole('button', { name: 'Show as chart' }).click()
    await expect(figure.locator('[data-chart-donut]')).toBeVisible()
  })
}

test('"Show as table" shows the same numbers as a visible table, and back', async ({ page }) => {
  await page.goto('/o/sample-org/manage')
  const figure = chart(page, 'Overdue assignments by course')
  await expect(figure.locator('[data-chart-value]').first()).toBeVisible()
  const values = await figure.locator('[data-chart-value]').allTextContents()
  await figure.getByRole('button', { name: 'Show as table' }).click()
  const table = figure.getByRole('table')
  await expect(table).toBeVisible()
  await expect(table.locator('td')).toHaveText(values)
  await expect(figure.locator('[data-chart-bars]')).toHaveCount(0)
  await figure.getByRole('button', { name: 'Show as chart' }).click()
  await expect(figure.locator('[data-chart-bars]')).toBeVisible()
  await expect(figure.locator('[data-chart-value]')).toHaveText(values)
})

test('hovering a bar shows its label and value in a tooltip; the chart itself is hidden from screen readers', async ({ page }) => {
  await page.goto('/o/sample-org/manage')
  const figure = chart(page, 'Overdue assignments by course')
  const label = (await figure.getByRole('table', { includeHidden: true }).locator('tbody th').nth(1).textContent())!
  const value = (await figure.getByRole('table', { includeHidden: true }).locator('td').nth(1).textContent())!
  await figure.locator('[data-chart-bar]').nth(1).hover()
  const tooltip = figure.locator('.recharts-tooltip-wrapper')
  await expect(tooltip).toContainText(label)
  await expect(tooltip).toContainText(`Overdue: ${value}`)
  // The drawing is aria-hidden and holds nothing focusable; the table carries the figures.
  await expect(figure.locator('[data-chart-bars]')).toHaveAttribute('aria-hidden', 'true')
  expect(await figure.locator('[data-chart-bars] [tabindex]:not([tabindex="-1"]), [data-chart-bars] a, [data-chart-bars] button').count()).toBe(0)
})

test('the chart library loads only on a page with a chart', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (r) => requested.push(r.url()))
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  expect(requested.filter((u) => /recharts|BarChartPlot/.test(u))).toEqual([])
  await page.goto('/o/sample-org/manage')
  await expect(chart(page, 'Course completion').locator('[data-chart-bar]').first()).toBeVisible()
  expect(requested.filter((u) => /recharts|BarChartPlot/.test(u)).length).toBeGreaterThan(0)
})

test('Platform counts are counts only: no person is named', async ({ page }) => {
  await page.goto('/admin')
  for (const title of ['Organizations by status', 'Courses by status']) {
    const labels = await chart(page, title).getByRole('table', { includeHidden: true }).locator('tbody th').allTextContents()
    for (const label of labels) expect(label).toMatch(/^(Active|Draft|Suspended|Published|Archived)$/)
  }
})

test('with reduced motion nothing in a chart animates', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/o/sample-org/manage')
  await expect(chart(page, 'Course completion')).toBeVisible()
  const running = await page.evaluate(() =>
    document.getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.target instanceof Element && ((a.effect as KeyframeEffect).target as Element).closest('figure')).length,
  )
  expect(running).toBe(0)
  // C4: Recharts animates in script, not with CSS, so the bars are also measured: as soon as they are drawn
  // they have their final length and keep it.
  const bars = chart(page, 'Course completion').locator('[data-chart-bar]')
  await expect(bars.first()).toBeVisible()
  const widths = () => bars.evaluateAll((els) => els.map((e) => Math.round((e as SVGGraphicsElement).getBBox().width)))
  const first = await widths()
  await page.waitForTimeout(600)
  expect(await widths()).toEqual(first)
  expect(first.every((w) => w > 0)).toBe(true)
})

for (const width of [1440, 768, 390]) {
  test.describe(`charts at ${width} px`, () => {
    for (const path of ['/design-system', ...PREVIEWS.map((p) => p.path)]) {
      test(`${path}: no axe violations, no sideways scroll and no cut-off chart label`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 })
        await page.goto(path)
        await expect(page.getByRole('figure').first()).toBeVisible()
        await page.waitForLoadState('networkidle')
        await settleAnimations(page)
        // The design system page shows mock components elsewhere; Phase C answers for its Charts section there,
        // and for the whole page on each preview.
        const builder = new AxeBuilder({ page }).withTags(WCAG_TAGS)
        const result = await (path === '/design-system' ? builder.include('#charts') : builder).analyze()
        expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([])
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
        // Every label and value fits inside its chart, and no label runs into its bar
        // (C4, changed assertion: the drawn label and value text is measured instead of the old chart's list rows).
        await expect(page.locator('figure [data-chart-label]').first()).toBeVisible()
        const cut = await page.locator('figure [data-chart-bars]').evaluateAll((plots) =>
          plots.flatMap((plot) => {
            const box = plot.closest('figure')!.getBoundingClientRect()
            const outside = [...plot.querySelectorAll('[data-chart-label], [data-chart-value]')]
              .filter((el) => {
                const r = el.getBoundingClientRect()
                return r.left < box.left - 1 || r.right > box.right + 1
              })
              .map((el) => `cut: ${el.textContent}`)
            const labels = [...plot.querySelectorAll('[data-chart-label]')]
            const tracks = [...plot.querySelectorAll('[data-chart-track]')]
            const overlapping = labels.flatMap((label, i) => {
              const l = label.getBoundingClientRect()
              const t = tracks[i]?.getBoundingClientRect()
              if (!t) return [`no bar for ${label.textContent}`]
              return l.right <= t.left + 1 || l.bottom <= t.top + 1 ? [] : [`overlaps: ${label.textContent}`]
            })
            return [...outside, ...overlapping]
          }),
        )
        expect(cut).toEqual([])
      })
    }
  })
}
