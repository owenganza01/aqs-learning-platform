/*
 * "Left to do" (WP-4): what a draft still needs. The rules live in the database only
 * (0042 and 0043, public.course_publication_checklist); this file turns each unmet one into plain words and
 * says where to fix it. The list advises: proposing is always possible, and the database decides.
 */

import { refusalText } from '../../refusal-text.ts'

export interface ChecklistItem {
  code: string
  moduleId: string | null
  lessonId: string | null
  lessonTitle: string | null
  /** The module, question or file the item is about. */
  detail: string | null
  /** The words the database would refuse the proposal with. */
  message: string
}

/** Where an item is fixed. */
export type FixTarget =
  | { to: 'first-lesson' }
  | { to: 'module'; moduleId: string }
  | { to: 'lesson'; lessonId: string; part: 'body' | 'video' | 'materials' | 'quiz' }
  | { to: 'page'; field: 'cover' | 'documents' | 'summary' }
  | { to: 'access' }

export interface DescribedItem {
  /** The lesson, module or part of the course the item is about. */
  subject: string
  text: string
  /** The button's words, and what a screen reader adds to them. */
  action: string
  about: string
  target: FixTarget | null
}

export function describeItem(item: ChecklistItem, isPublic: boolean): DescribedItem {
  const title = item.lessonTitle ?? ''
  const lesson = (text: string, part: 'body' | 'video' | 'materials' | 'quiz'): DescribedItem =>
    item.lessonId
      ? { subject: title, text, action: part === 'quiz' ? 'Open quiz' : 'Open lesson', about: title, target: { to: 'lesson', lessonId: item.lessonId, part } }
      : { subject: title, text, action: '', about: '', target: null }
  const page = (subject: string, text: string, field: 'cover' | 'documents'): DescribedItem => ({ subject, text, action: 'Open course page', about: `for the ${subject.toLowerCase()}`, target: { to: 'page', field } })

  switch (item.code) {
    case 'no_lessons':
      return { subject: 'Lessons', text: 'The course has no lessons yet.', action: 'Add a lesson', about: '', target: { to: 'first-lesson' } }
    case 'module_empty':
      return {
        subject: item.detail ?? 'Module',
        text: 'This module has no lessons. Add one, or delete the module.',
        action: 'Add a lesson',
        about: `to ${item.detail ?? 'the module'}`,
        target: item.moduleId ? { to: 'module', moduleId: item.moduleId } : null,
      }
    case 'reading_empty':
      return lesson('This reading has no content. Add text, or a file that learners can download.', 'body')
    case 'quiz_empty':
      return lesson('This quiz has no questions.', 'quiz')
    case 'question_options':
      // The database keeps this placeholder until the author writes the question (QuizEditor).
      return lesson(item.detail === 'New question' ? 'A question isn’t written yet.' : `The question “${item.detail}” needs at least two answers.`, 'quiz')
    case 'question_correct':
      return lesson(`Check the correct answers of “${item.detail}”: exactly one for a single-choice question, at least one for multiple choice.`, 'quiz')
    case 'video_missing':
      return lesson(isPublic ? 'The video isn’t ready. Submit it for AQS review, or wait for the review to finish.' : 'This lesson has no video.', 'video')
    case 'video_needs_review':
      return lesson('The video must go through AQS review, because the course is public. Submit it here.', 'video')
    case 'video_not_approved':
      return lesson('The video hasn’t passed AQS review and publication yet.', 'video')
    case 'youtube_not_public':
      return lesson('This lesson shows a YouTube video, which only public courses can do.', 'video')
    case 'video_file_missing':
      return lesson('The video file is missing. Upload it again.', 'video')
    case 'captions_missing':
      return lesson('The video needs a caption file.', 'video')
    case 'captions_unconfirmed':
      return lesson('An Organization Admin must confirm the captions.', 'video')
    case 'captions_self':
      return lesson('You confirmed these captions, so another Organization Admin must confirm them before you propose the course.', 'video')
    case 'file_missing':
      return item.lessonId
        ? lesson(`The file “${item.detail}” is missing. Remove it, or upload it again.`, 'materials')
        : page('Course documents', `The file “${item.detail}” is missing. Remove it, or upload it again.`, 'documents')
    case 'preview_not_public':
      return { subject: title, text: 'This lesson is a free sample, but the course isn’t open to everyone.', action: 'Open access', about: 'to change who can find the course', target: { to: 'access' } }
    case 'cover_visibility':
      return page('Cover image', 'Who can find the course changed after this image was added. Add it again, or remove it.', 'cover')
    case 'cover_file_missing':
      return page('Cover image', 'The image file is missing. Add it again, or remove it.', 'cover')
    default:
      // A rule added to the database before this page knows it: its own words, never silence.
      return { subject: title || 'This course', text: `${refusalText(item.message)}.`, action: '', about: '', target: null }
  }
}

const VIDEO_WAITING = new Set(['video_needs_review', 'video_not_approved'])
const CAPTIONS_WAITING = new Set(['captions_unconfirmed', 'captions_self'])
const VIDEO_ABSENT = new Set(['video_missing', 'video_file_missing'])
const ANSWERS = new Set(['question_options', 'question_correct'])
/** Settled in "Access and people", so the lesson itself needs nothing. */
const NOT_THE_LESSON = new Set(['preview_not_public'])

/** The unmet items that are fixed in this lesson. */
export const lessonItems = (items: ChecklistItem[], lessonId: string) => items.filter((i) => i.lessonId === lessonId && !NOT_THE_LESSON.has(i.code))

/** The outline's words for a lesson with unmet items, or null when it has none. */
export function lessonStatus(items: ChecklistItem[], lessonId: string, isPublic: boolean): string | null {
  const codes = lessonItems(items, lessonId).map((i) => i.code)
  if (codes.length === 0) return null
  if (codes.every((c) => VIDEO_WAITING.has(c) || (isPublic && c === 'video_missing'))) return 'Video not ready'
  // You confirmed them, but the person who proposes the course can't be the one who did (D39).
  if (codes.every((c) => c === 'captions_self')) return 'Captions need another admin'
  if (codes.every((c) => CAPTIONS_WAITING.has(c))) return 'Captions not confirmed'
  if (codes.every((c) => c === 'reading_empty')) return 'Needs text'
  if (codes.every((c) => c === 'quiz_empty')) return 'Needs questions'
  if (codes.every((c) => ANSWERS.has(c))) return 'Needs answers'
  if (codes.every((c) => VIDEO_ABSENT.has(c))) return 'Needs a video'
  if (codes.every((c) => c === 'captions_missing')) return 'Needs captions'
  return 'Needs content'
}
