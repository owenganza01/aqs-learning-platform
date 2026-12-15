import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalize, validate, leaks, slugFor, finalQuiz, totals } from '../../scripts/course-import/normalize.mjs'
import { mdToPlain, applyStems, convertWhs } from '../../scripts/course-import/finalise.mjs'
import { importBlock, sha256, payload } from '../../scripts/course-import/sql.mjs'

// Synthetic packages only (the real course content stays out of this public repository).
const v10 = {
  course_id: 'ZZZ-099', title: 'ZZ Sample & Course', category: 'ZZ Category', level: 'beginner', estimated_minutes: 95,
  audience: ['all employees'], learning_outcomes: ['Do the thing.'], description: 'A sample.', version: '1.0',
  modules: [
    { id: 'M1', title: 'One', lessons: [{ id: 'L1', title: 'Intro', content: 'Text '.repeat(100), activity: 'Do it.' }] },
    { id: 'M2', title: 'Two', lessons: [{ id: 'L2', title: 'More', content: 'Words '.repeat(100) }] },
  ],
  module_quizzes: [
    { module_id: 'M1', questions: [{ question: 'Why?', answer: 'Because', explanation: 'E' }] },
    { module_id: 'M2', questions: [{ question: 'Which?', options: ['Yes', 'No'], correct_index: 1, explanation: 'No.' }] },
  ],
  final_assessment: {
    multiple_choice: [
      { question: 'Pick one', options: [{ label: 'A', text: 'x' }, { label: 'B', text: 'y' }], correct_option: 'B', explanation: 'y is right' },
    ],
    short_answers: [{ question: 'Explain', marking_guide: 'Award two marks for a clear explanation of the control hierarchy.' }],
    applied_cases: [{ title: 'Case', prompt: 'Handle it', marking_guide: 'Award marks for isolating the area and reporting to the supervisor.' }],
    total_marks: 4, pass_mark_percent: 80,
  },
  scenarios: [{ title: 'S', context: 'C', task: 'T', answer_guide: 'Stop the work, isolate the area and report to the supervisor.' }],
  resources: [{ title: 'R', content: 'checklist' }], video_scripts: [{ title: 'V' }], references: [{ title: 'Ref', url: 'https://example.org', note: '' }],
}

test('a package becomes the approved modules only, with added lessons inside them', () => {
  const p = normalize(v10)
  assert.equal(p.course.modules.length, 2, 'no extra module is added')
  assert.deepEqual(p.course.modules[0].lessons.map((l) => l.title), ['About this course', 'Intro', 'Module 1 knowledge check'])
  assert.deepEqual(p.course.modules[1].lessons.map((l) => l.title), ['More', 'Module 2 knowledge check', 'Practice activities', 'Resources and references', 'Final assessment'])
  assert.deepEqual(totals(p), { courses: 1, modules: 2, lessons: 8, reading: 7, quizzes: 1, questions: 1, options: 2, explained: 1 })
  assert.match(p.course.summary, /^Category: ZZ Category · Level: Beginner · About 1 hour 35 minutes\. A sample\.$/)
  const q = finalQuiz(p)
  assert.equal(q.questions[0].correct, 1)
  assert.equal(q.passMark, 80)
  assert.equal(q.maxAttempts, 3)
  const check = p.course.modules[1].lessons[1].body
  assert.match(check, /Suggested answers\n1\. B\. No\. No\./)
  assert.deepEqual(validate(p).errors, [])
  assert.deepEqual(leaks(p), [])
})

test('practice activities show the written prompts but never a marking guide or answer guide', () => {
  const p = normalize(v10)
  const practice = p.course.modules[1].lessons.find((l) => l.title === 'Practice activities').body
  assert.match(practice, /Handle it/)
  assert.match(practice, /Explain/)
  assert.doesNotMatch(practice, /Award/)
  assert.doesNotMatch(practice, /isolate the area/)
})

test('a marking guide copied into a lesson is an error', () => {
  const bad = structuredClone(v10)
  bad.modules[0].lessons[0].content += ' Award two marks for a clear explanation of the control hierarchy.'
  assert.equal(leaks(normalize(bad)).length, 1)
  assert.ok(validate(normalize(bad)).errors.some((e) => /assessor-only/.test(e)))
})

test('a final question that repeats a knowledge check word for word is an error', () => {
  const bad = structuredClone(v10)
  bad.final_assessment.multiple_choice[0].question = 'Why?'
  assert.ok(validate(normalize(bad)).errors.some((e) => /repeats a knowledge-check question/.test(e)))
})

test('answers in only two positions are an error', () => {
  const bad = structuredClone(v10)
  const q = bad.final_assessment.multiple_choice[0]
  bad.final_assessment.multiple_choice = Array.from({ length: 8 }, (_, i) => ({ ...q, question: `Q${i}`, correct_option: i % 2 ? 'A' : 'B' }))
  assert.ok(validate(normalize(bad)).errors.some((e) => /option positions/.test(e)))
})

test('invalid answer keys and slugs are errors', () => {
  const bad = structuredClone(v10)
  bad.final_assessment.multiple_choice[0].correct_option = 'Z'
  assert.ok(validate(normalize(bad)).errors.some((e) => /correct option/.test(e)))
  assert.match(slugFor('ETH-010', 'Business Ethics, Anti-Bribery and Workplace Compliance'), /^[a-z0-9]+(-[a-z0-9]+)*$/)
})

test('stem corrections only apply when the old text matches exactly', () => {
  const j = structuredClone(v10)
  assert.equal(applyStems(j, [{ course: 'ZZZ-099', question: 1, old: 'Pick one', new: 'Choose the right one' }]).length, 1)
  assert.equal(j.final_assessment.multiple_choice[0].question, 'Choose the right one')
  assert.equal(j.final_assessment.multiple_choice[0].correct_option, 'B', 'the answer is unchanged')
  assert.throws(() => applyStems(j, [{ course: 'ZZZ-099', question: 1, old: 'Pick one', new: 'x' }]), /expected "Pick one"/)
})

