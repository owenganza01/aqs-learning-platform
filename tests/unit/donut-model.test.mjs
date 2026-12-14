// Unit tests for the donut chart maths (redesign phase 2): src/components/ui/Chart/donut-model.ts.
// Run: npm run test:unit
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MIN_SLICE, donutShares, donutSlices, donutTotal, slicePath } from '../../src/components/ui/Chart/donut-model.ts'

const FULL = Math.PI * 2

test('the total ignores zero, negative and non-numeric values', () => {
  assert.equal(donutTotal([{ label: 'a', value: 3 }, { label: 'b', value: 0 }, { label: 'c', value: -2 }, { label: 'd', value: Number.NaN }]), 3)
})

test('slices cover the full circle in order, from the top, and skip zero values', () => {
  const slices = donutSlices([{ label: 'Accepted', value: 186 }, { label: 'Pending', value: 14 }, { label: 'Expired', value: 0 }, { label: 'Revoked', value: 2 }])
  assert.deepEqual(slices.map((s) => s.label), ['Accepted', 'Pending', 'Revoked'])
  assert.equal(slices[0].start, 0)
  for (let i = 1; i < slices.length; i++) assert.ok(Math.abs(slices[i].start - slices[i - 1].end) < 1e-9)
  assert.ok(Math.abs(slices.at(-1).end - FULL) < 1e-9)
  assert.deepEqual(slices.map((s) => s.percent), [92, 7, 1])
})

test('a tiny slice is drawn at least at the minimum angle, and the others shrink to make room', () => {
  const slices = donutSlices([{ label: 'big', value: 999 }, { label: 'tiny', value: 1 }])
  const tiny = slices[1].end - slices[1].start
  assert.ok(tiny >= MIN_SLICE * 0.99, `tiny slice ${tiny}`)
  assert.equal(slices[1].percent, 0)
})

test('nothing to draw gives no slices', () => {
  assert.deepEqual(donutSlices([]), [])
  assert.deepEqual(donutSlices([{ label: 'a', value: 0 }]), [])
})

test('a single value draws one full ring; paths are closed and use both radii', () => {
  const [only] = donutSlices([{ label: 'only', value: 5 }])
  assert.equal(only.percent, 100)
  const d = slicePath(68, 68, 20, only.start, only.end)
  assert.match(d, /^M[\d.]+ [\d.]+A68 68 0 1 1 .*A48 48 0 1 0 .*Z$/)
  const half = slicePath(68, 68, 20, 0, Math.PI)
  assert.match(half, /A68 68 0 0 1 /)
})

test('printed shares always add up to 100%, by the largest remainder', () => {
  assert.deepEqual(donutShares([{ label: 'a', value: 1 }, { label: 'b', value: 1 }, { label: 'c', value: 1 }]), ['34%', '33%', '33%'])
  assert.deepEqual(donutShares([{ label: 'Accepted', value: 186 }, { label: 'Pending', value: 14 }, { label: 'Expired', value: 9 }, { label: 'Revoked', value: 2 }]), ['88%', '7%', '4%', '1%'])
  for (const counts of [[7, 7, 7], [1, 2, 3, 4], [50, 25, 25], [999, 1, 0], [3, 3, 3, 3, 3, 3, 3]]) {
    const sum = donutShares(counts.map((value, i) => ({ label: String(i), value }))).reduce((n, s) => n + (s === '<1%' ? 0 : s === '>99%' ? 100 : parseInt(s, 10)), 0)
    assert.equal(sum, 100, `shares of ${counts} add to ${sum}`)
  }
})

test('a small count never prints as 0%, and zero prints 0%', () => {
  assert.deepEqual(donutShares([{ label: 'many', value: 999 }, { label: 'one', value: 1 }, { label: 'none', value: 0 }]), ['>99%', '<1%', '0%'])
  assert.deepEqual(donutShares([{ label: 'many', value: 1999 }, { label: 'one', value: 1 }]), ['>99%', '<1%'])
  assert.deepEqual(donutShares([{ label: 'all', value: 12 }, { label: 'none', value: 0 }]), ['100%', '0%'])
})

test('no data prints 0% for every row', () => {
  assert.deepEqual(donutShares([{ label: 'a', value: 0 }, { label: 'b', value: 0 }]), ['0%', '0%'])
})

test('the drawn angles stay close to the true shares: at most the minimum slice is borrowed', () => {
  const data = [{ label: 'big', value: 997 }, { label: 'tiny', value: 1 }, { label: 'tiny2', value: 2 }]
  const slices = donutSlices(data)
  const total = 1000
  for (const s of slices) {
    const trueAngle = (FULL * s.value) / total
    assert.ok(Math.abs(s.end - s.start - trueAngle) <= 2 * MIN_SLICE, `${s.label} is drawn near its share`)
  }
})
