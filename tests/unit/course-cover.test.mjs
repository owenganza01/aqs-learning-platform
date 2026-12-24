import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import {
  courseCover,
  glyphUrl,
  COURSE_GLYPHS,
  COURSE_TITLE_GLYPHS,
  CATEGORY_STYLES,
} from '../../src/live/components/CourseArtwork/course-cover.ts'

// Synthetic summaries in the stored format; only the category label matters here.
const summaryFor = (category) => `Category: ${category} · Level: Foundation · About 3 hours. ZZ synthetic text.`

// The 14 AQS courses and their category, as verified on staging (24 December 2026).
const COURSES = [
  ['Business Continuity and Emergency Preparedness', 'Environment, Risk & Resilience', 'sage', 'continuity'],
  ['Enterprise Risk Management Fundamentals', 'Environment, Risk & Resilience', 'sage', 'risk'],
  ['Environmental Management and Workplace Sustainability', 'Environment, Risk & Resilience', 'sage', 'environment'],
  ['Business Ethics, Anti-Bribery and Workplace Compliance', 'Compliance & Digital Responsibility', 'blue', 'ethics'],
  ['Cybersecurity Awareness for Employees', 'Compliance & Digital Responsibility', 'blue', 'cybersecurity'],
  ['Data Protection and Workplace Privacy', 'Compliance & Digital Responsibility', 'blue', 'data-protection'],
  ['Customer Service and Client Relationship Management', 'Business & Professional Development', 'amber', 'service'],
  ['Project Management Fundamentals', 'Business & Professional Development', 'amber', 'project'],
  ['Effective Leadership and People Management', 'Leadership & Human Resources', 'clay', 'leadership'],
  ['Human Resource Management Essentials', 'Leadership & Human Resources', 'clay', 'people'],
  ['Internal Auditing and Corrective Action Management', 'Quality & Operational Excellence', 'ink', 'audit'],
  ['Quality Management and Continuous Improvement', 'Quality & Operational Excellence', 'ink', 'quality'],
  ['Workplace Health and Safety Fundamentals', 'Occupational Health & Safety', 'brick', 'safety'],
  ['Workplace Incident Reporting and Investigation', 'Occupational Health & Safety', 'brick', 'incident'],
]

test('each of the 14 AQS courses gets its category colour and its own subject mark', () => {
  for (const [title, category, theme, glyph] of COURSES) {
    assert.deepEqual(courseCover({ title, summary: summaryFor(category) }), { theme, glyph, category }, title)
  }
})

test('the 14 courses use 14 different marks, and every mark is used', () => {
  const glyphs = COURSES.map(([, , , glyph]) => glyph)
  assert.equal(new Set(glyphs).size, 14)
  assert.deepEqual([...glyphs].sort(), [...COURSE_GLYPHS].sort())
  assert.equal(Object.keys(COURSE_TITLE_GLYPHS).length, 14)
})

test('courses in the same category always share a colour (no title hashing)', () => {
  for (const [category, style] of Object.entries(CATEGORY_STYLES)) {
    for (const title of ['A new course', 'Another title', 'ZZ Test Course 7']) {
      const cover = courseCover({ title, summary: summaryFor(category) })
      assert.equal(cover.theme, style.theme)
      assert.equal(cover.glyph, style.glyph, 'other courses use the category default mark')
    }
  }
})

test('a course without a known category gets the ink cover with no mark', () => {
  assert.deepEqual(courseCover({ title: 'ZZ Test Course', summary: 'No labels here.' }), { theme: 'ink', glyph: null, category: null })
  assert.deepEqual(courseCover({ title: 'ZZ Test Course', summary: null }), { theme: 'ink', glyph: null, category: null })
  assert.equal(courseCover({ title: 'ZZ', summary: summaryFor('ZZ Unknown Category') }).theme, 'ink')
})

test('every mark has a small SVG file that follows the cover colour', () => {
  for (const glyph of COURSE_GLYPHS) {
    const path = new URL(`../../public${glyphUrl(glyph)}`, import.meta.url)
    assert.ok(existsSync(path), glyph)
    const svg = readFileSync(path, 'utf8')
    assert.match(svg, /viewBox="0 0 64 64"/)
    assert.ok(svg.length < 2048, `${glyph} is small`)
    assert.doesNotMatch(svg, /<image|<script|xlink:href|href="http/i)
  }
})

test('long category labels break after the "&" so they stay clear of the mark', async () => {
  const { labelLines } = await import('../../src/live/components/CourseArtwork/course-cover.ts')
  for (const category of Object.keys(CATEGORY_STYLES)) {
    const lines = labelLines(category)
    assert.ok(lines.length <= 2, category)
    for (const line of lines) assert.ok(line.length <= 24, `${category}: ${line}`)
    assert.equal(lines.join(' '), category.toUpperCase())
  }
})
