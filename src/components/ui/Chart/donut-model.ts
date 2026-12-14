/*
 * Redesign phase 2 (approved Figma "Data visualisation" board): the numbers behind the donut chart, kept
 * free of React so they can be unit tested. A donut shows parts of one whole (statuses that add up to a
 * total). Slices start at the top and run clockwise in the order given. A small non-zero slice is drawn at
 * a minimum angle so it stays visible; its true share is always printed in the legend and the table.
 */
import type { ChartDatum } from './chart-model'

export type DonutSlice = {
  label: string
  value: number
  /** Share of the total, rounded to a whole percent (the legend prints donutShares). */
  percent: number
  /** Start and end angles in radians, measured clockwise from the top. */
  start: number
  end: number
}

/** Smallest angle drawn for a non-zero slice (about 5 degrees). */
export const MIN_SLICE = 0.09
/** Gap between neighbouring slices, in radians. */
export const SLICE_GAP = 0.035

export function donutTotal(data: ChartDatum[]): number {
  return data.reduce((n, d) => n + (Number.isFinite(d.value) && d.value > 0 ? d.value : 0), 0)
}

export function donutSlices(data: ChartDatum[]): DonutSlice[] {
  const total = donutTotal(data)
  if (total <= 0) return []
  const shown = data.filter((d) => Number.isFinite(d.value) && d.value > 0)
  const full = Math.PI * 2
  // Slices under the minimum get exactly the minimum; the rest of the circle is shared by the others in
  // proportion to their values, so every slice keeps its order and the circle stays full.
  const small = shown.map((d) => (full * d.value) / total < MIN_SLICE)
  const smallCount = small.filter(Boolean).length
  const restTotal = shown.reduce((n, d, i) => n + (small[i] ? 0 : d.value), 0)
  const restAngle = full - smallCount * MIN_SLICE
  const angles = shown.map((d, i) => (small[i] || restTotal <= 0 ? (restTotal <= 0 ? full / shown.length : MIN_SLICE) : (restAngle * d.value) / restTotal))
  let at = 0
  return shown.map((d, i) => {
    const start = at
    at += angles[i]
    return { label: d.label, value: d.value, percent: Math.round((d.value * 100) / total), start, end: at }
  })
}

/**
 * The share of each datum as printed in the legend and the table, in the same order as the data.
 * Whole percents by the largest-remainder method, so the printed shares always add up to 100%; a count
 * that is not zero but rounds to 0% prints "<1%" so it never reads as nothing, and one that is not the whole
 * but rounds to 100% prints ">99%". Zero or invalid counts print "0%".
 */
export function donutShares(data: ChartDatum[]): string[] {
  const total = donutTotal(data)
  const valid = data.map((d) => (Number.isFinite(d.value) && d.value > 0 ? d.value : 0))
  if (total <= 0) return valid.map(() => '0%')
  const exact = valid.map((v) => (v * 100) / total)
  const whole = exact.map(Math.floor)
  let left = 100 - whole.reduce((a, b) => a + b, 0)
  const order = exact.map((e, i) => ({ i, rest: e - whole[i] })).sort((a, b) => b.rest - a.rest || a.i - b.i)
  for (const { i } of order) {
    if (left <= 0) break
    whole[i] += 1
    left -= 1
  }
  return whole.map((w, i) => (valid[i] > 0 && w === 0 ? '<1%' : w === 100 && valid[i] < total ? '>99%' : `${w}%`))
}

/** SVG path for one ring slice, centred on (c, c), outer radius r, ring thickness w. */
export function slicePath(c: number, r: number, w: number, start: number, end: number, gap = SLICE_GAP): string {
  const full = end - start >= Math.PI * 2 - 1e-6
  const a0 = full ? 0 : start + gap / 2
  const a1 = full ? Math.PI * 2 - 1e-4 : end - gap / 2
  if (a1 <= a0) return ''
  const ri = r - w
  const pt = (rad: number, angle: number) => [c + rad * Math.sin(angle), c - rad * Math.cos(angle)].map((n) => +n.toFixed(3))
  const large = a1 - a0 > Math.PI ? 1 : 0
  const [x0, y0] = pt(r, a0)
  const [x1, y1] = pt(r, a1)
  const [x2, y2] = pt(ri, a1)
  const [x3, y3] = pt(ri, a0)
  return `M${x0} ${y0}A${r} ${r} 0 ${large} 1 ${x1} ${y1}L${x2} ${y2}A${ri} ${ri} 0 ${large} 0 ${x3} ${y3}Z`
}