test('Markdown becomes plain readable text', () => {
  const md = '**Bold:** text\n\n| Field | Record |\n|---|---|\n| Site | |\n\n| Group | Examples | Harm |\n|---|---|---|\n| Physical | Noise | Hearing loss |\n\n- [ ] Check\n- Item\n### Activity 1\n---\n[ILO](https://ilo.org)'
  assert.equal(mdToPlain(md), 'Bold: text\n\nSite: ____________\n\n• Physical — Examples: Noise; Harm: Hearing loss\n\n☐ Check\n• Item\n\nActivity 1\nILO (https://ilo.org)')
})

test('Course 1 conversion keeps lessons, moves correct options and keeps wording', () => {
  const json = {
    course_id: 'WHS-001', title: 'T', category: 'C', version: '1.1', level: 'beginner', estimated_minutes: 60, audience: [], description: 'D', learning_outcomes: [],
    modules: [{ id: 'M1', title: 'M', lessons: [{ id: 'L1.1', title: 'short', objectives: ['o'], content: 'short' }], quiz: [{ question: 'Q?', type: 'short', answer: 'A', explanation: 'E' }] }],
    final_assessment: { pass_mark_percent: 80, questions: [
      { id: 'Q1', type: 'multiple_choice', prompt: 'P', options: ['a', 'b', 'c', 'd'], correct_index: 1, explanation: 'b' },
      { id: 'Q2', type: 'short_answer', prompt: 'S', marking: { marks: 1, criteria: ['any'] } },
      { id: 'Q3', type: 'scenario', prompt: 'Sc', marking: { marks: 4, criteria: ['c'] } },
    ] },
    learner_resources: ['R'], video_scripts: [], references: [{ title: 'Ref', url: 'u', scope: 's' }],
  }
  const md = '# Module 1 — M\n## Lesson 1.1 — Full title\nFull **text**.\n### Activity 1\nDo.\n### Module 1 knowledge check\n1. Q?\n# Integrated workplace practice\n## Scenario: Shop\nContext.\n### Learner assignment\nTask.\n### Facilitator model response\nGuide.\n# Final assessment\n# Learner resources\n## Resource A — R\n- [ ] x\n'
  const { json: out } = convertWhs(json, md, [3])
  assert.equal(out.modules[0].lessons[0].title, 'Full title')
  assert.equal(out.modules[0].lessons[0].content, 'Full text.\n\nActivity 1\nDo.')
  assert.deepEqual(out.final_assessment.multiple_choice[0].options.map((o) => o.text), ['a', 'd', 'c', 'b'])
  assert.equal(out.final_assessment.multiple_choice[0].correct_option, 'D')
  assert.equal(out.scenarios[0].answer_guide, 'Guide.')
  assert.equal(out.resources[0].content, '☐ x')
  const plan = normalize(out)
  assert.deepEqual(leaks(plan), [])
  assert.ok(!/Guide\./.test(plan.course.modules[0].lessons.map((l) => l.body ?? '').join('\n')))
})

test('the import SQL checks the payload hash and refuses SQL quote tags', () => {
  const p = normalize(v10).course
  const sql = importBlock([p], { expectedSha: sha256(payload([p])) })
  assert.match(sql, new RegExp(sha256(payload([p]))))
  assert.match(sql, /must run as an active Platform Admin \(platform courses\) or an instructor or admin of the owner organisation/)
  const orgSql = importBlock([p], { access: { orgSql: "'{{ORG}}'::uuid", visibility: 'organization', enrollmentPolicy: 'assigned' } })
  assert.match(orgSql, /public.create_course\(v_org,/)
  assert.match(orgSql, /\('organization'\)::public.course_visibility, \('assigned'\)::public.enrollment_policy/)
  assert.match(sql, /already exists; nothing was written/)
  const bad = structuredClone(p)
  bad.summary = 'x $data$ y'
  assert.throws(() => importBlock([bad]), /quote tag/)
})

test('staging runner SQL: backup is locked to the owner, rollback never deletes a course', async () => {
  const { backupSql, rollbackSql, importSql, fetchSql } = await import('../../scripts/course-import/stage-runner.mjs')
  const c = normalize(v10).course
  const backup = backupSql()
  assert.match(backup, /create schema aqs_backup_course_import/)
  assert.match(backup, /revoke all on all tables in schema aqs_backup_course_import from public, anon, authenticated, service_role/)
  assert.match(backup, /create table aqs_backup_course_import\.enrollments as table public\.enrollments/)
  const rb = rollbackSql([c])
  assert.doesNotMatch(rb, /delete from public\.courses/)
  assert.doesNotMatch(rb, /delete from public\.(enrollments|lesson_progress|quiz_attempts|certificates|quiz_attempt_answers)/)
  assert.match(rb, /learner records exist/)
  assert.match(rb, /zz-withdrawn-/)
  const imp = importSql([c], 'abc')
  assert.match(imp, /^-- Course import: one transaction/)
  assert.match(imp, /\{\{KEY\}\}/)
  assert.match(imp, /\{\{ACTOR\}\}/)
  assert.match(imp, /v_org uuid := '\{\{ORG\}\}'::uuid/)
  assert.match(imp, /'organization'/)
  assert.doesNotMatch(imp, /Text Text/, 'course text is never inline in the staging import SQL')
  assert.match(fetchSql(), /raw\.githubusercontent\.com\/owenganza01\/aqs-learning-platform\/\{\{COMMIT\}\}\//)
})
