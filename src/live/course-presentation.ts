/*
 * Phase 3 course presentation (Phase 2 section D, W16, W17). The approved courses start their summary
 * with a line of labels: "Category: X · Level: Y · About N hours M minutes." Cards and course pages
 * show those labels once, as labels, and the summary without them. The course text itself is never
 * changed: this only splits what is stored, and a summary without the prefix is shown as it is.
 *
 * The objectives ("What you will be able to do") are read from the course's own "About this course"
 * lesson, word for word, when the person may read it.
 */
export interface CourseLabels {
  category: string | null
  level: string | null
  /** As stored, e.g. "About 3 hours 45 minutes" (OD-D: durations are kept until the author confirms them). */
  duration: string | null
  /** The summary without the labels prefix. */
  about: string
}

const PREFIX = /^\s*Category:\s*([^·\n]+?)\s*·\s*Level:\s*([^·\n]+?)\s*·\s*(About [^.\n]+?)\.(?:\s+|$)/

export function courseLabels(summary: string | null | undefined): CourseLabels {
  const text = summary ?? ''
  const match = PREFIX.exec(text)
  if (!match) return { category: null, level: null, duration: null, about: text.trim() }
  return {
    category: match[1].trim(),
    level: match[2].trim(),
    duration: match[3].trim(),
    about: text.slice(match[0].length).trim(),
  }
}

/** The labels in display order, skipping any that are missing. */
export function labelList(labels: CourseLabels): string[] {
  return [labels.category, labels.level, labels.duration].filter((value): value is string => Boolean(value))
}

const OBJECTIVES_HEADING = /^\s*What you will be able to do\s*$/i
const BULLET = /^\s*[•▪◦]\s+/

/** The bullet lines under "What you will be able to do" in a lesson body, exactly as written. */
export function objectivesFrom(body: string | null | undefined): string[] {
  if (!body) return []
  const lines = body.split('\n')
  const start = lines.findIndex((line) => OBJECTIVES_HEADING.test(line))
  if (start < 0) return []
  const items: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (BULLET.test(line)) items.push(line.replace(BULLET, '').trim())
    else if (line.trim() === '' && items.length === 0) continue
    else break
  }
  return items
}

/** "4 modules · 24 lessons" */
export function courseStructure(course: { moduleCount: number; lessonCount: number }): string {
  // Same wording as lib/plural countOf (kept import-free so the unit tests can load this file directly).
  const count = (n: number, word: string) => `${n} ${n === 1 ? word : `${word}s`}`
  return `${count(course.moduleCount, 'module')} · ${count(course.lessonCount, 'lesson')}`
}
