#!/usr/bin/env node
// Builds the final, corrected course packages from the approved review package. Writes nothing to any database.
//
//   node scripts/course-import/finalise.mjs <review-package-dir> <out-dir> <corrections.json>
//
// What it does (owner brief "Complete the 14-Course Replacement", 15 December 2026, section 1):
//   1. Copies every course folder unchanged to <out-dir>.
//   2. Replaces the final-assessment question stems listed in corrections.json. Each entry names the old stem,
//      and the script stops if the package text is not exactly that stem, so it can never change the wrong question.
//      Options and correct answers are not touched.
//   3. Rebuilds Course 1 (WHS-001) course.json from its full course.md in the same shape as courses 2-14: full lesson
//      text, activities, learner resources, the practice scenario and the written final questions. Knowledge checks and
//      final multiple-choice questions keep their approved JSON wording. The correct options of final questions 1-12
//      are moved to balanced positions (corrections.json); no option wording changes.
//   4. Writes CHANGELOG.md listing every change.
// The corrections file holds course content, so it is kept with the private packages, not in this public repository.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function mdToPlain(md) {
  const out = []
  const lines = md.replace(/\r/g, '').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\s*\|/.test(line)) {
      const rows = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++])
      i--
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()))
      const [head, , ...body] = rows
      const h = cells(head)
      for (const r of body) {
        const c = cells(r)
        if (c.slice(1).every((x) => !x)) out.push(`${c[0]}: ____________`)
        else out.push(`• ${c[0]} — ${c.slice(1).map((x, k) => `${h[k + 1]}: ${x}`).filter((x) => !/: $/.test(x)).join('; ')}`)
      }
      continue
    }
    if (/^---+\s*$/.test(line)) continue
    const heading = line.match(/^#{1,6}\s+(.*)$/)
    if (heading) {
      if (out.length && out[out.length - 1] !== '') out.push('')
      out.push(inline(heading[1]))
      continue
    }
    out.push(
      inline(line)
        .replace(/^(\s*)- \[ \] /, '$1☐ ')
        .replace(/^(\s*)- /, '$1• ')
        .replace(/^\s+/, (s) => (s.length >= 3 ? '   ' : ''))
        .replace(/\s+$/, ''),
    )
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

function inline(s) {
  return s
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
}

/** Splits course.md into { level, title, lines } sections by heading. */
function sections(md) {
  const out = []
  let cur = { level: 0, title: '', lines: [] }
  for (const line of md.replace(/\r/g, '').split('\n')) {
    const h = line.match(/^(#{1,3})\s+(.*)$/)
    if (h) {
      out.push(cur)
      cur = { level: h[1].length, title: h[2].trim(), lines: [] }
    } else cur.lines.push(line)
  }
  out.push(cur)
  return out
}

const between = (secs, startPred, endPred) => {
  const i = secs.findIndex(startPred)
  if (i < 0) throw new Error('course.md section not found')
  const j = secs.findIndex((s, k) => k > i && endPred(s))
  return secs.slice(i, j < 0 ? undefined : j)
}
const body = (secs) => secs.map((s, k) => (k === 0 ? s.lines.join('\n') : `${'#'.repeat(s.level)} ${s.title}\n${s.lines.join('\n')}`)).join('\n')

/** Course 1: rebuild course.json from course.md in the courses 2-14 shape. */
export function convertWhs(json, md, targets) {
  const secs = sections(md)
  const changes = []
  const modules = json.modules.map((m, mi) => {
    const n = mi + 1
    const mod = between(secs, (s) => s.level === 1 && s.title.startsWith(`Module ${n} `), (s) => s.level === 1)
    const lessonHeads = mod.filter((s) => s.level === 2 && /^Lesson \d+\.\d+/.test(s.title))
    if (lessonHeads.length !== m.lessons.length) throw new Error(`WHS module ${n}: ${lessonHeads.length} lessons in course.md, ${m.lessons.length} in course.json`)
    const lessons = m.lessons.map((l, li) => {
      const start = mod.indexOf(lessonHeads[li])
      const end = mod.findIndex((s, k) => k > start && s.level <= 2)
      let part = mod.slice(start, end < 0 ? undefined : end)
      // The module knowledge check comes from course.json (structured), so its course.md copy is left out here.
      const kc = part.findIndex((s) => /knowledge check$/i.test(s.title))
      if (kc >= 0) part = part.slice(0, kc)
      const title = lessonHeads[li].title.replace(/^Lesson \d+\.\d+\s+—\s+/, '')
      return { id: l.id, title, objectives: l.objectives, content: mdToPlain(body(part)) }
    })
    const quiz = m.quiz.map((q) => (q.type === 'multiple_choice'
      ? { question: q.question, options: q.options, correct_index: q.correct_index, answer: q.options[q.correct_index], explanation: q.explanation ?? '' }
      : { question: q.question, answer: q.answer, explanation: q.explanation ?? '' }))
    return { lessonsOut: { id: m.id, title: m.title, lessons }, quiz: { module_id: m.id, questions: quiz } }
  })
  changes.push('Lesson text rebuilt from the full course.md (19 lessons, activities and practical exercises included). Lesson titles now use the full course.md wording.')

  const integrated = between(secs, (s) => s.level === 1 && s.title.startsWith('Integrated workplace practice'), (s) => s.level === 1)
  const scen = integrated.find((s) => s.level === 2 && s.title.startsWith('Scenario:'))
  const assign = integrated.find((s) => /Learner assignment/.test(s.title))
  const model = integrated.find((s) => /Facilitator model response/.test(s.title))
  const scenarios = [{
    title: scen.title.replace(/^Scenario:\s*/, ''),
    context: mdToPlain(scen.lines.join('\n')),
    task: mdToPlain(assign.lines.join('\n')),
    answer_guide: mdToPlain(model.lines.join('\n')),
  }]
  changes.push('Added the integrated practice scenario from course.md. Its facilitator model response is kept as an assessor-only answer guide.')

  const resSecs = between(secs, (s) => s.level === 1 && s.title === 'Learner resources', (s) => s.level === 1)
  const resources = resSecs.filter((s) => s.level === 2).map((s) => ({ title: s.title, content: mdToPlain(s.lines.join('\n')) }))
  if (resources.length !== json.learner_resources.length) throw new Error('WHS learner resource count changed')
  changes.push(`Learner resources now hold their full text from course.md (${resources.length} resources).`)

  const qs = json.final_assessment.questions
  const mcq = qs.filter((q) => q.type === 'multiple_choice')
  if (mcq.length !== targets.length) throw new Error('WHS answer-position targets do not match the question count')
  const moved = []
  const multiple_choice = mcq.map((q, i) => {
    const opts = [...q.options]
    const t = targets[i]
    if (t !== q.correct_index) {
      ;[opts[t], opts[q.correct_index]] = [opts[q.correct_index], opts[t]]
      moved.push(`Q${i + 1} ${'ABCD'[q.correct_index]}→${'ABCD'[t]}`)
    }
    return { id: q.id, question: q.prompt, options: opts.map((text, k) => ({ label: 'ABCD'[k], text })), correct_option: 'ABCD'[t], explanation: q.explanation ?? '' }
  })
  changes.push(`Final questions 1-12: correct options moved to balanced positions (${moved.join(', ')}). Option wording unchanged.`)
  const guide = (q) => [...(q.marking?.criteria ?? []), q.model_answer ? `Model answer: ${q.model_answer}` : '', q.marking?.model_answer ? `Model answer: ${q.marking.model_answer}` : ''].filter(Boolean).join(' ')
  const short_answers = qs.filter((q) => q.type === 'short_answer').map((q) => ({ question: q.prompt, marking_guide: `${q.marking?.marks ?? ''} mark(s): ${guide(q)}`.trim() }))
  const applied_cases = qs.filter((q) => q.type === 'scenario').map((q) => ({ title: 'Applied scenario', prompt: q.prompt, marking_guide: `${q.marking?.marks ?? ''} mark(s): ${guide(q)}`.trim() }))
  changes.push('Final assessment total marks recorded as 20 (12 multiple choice, 4 short response, 4 applied scenario), as stated in course.md.')

  const out = {
    course_id: json.course_id,
    title: json.title,
    category: json.category,
    version: '1.2',
    level: json.level,
    estimated_minutes: json.estimated_minutes,
    audience: json.audience,
    description: json.description,
    learning_outcomes: json.learning_outcomes,
    modules: modules.map((m) => m.lessonsOut),
    module_quizzes: modules.map((m) => m.quiz),
    scenarios,
    final_assessment: { multiple_choice, short_answers, applied_cases, total_marks: 20, pass_mark_percent: json.final_assessment.pass_mark_percent },
    resources,
    references: json.references.map((r) => ({ title: r.title, url: r.url, note: r.scope })),
    video_scripts: json.video_scripts,
    localisation_notes: json.localisation_notes,
    editorial_review_note: json.editorial_review_note,
  }
  return { json: out, changes }
}

export function applyStems(json, stems) {
  const changes = []
  for (const s of stems.filter((x) => x.course === json.course_id)) {
    const q = json.final_assessment.multiple_choice[s.question - 1]
    if (!q || q.question.trim() !== s.old) throw new Error(`${s.course} final question ${s.question}: expected "${s.old}", found "${q?.question}"`)
    q.question = s.new
    changes.push(`Final question ${s.question}: stem "${s.old}" repeated a knowledge check word for word; now "${s.new}". Options and answer unchanged.`)
  }
  return changes
}

function main([src, out, corrFile]) {
  if (!src || !out || !corrFile) {
    console.error('usage: node scripts/course-import/finalise.mjs <review-package-dir> <out-dir> <corrections.json>')
    process.exit(2)
  }
  const corr = JSON.parse(readFileSync(corrFile, 'utf8'))
  mkdirSync(out, { recursive: true })
  const log = ['# Final course package — change log', '', 'Generated by scripts/course-import/finalise.mjs. Course text not listed here is unchanged from the approved review package.', '']
  let applied = 0
  for (const dir of readdirSync(src, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    cpSync(join(src, dir), join(out, dir), { recursive: true })
    const file = join(out, dir, 'course.json')
    if (!existsSync(file)) continue
    let json = JSON.parse(readFileSync(file, 'utf8'))
    let changes = []
    if (json.course_id === 'WHS-001') {
      const r = convertWhs(json, readFileSync(join(out, dir, 'course.md'), 'utf8'), corr.whsAnswerPositions.targets)
      json = r.json
      changes = r.changes
    }
    const stemChanges = applyStems(json, corr.stems)
    applied += stemChanges.length
    changes.push(...stemChanges)
    if (changes.length) {
      if (json.course_id !== 'WHS-001') json.version = bump(json.version)
      json.editorial_changes = [...(json.editorial_changes ?? []), { date: '2026-12-15', changes }]
      writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`)
      log.push(`## ${json.course_id} — ${json.title} (now version ${json.version})`, '', ...changes.map((c) => `- ${c}`), '')
    }
  }
  if (applied !== corr.stems.length) throw new Error(`applied ${applied} of ${corr.stems.length} stem corrections`)
  for (const f of ['README.md', 'CONSOLIDATED_PRODUCTION_REPORT.md']) if (existsSync(join(src, f))) cpSync(join(src, f), join(out, f))
  log.push('## Not changed, with reasons', '',
    '- Course 1 knowledge checks with two options (Yes/No and similar) are kept: knowledge checks are self-check learning activities, not marked, and the questions are genuinely two-way.',
    '- Final questions that test the same fact as a knowledge check in different words are kept: that is normal practice. Only word-for-word repeats were changed.',
    '- Video scripts are kept in the packages and are not imported.', '')
  writeFileSync(join(out, 'CHANGELOG.md'), log.join('\n'))
  console.log(`finalised packages in ${out}: ${applied} stem corrections, Course 1 rebuilt`)
}

function bump(v) {
  const m = String(v ?? '1.0').match(/^(\d+)\.(\d+)$/)
  return m ? `${m[1]}.${Number(m[2]) + 1}` : `${v}+1`
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2))
