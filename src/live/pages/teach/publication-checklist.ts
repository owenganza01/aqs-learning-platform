/*
 * "Ready to publish" (WP-4): what a draft still needs. The rules live in the database only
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
  | { to: 'lesson'; lessonId: string; part: 'body' | 'video' | 'materials' }
  | { to: 'quiz'; lessonId: string }
  | { to: 'details'; field: 'cover' | 'visibility' | 'documents' | 'summary' }

export interface DescribedItem {
  text: string
  /** The button's words, and what a screen reader adds to them. */
  action: string
  about: string
  target: FixTarget | null
}

export function describeItem(item: ChecklistItem, isPublic: boolean): DescribedItem {
  const title = item.lessonTitle ?? ''
  const lesson = (text: string, part: 'body' | 'video' | 'materials'): DescribedItem =>
    item.lessonId ? { text, action: 'Go to lesson', about: title, target: { to: 'lesson', lessonId: item.lessonId, part } } : { text, action: '', about: '', target: null }
  const quiz = (text: string): DescribedItem =>
    item.lessonId ? { text, action: 'Open quiz builder', about: `for ${title}`, target: { to: 'quiz', lessonId: item.lessonId } } : { text, action: '', about: '', target: null }
  const details = (text: string, field: 'cover' | 'visibility' | 'documents', about: string): DescribedItem => ({ text, action: 'Go to details', about, target: { to: 'details', field } })

  switch (item.code) {
    case 'no_lessons':
      return { text: 'The course has no lessons yet.', action: 'Add a lesson', about: '', target: { to: 'first-lesson' } }
    case 'module_empty':
      return {
        text: `The module “${item.detail}” has no lessons. Add one, or delete the module.`,
        action: 'Go to module',
        about: item.detail ?? '',
        target: item.moduleId ? { to: 'module', moduleId: item.moduleId } : null,
      }
    case 'reading_empty':
      return lesson(`The reading lesson “${title}” has no content. Add text, or a file that learners can download.`, 'body')
    case 'quiz_empty':
      return quiz(`The quiz “${title}” has no questions.`)
    case 'question_options':
      return quiz(`In “${title}”, the question “${item.detail}” needs at least two answers.`)
    case 'question_correct':
      return quiz(`In “${title}”, check the correct answers of “${item.detail}”: exactly one for a single-choice question, at least one for multiple choice.`)
    case 'video_missing':
      return lesson(
        isPublic
          ? `The video of “${title}” isn’t ready. Submit it for AQS review, or wait for the review to finish.`
          : `The video lesson “${title}” has no video.`,
        'video',
      )
    case 'video_needs_review':
      return lesson(`The video of “${title}” must go through AQS review, because the course is public. Submit it there.`, 'video')
    case 'video_not_approved':
      return lesson(`The video of “${title}” hasn’t passed AQS review and publication yet.`, 'video')
    case 'youtube_not_public':
      return lesson(`“${title}” shows a YouTube video, which only public courses can do.`, 'video')
    case 'video_file_missing':
      return lesson(`The video file of “${title}” is missing. Upload it again.`, 'video')
    case 'captions_missing':
      return lesson(`The video of “${title}” needs a caption file.`, 'video')
    case 'captions_unconfirmed':
      return lesson(`An Organization Admin must confirm the captions of “${title}”.`, 'video')
    case 'captions_self':
      return lesson(`You confirmed the captions of “${title}”, so another Organization Admin must confirm them before you propose the course.`, 'video')
    case 'file_missing':
      return item.lessonId
        ? lesson(`The file “${item.detail}” in “${title}” is missing. Remove it, or upload it again.`, 'materials')
        : details(`The course document “${item.detail}” is missing. Remove it, or upload it again.`, 'documents', 'for the course documents')
    case 'preview_not_public':
      return details(`“${title}” has a public preview, but the course isn’t public.`, 'visibility', 'to change who can find the course')
    case 'cover_visibility':
      return details('“Who can find it” changed after the cover image was added. Add the image again, or remove it.', 'cover', 'for the cover image')
    case 'cover_file_missing':
      return details('The cover image file is missing. Add the image again, or remove it.', 'cover', 'for the cover image')
    default:
      // A rule added to the database before this page knows it: its own words, never silence.
      return { text: `${refusalText(item.message)}.`, action: '', about: '', target: null }
  }
}

const VIDEO_WAITING = new Set(['video_needs_review', 'video_not_approved'])
const CAPTIONS_WAITING = new Set(['captions_unconfirmed', 'captions_self'])
/** Settled in Course details, so the lesson itself needs nothing. */
const NOT_THE_LESSON = new Set(['preview_not_public'])

/** The outline's words for a lesson with unmet items, or null when it has none. */
export function lessonStatus(items: ChecklistItem[], lessonId: string, isPublic: boolean): string | null {
  const codes = items.filter((i) => i.lessonId === lessonId && !NOT_THE_LESSON.has(i.code)).map((i) => i.code)
  if (codes.length === 0) return null
  if (codes.every((c) => VIDEO_WAITING.has(c) || (isPublic && c === 'video_missing'))) return 'Video not ready'
  // You confirmed them, but the person who proposes the course can't be the one who did (D39).
  if (codes.every((c) => c === 'captions_self')) return 'Captions need another admin'
  if (codes.every((c) => CAPTIONS_WAITING.has(c))) return 'Captions not confirmed'
  return 'Needs content'
}
