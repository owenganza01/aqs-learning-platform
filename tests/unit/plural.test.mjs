import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { countOf } from '../../src/lib/plural.ts'

test('countOf uses the singular for exactly one and the plural otherwise', () => {
  assert.equal(countOf(1, 'lesson'), '1 lesson')
  assert.equal(countOf(0, 'lesson'), '0 lessons')
  assert.equal(countOf(2, 'attempt'), '2 attempts')
  assert.equal(countOf(3, 'person', 'people'), '3 people')
})

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.tsx') ? [path] : []
  })
}

test('screens never print a count with a fixed plural or "(s)"', () => {
  // A number followed by a fixed plural noun reads "1 lessons" when the count is one.
  const fixedPlural = /(\$\{[^}]+\}|\{[\w.()]+\}) (lessons|learners|attempts|members|invitations|questions|courses|modules)\b/
  const offenders = []
  for (const path of files('src')) {
    readFileSync(path, 'utf8').split('\n').forEach((line, i) => {
      if (/\battempt\(s\)|\blesson\(s\)|\blearner\(s\)/.test(line) || fixedPlural.test(line)) offenders.push(`${path}:${i + 1}: ${line.trim()}`)
    })
  }
  assert.deepEqual(offenders, [])
})
