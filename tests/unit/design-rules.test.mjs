import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

/*
 * One look on every page: the styles the real app loads take their text sizes from src/styles/tokens.css, and
 * layouts change at one of a few screen widths. The design-preview pages are not part of the app and are left out.
 */
const seen = new Set()
function follow(file) {
  if (seen.has(file)) return
  seen.add(file)
  for (const [, target] of readFileSync(file, 'utf8').matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"](\.[^'"]+)['"]/g)) {
    const base = path.resolve(path.dirname(file), target)
    const found = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((f) => existsSync(f) && statSync(f).isFile())
    if (found) follow(found)
  }
}
follow(path.resolve('src/live/LiveApp.tsx'))
follow(path.resolve('src/styles/global.css'))
const styles = [...seen].filter((f) => f.endsWith('.css') && !f.endsWith('tokens.css')).map((f) => ({ name: path.relative('.', f).replaceAll('\\', '/'), text: readFileSync(f, 'utf8') }))

/** Drawings, not text to read: the logo's second line and the code on a course cover. */
const DRAWN = ['src/components/layout/Wordmark.module.css', 'src/live/components/CourseArtwork/CourseArtwork.module.css']
/** The last width of each size: smallest phone, small phone, large phone, phone, small tablet, tablet, small laptop, laptop. */
const WIDTHS = [339, 479, 599, 767, 899, 1023, 1099, 1199]

test('the search finds the styles of the real app', () => {
  assert.ok(styles.length > 60, `only ${styles.length} style files found`)
})

test('every text size of the real app is a shared one', () => {
  const own = styles.filter((s) => !DRAWN.includes(s.name)).flatMap((s) => [...s.text.matchAll(/font-size:\s*([0-9.]+(?:px|rem|em|pt|vw|%))/g)].map((m) => `${s.name}: ${m[1]}`))
  assert.deepEqual(own, [])
})

test('every layout changes at one of the shared screen widths', () => {
  const own = styles.flatMap((s) =>
    [...s.text.matchAll(/@media[^{]*/g)].flatMap((rule) =>
      [...rule[0].matchAll(/(min|max)-width:\s*([0-9.]+)px/g)].filter(([, side, width]) => !WIDTHS.includes(side === 'min' ? Number(width) - 1 : Number(width))).map(([text]) => `${s.name}: ${text}`),
    ),
  )
  assert.deepEqual(own, [])
})
