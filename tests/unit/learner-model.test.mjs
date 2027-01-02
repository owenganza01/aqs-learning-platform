import assert from 'node:assert/strict'
import { test } from 'node:test'
import { progressOf, unfinishedElsewhere } from '../../src/live/learner-model.ts'

// Issue 68: a quiz with no attempts left is never "next", and never counts as finished.
const lesson = (id, type = 'reading') => ({ id, title: id, type, position: 0, isPreview: false })
const OUTLINE = [
  { id: 'm1', title: 'One', position: 0, lessons: [lesson('read'), lesson('quiz', 'quiz')] },
  { id: 'm2', title: 'Two', position: 1, lessons: [lesson('watch', 'video'), lesson('final', 'quiz')] },
]
const progress = (done, usedUp) => {
  const { next, blocked, ...rest } = progressOf(OUTLINE, new Set(done), usedUp && new Set(usedUp))
  return { ...rest, next: next && [next.lesson.id, next.position], blocked: blocked && blocked.id }
}

test('a used-up quiz is skipped while something else can be done', () => {
  assert.deepEqual(progress(['read'], ['quiz']), { done: 1, total: 4, percent: 25, next: ['watch', 3], blocked: null })
})

test('with only used-up quizzes left, nothing is next and the first of them is named', () => {
  assert.deepEqual(progress(['read', 'watch'], ['quiz', 'final']), { done: 2, total: 4, percent: 50, next: null, blocked: 'quiz' })
})

test('used-up attempts never decide that a lesson or a course is finished', () => {
  const all = ['read', 'quiz', 'watch', 'final']
  assert.deepEqual(progress([], all), { done: 0, total: 4, percent: 0, next: null, blocked: 'read' })
  assert.deepEqual(progress(all, all), { done: 4, total: 4, percent: 100, next: null, blocked: null })
})

test('without knowing the attempts, everything is as before', () => {
  assert.deepEqual(progress(['read']), { done: 1, total: 4, percent: 25, next: ['quiz', 2], blocked: null })
  assert.equal(unfinishedElsewhere(OUTLINE, new Set(['read']), 'watch')?.id, 'quiz')
})

test('the lesson still to finish elsewhere is one that can be finished', () => {
  const elsewhere = (done, at, usedUp) => unfinishedElsewhere(OUTLINE, new Set(done), at, new Set(usedUp))?.id ?? null
  assert.equal(elsewhere(['read'], 'watch', ['quiz']), 'final')
  assert.equal(elsewhere(['read', 'watch'], 'watch', ['quiz', 'final']), null)
})
