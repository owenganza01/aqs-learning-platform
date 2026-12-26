import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { describeItem, lessonStatus } from '../../src/live/pages/teach/publication-checklist.ts'

/* WP-4: every rule the database can report has plain words and a place to fix it. */

// 0043 replaced the rule list of 0042.
const sql = readFileSync('supabase/migrations/20261224230000_0043_reading_content.sql', 'utf8')
const pgtap = readFileSync('supabase/tests/database/360_publication_checklist.test.sql', 'utf8')
const CODES = [
  'no_lessons', 'module_empty', 'quiz_empty', 'question_options', 'question_correct', 'video_missing', 'youtube_not_public',
  'cover_visibility', 'preview_not_public', 'video_file_missing', 'file_missing', 'cover_file_missing', 'video_needs_review',
  'video_not_approved', 'captions_missing', 'captions_unconfirmed', 'captions_self', 'reading_empty',
]
const item = (code, extra = {}) => ({ code, moduleId: 'm1', lessonId: 'l1', lessonTitle: 'Fire exits', detail: 'Which exit?', message: 'database words', ...extra })

test('the page knows every rule of the migration, and the database tests cover each', () => {
  for (const code of CODES) {
    assert.ok(sql.includes(`'${code}'`), `${code} is not in the migration`)
    assert.ok(pgtap.includes(code), `${code} has no database test`)
    const described = describeItem(item(code), false)
    assert.ok(described.target && described.action, `${code} has nowhere to go`)
    assert.ok(!described.text.includes('atabase words'), `${code} has no words of its own`)
  }
  // Every code-shaped literal in the rule list is one the page knows.
  const body = sql.slice(sql.indexOf('function private.course_publication_problems'), sql.indexOf('comment on function'))
  const known = new Set(CODES)
  const literals = [...body.matchAll(/'((?:no|module|reading|quiz|question|video|youtube|cover|preview|file|captions)_[a-z_]+)'/g)].map((m) => m[1])
  assert.deepEqual([...new Set(literals)].filter((code) => !known.has(code)), [])
})

test('an unknown rule shows the database words without a decision reference', () => {
  assert.deepEqual(describeItem(item('new_rule', { message: 'every lesson needs a sign (D39)' }), false).text, 'Every lesson needs a sign.')
  assert.equal(describeItem(item('new_rule'), false).target, null)
})

test('a missing file goes to the lesson, or to the course documents when it has no lesson', () => {
  assert.deepEqual(describeItem(item('file_missing'), false).target, { to: 'lesson', lessonId: 'l1', part: 'materials' })
  assert.deepEqual(describeItem(item('file_missing', { lessonId: null }), false).target, { to: 'page', field: 'documents' })
})

test('an empty reading leads to its text', () => {
  const described = describeItem(item('reading_empty'), false)
  assert.equal(described.subject, 'Fire exits')
  assert.equal(described.text, 'This reading has no content. Add text, or a file that learners can download.')
  assert.deepEqual(described.target, { to: 'lesson', lessonId: 'l1', part: 'body' })
})

test('the outline label says what kind of thing is missing', () => {
  const status = (codes, isPublic = false) => lessonStatus(codes.map((c) => item(c)), 'l1', isPublic)
  assert.equal(status([]), null)
  assert.equal(status(['quiz_empty']), 'Needs questions')
  assert.equal(status(['reading_empty']), 'Needs text')
  assert.equal(status(['video_missing']), 'Needs a video')
  assert.equal(status(['video_missing'], true), 'Video not ready')
  assert.equal(status(['question_correct', 'question_options']), 'Needs answers')
  assert.equal(status(['captions_missing']), 'Needs captions')
  assert.equal(status(['captions_self']), 'Captions need another admin')
  assert.equal(status(['captions_unconfirmed', 'file_missing']), 'Needs content')
  assert.equal(status(['preview_not_public']), null)
  assert.equal(lessonStatus([item('quiz_empty')], 'another', false), null)
})
