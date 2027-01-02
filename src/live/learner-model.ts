import type { OutlineLesson, OutlineModule } from './data/learning'

/** Every lesson in course order (all lessons are required, L6). */
export function orderedLessons(outline: OutlineModule[]): OutlineLesson[] {
  return outline.flatMap((module) => module.lessons)
}

export function lessonHref(courseId: string, lesson: Pick<OutlineLesson, 'id' | 'type'>): string {
  return lesson.type === 'quiz'
    ? `/learn/courses/${courseId}/quizzes/${lesson.id}`
    : `/learn/courses/${courseId}/lessons/${lesson.id}`
}

export interface Progress {
  done: number
  total: number
  /** Whole percent, rounded down. */
  percent: number
  next: { lesson: OutlineLesson; position: number } | null
  /** Issue 68: nothing else can be done, and this quiz has no attempts left. */
  blocked: OutlineLesson | null
}

/** `usedUp`: the quizzes with no attempts left. They are never next, and only `done` says what is finished. */
export function progressOf(outline: OutlineModule[], done: ReadonlySet<string>, usedUp: ReadonlySet<string> = new Set()): Progress {
  const lessons = orderedLessons(outline)
  const completed = lessons.filter((lesson) => done.has(lesson.id)).length
  const index = lessons.findIndex((lesson) => !done.has(lesson.id) && !usedUp.has(lesson.id))
  return {
    done: completed,
    total: lessons.length,
    percent: lessons.length === 0 ? 0 : Math.floor((completed / lessons.length) * 100),
    next: index === -1 ? null : { lesson: lessons[index], position: index + 1 },
    blocked: index === -1 ? (lessons.find((lesson) => !done.has(lesson.id)) ?? null) : null,
  }
}

/** The first lesson still to finish other than this one (WP-5): where to go when the last lesson is done first. Used-up quizzes are passed over. */
export function unfinishedElsewhere(outline: OutlineModule[], done: ReadonlySet<string>, lessonId: string, usedUp: ReadonlySet<string> = new Set()): OutlineLesson | null {
  return orderedLessons(outline).find((lesson) => lesson.id !== lessonId && !done.has(lesson.id) && !usedUp.has(lesson.id)) ?? null
}

/** Why an own course can't be opened: true for a suspended organization, and for a suspended or a removed member (D51). */
export const WHY_NOT_AVAILABLE = 'The organization is closed for the moment, or your access to it is paused or has ended. Your records are kept.'

export const LESSON_TYPE_LABEL: Record<OutlineLesson['type'], string> = {
  reading: 'Reading',
  video: 'Video',
  quiz: 'Quiz',
}

/**
 * What learners call a lesson. A knowledge check is stored as a reading (self-check-model.ts), and lists of lessons
 * hold only titles, so its title tells: every one is called "... knowledge check".
 */
export const lessonKind = ({ type, title }: Pick<OutlineLesson, 'type' | 'title'>) => (type === 'reading' && /\bknowledge check\b/i.test(title) ? 'Knowledge check' : LESSON_TYPE_LABEL[type])

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// One date format everywhere (WP1 task 1-5): see src/lib/format-date.ts.
export { formatCompletionDate, formatDate, formatDueDate, formatEnrollmentDate } from '../lib/format-date.ts'
