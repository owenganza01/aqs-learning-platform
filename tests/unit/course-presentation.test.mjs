import { test } from 'node:test'
import assert from 'node:assert/strict'
import { courseLabels, labelList, objectivesFrom } from '../../src/live/course-presentation.ts'
import { isHeadingLine, splitBlock } from '../../src/live/components/lesson-text-model.ts'

test('the labels prefix is split from the summary, which is otherwise unchanged', () => {
  const summary =
    'Category: ZZ Test Category · Level: Intermediate · About 4 hours 45 minutes. ZZ synthetic summary text.'
  const labels = courseLabels(summary)
  assert.equal(labels.category, 'ZZ Test Category')
  assert.equal(labels.level, 'Intermediate')
  assert.equal(labels.duration, 'About 4 hours 45 minutes')
  assert.equal(labels.about, 'ZZ synthetic summary text.')
  assert.deepEqual(labelList(labels), ['ZZ Test Category', 'Intermediate', 'About 4 hours 45 minutes'])
})

test('a summary without the prefix is shown as it is, with no labels', () => {
  const labels = courseLabels('Synthetic M2 test course (public, open enrolment).')
  assert.deepEqual(labelList(labels), [])
  assert.equal(labels.about, 'Synthetic M2 test course (public, open enrolment).')
  assert.equal(courseLabels(null).about, '')
})

test('a summary that is only the prefix leaves an empty about text', () => {
  const labels = courseLabels('Category: Occupational Health & Safety · Level: Beginner · About 4 hours 35 minutes.')
  assert.equal(labels.duration, 'About 4 hours 35 minutes')
  assert.equal(labels.about, '')
})

test('objectives are the bullets under "What you will be able to do", word for word', () => {
  const body = [
    'A course.',
    '',
    'Who this course is for',
    '• ZZ audience',
    '',
    'What you will be able to do',
    '• ZZ first objective.',
    '• ZZ second objective, word for word.',
    '',
    'How this course works',
    'Work through the lessons in order.',
  ].join('\n')
  assert.deepEqual(objectivesFrom(body), ['ZZ first objective.', 'ZZ second objective, word for word.'])
  assert.deepEqual(objectivesFrom('No objectives here.'), [])
  assert.deepEqual(objectivesFrom(null), [])
})

test('lesson text: bullet lines become a list and a short title line a heading; every line is kept', () => {
  const parts = splitBlock('ZZ section title\n• ZZ audience\n• ZZ second item')
  assert.deepEqual(parts, [
    { kind: 'heading', text: 'ZZ section title' },
    { kind: 'list', items: ['ZZ audience', 'ZZ second item'] },
  ])
  // Label lines ("Category: …") and sentences are not headings.
  assert.equal(isHeadingLine('Category: ZZ Test Category', true), false)
  assert.equal(isHeadingLine('ZZ a full sentence ends here.', true), false)
  assert.equal(isHeadingLine('Apply it', false), false)
  assert.deepEqual(splitBlock('Category: X\nLevel: Beginner'), [{ kind: 'text', text: 'Category: X\nLevel: Beginner' }])
})

test('course structure reads "4 modules · 24 lessons"', async () => {
  const { courseStructure } = await import('../../src/live/course-presentation.ts')
  assert.equal(courseStructure({ moduleCount: 4, lessonCount: 24 }), '4 modules · 24 lessons')
  assert.equal(courseStructure({ moduleCount: 1, lessonCount: 1 }), '1 module · 1 lesson')
})

test('browser-tab titles follow the page heading', async () => {
  const { titleFromHeading } = await import('../../src/live/document-title.ts')
  assert.equal(titleFromHeading('My courses'), 'My courses · AQS E-Learning')
  assert.equal(titleFromHeading('ZZ Data Basics\nPublished'), 'ZZ Data Basics · AQS E-Learning')
  assert.equal(titleFromHeading(''), 'AQS E-Learning')
  assert.equal(titleFromHeading(null), 'AQS E-Learning')
})
