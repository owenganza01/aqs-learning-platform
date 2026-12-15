#!/usr/bin/env node
// Validate the AQS course packages and print what the import would write (no database access).
// Usage: node scripts/course-import/validate.mjs <package-folder> [--json out.json]
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { normalize, validate, totals } from './normalize.mjs'

const root = process.argv[2]
if (!root) {
  console.error('usage: validate.mjs <package-folder> [--json out.json]')
  process.exit(2)
}
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null
const EXPECTED_FILES = ['README.md', 'course.json', 'course.md', 'review_summary.md']

const order = (f) => Number(f.split('_')[0].split('-')[1])
const folders = readdirSync(root).filter((f) => statSync(join(root, f)).isDirectory()).sort((a, b) => order(a) - order(b))
const results = []
let failed = 0
for (const folder of folders) {
  const dir = join(root, folder)
  const missingFiles = EXPECTED_FILES.filter((f) => !existsSync(join(dir, f)))
  let raw
  try {
    raw = JSON.parse(readFileSync(join(dir, 'course.json'), 'utf8'))
  } catch (e) {
    results.push({ folder, errors: [`course.json is not valid JSON: ${e.message}`] })
    failed++
    continue
  }
  const plan = normalize(raw)
  const { errors, warnings } = validate(plan)
  if (!folder.startsWith(plan.id + '_')) errors.push(`folder name does not start with course_id ${plan.id}`)
  const checks = [...plan.checks.values()].flat()
  const held = plan.held.reduce((a, h) => ((a[h.kind] = (a[h.kind] ?? 0) + 1), a), {})
  const t = totals(plan)
  const sourceLessons = (raw.modules ?? []).reduce((n, m) => n + (m.lessons ?? []).length, 0)
  results.push({
    folder, id: plan.id, shape: plan.shape, version: plan.meta.version, category: plan.meta.category, slug: plan.course.slug,
    ...t, sourceLessons,
    lessonChars: plan.course.modules.flatMap((m) => m.lessons).filter((l) => l.type === 'reading').reduce((n, l) => n + l.body.length, 0),
    checkChoice: checks.filter((c) => c.kind === 'choice').length,
    checkFreeText: checks.filter((c) => c.kind === 'free_text').length,
    held, missingFiles, errors, warnings,
  })
  if (errors.length) failed++
}

console.log('course   ver  modules lessons(source+added) chars  checks(choice/free) finalMCQ category')
for (const r of results) {
  if (!r.id) {
    console.log(`${r.folder}: ${r.errors.join('; ')}`)
    continue
  }
  console.log(`${r.id.padEnd(8)} ${String(r.version).padEnd(4)} ${String(r.modules).padStart(5)} ${String(r.lessons).padStart(6)} (${r.sourceLessons}+${r.lessons - r.sourceLessons})      ${String(r.lessonChars).padStart(6)}  ${String(r.checkChoice).padStart(4)}/${String(r.checkFreeText).padEnd(12)} ${String(r.questions).padStart(5)}    ${r.category}`)
}
const sum = (k) => results.reduce((n, r) => n + (r[k] ?? 0), 0)
console.log(`TOTAL    ${results.length} courses, ${sum('modules')} modules, ${sum('lessons')} lessons (${sum('sourceLessons')} course lessons + ${sum('lessons') - sum('sourceLessons')} added), ${sum('reading')} reading, ${sum('quizzes')} quizzes, ${sum('questions')} questions, ${sum('options')} options, ${sum('explained')} explanations`)
console.log('')
for (const r of results) for (const e of r.errors ?? []) console.log(`ERROR   ${r.id ?? r.folder}: ${e}`)
const warnCounts = {}
for (const r of results) for (const w of r.warnings ?? []) {
  const key = w.replace(/"[^"]*"/g, '"…"').replace(/[A-Z]+-?\d+(\.\d+)?|\d+/g, '#')
  ;(warnCounts[key] ??= []).push(r.id)
}
for (const [w, ids] of Object.entries(warnCounts)) console.log(`WARNING ${w}  [${[...new Set(ids)].join(', ')}] x${ids.length}`)
console.log(`\n${results.length} packages, ${failed} with errors`)
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(results, null, 2))
process.exit(failed ? 1 : 0)
