// Unit tests for the donut chart maths (redesign phase 2): src/components/ui/Chart/donut-model.ts.
// Run: npm run test:unit
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MIN_SLICE, donutSlices, donutTotal, slicePath } from '../../src/components/ui/Chart/donut-model.ts'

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
