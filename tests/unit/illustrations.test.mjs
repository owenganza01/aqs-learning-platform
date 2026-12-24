import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

// The 15 approved spot illustrations (Figma page 03, exported 24 December 2026). Two are bundled with the app
// (src/assets) so they show even when the connection has dropped; the rest are served from public/.
const PUBLIC = ['empty', 'no-courses', 'no-results', 'success', 'course-complete', 'certificate', 'not-found', 'access-denied', 'upload', 'welcome', 'invitation', 'all-reviewed', 'no-people']
const BUNDLED = ['offline', 'error']

test('all 15 approved illustrations exist as small, safe 160 × 120 SVG files', () => {
  const files = [
    ...PUBLIC.map((name) => new URL(`../../public/images/illustrations/${name}.svg`, import.meta.url)),
    ...BUNDLED.map((name) => new URL(`../../src/assets/illustrations/${name}.svg`, import.meta.url)),
  ]
  assert.equal(files.length, 15)
  for (const file of files) {
    assert.ok(existsSync(file), file.pathname)
    const svg = readFileSync(file, 'utf8')
    assert.match(svg, /viewBox="0 0 160 120"/)
    assert.ok(svg.length < 10_000, `${file.pathname} is small`)
    assert.doesNotMatch(svg, /<image|<script|<foreignObject|href="http/i)
  }
})

test('the hero and sign-in photos are gone from the app', () => {
  for (const path of ['../../public/images/landing/team-working-office.jpg', '../../public/images/auth/learner-video-call.jpg']) {
    assert.equal(existsSync(new URL(path, import.meta.url)), false, path)
  }
  const orbit = readFileSync(new URL('../../public/images/auth/orbit.svg', import.meta.url), 'utf8')
  assert.ok(orbit.length < 10_000)
  assert.doesNotMatch(orbit, /<image|<script|href="http/i)
})
