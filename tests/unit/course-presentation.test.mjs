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
  // What authors type: "- " lists and numbered steps. The first line of a list is never a heading.
  assert.deepEqual(splitBlock('- One\n- Two'), [{ kind: 'list', items: ['One', 'Two'] }])
  assert.deepEqual(splitBlock('What to do\n1. Stop\n2. Call\n3. Report'), [{ kind: 'heading', text: 'What to do' }, { kind: 'steps', start: 1, items: ['Stop', 'Call', 'Report'] }])
  assert.deepEqual(splitBlock('4. Wait\n5. Return'), [{ kind: 'steps', start: 4, items: ['Wait', 'Return'] }])
  assert.deepEqual(splitBlock('1. Stop\nThen think.'), [{ kind: 'text', text: '1. Stop\nThen think.' }])
  assert.deepEqual(splitBlock('-5 degrees\n*note'), [{ kind: 'heading', text: '-5 degrees' }, { kind: 'text', text: '*note' }])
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

test('course facts come from the course fields; the typed labels are only for a course without them', async () => {
  const { courseFacts, durationLabel, readingMinutes } = await import('../../src/live/course-presentation.ts')
  const summary = 'Category: Typed · Level: Beginner · About 4 hours 45 minutes. The text.'
  assert.deepEqual(courseFacts({ summary, category: 'Safety', level: 'Advanced', durationMinutes: 15 }), { category: 'Safety', level: 'Advanced', duration: 'About 15 minutes', about: 'The text.' })
  // A cleared field stays cleared: the typed label must not come back.
  assert.equal(courseFacts({ summary, category: 'Safety', level: null, durationMinutes: null }).duration, null)
  assert.equal(courseFacts({ summary }).category, 'Typed')
  assert.deepEqual([285, 60, 61, 1, 120, 0, null].map(durationLabel), ['About 4 hours 45 minutes', 'About 1 hour', 'About 1 hour 1 minute', 'About 1 minute', 'About 2 hours', null, null])
  assert.deepEqual([0, 20, 238, 2186].map(readingMinutes), [0, 1, 1, 9])
})

test('a knowledge check is read only when every question has its answer; nothing is reworded', async () => {
  const { selfCheckFrom } = await import('../../src/live/components/self-check-model.ts')
  const body = 'Check your understanding. Compare with the suggested answers at the end of this page.\n\n1. ZZ first:\n\n2. ZZ second?\n   A. Yes\n   B. No\n\nSuggested answers\n1. One. Because.\n2. B. No.'
  assert.deepEqual(selfCheckFrom(body), { intro: '', questions: [{ question: 'ZZ first:', answer: 'One. Because.' }, { question: 'ZZ second?\n   A. Yes\n   B. No', answer: 'B. No.' }] })
  assert.equal(selfCheckFrom('Think first.\n1. Q?\nSuggested answers\n1. A.').intro, 'Think first.')
  for (const other of ['Plain text.', '1. Step\n2. Step', '1. Q?\n2. Q?\nSuggested answers\n1. Only one', '1. Q?\nSuggested answers\nSee your manual.\n1. A', '1. Q?\nSuggested answers\n1. '])
    assert.equal(selfCheckFrom(other), null, other)
})
