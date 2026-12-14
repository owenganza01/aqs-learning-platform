import { test } from 'node:test'
import assert from 'node:assert/strict'
import { coverTheme } from '../../src/live/components/CourseArtwork/cover-theme.ts'

test('a course always gets the same cover theme', () => {
  assert.equal(coverTheme('Introduction to Testing'), coverTheme('Introduction to Testing'))
})

test('cover themes are the four approved Figma variants and all are used', () => {
  const seen = new Set()
  for (let i = 0; i < 200; i += 1) seen.add(coverTheme(`Course ${i}`))
  assert.deepEqual([...seen].sort(), ['amber', 'clay', 'ink', 'sage'])
})

test('an empty title still gets a theme', () => {
  assert.equal(coverTheme(''), 'ink')
})
