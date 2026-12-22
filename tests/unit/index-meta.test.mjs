// Phase 4 staging check (22 Dec 2026): the page metadata. Search results and link previews read the
// description; the share card (Phase 3) reads the og:* tags. Both carry the same approved line.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const meta = (attr, name) => html.match(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`))?.[1]

test('index.html has a page description that matches the share description', () => {
  const description = meta('name', 'description')
  assert.ok(description, 'meta name="description" is missing')
  assert.equal(description, meta('property', 'og:description'))
})

test('index.html keeps the share card tags', () => {
  for (const name of ['og:title', 'og:image', 'og:image:alt']) assert.ok(meta('property', name), `${name} is missing`)
})
