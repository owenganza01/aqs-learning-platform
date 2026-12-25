/*
 * Visual Excellence Direction A ("Subject marks", approved 24 December 2026).
 *
 * The cover colour comes from the course's category (0046), or, for a course without one, the label at
 * the start of its summary (course-presentation.ts). The cover glyph is the approved mark for one of the 14 AQS
 * courses, matched by its exact title, or the default mark for the course's category. Nothing here is
 * chosen by hashing the title: two courses in the same category always share a colour.
 *
 * Kept import-free (apart from the labels parser) so the unit tests can load it directly.
 */
import { courseLabels } from '../../course-presentation.ts'

export type CoverTheme = 'sage' | 'blue' | 'amber' | 'clay' | 'ink' | 'brick'

export type CourseGlyph =
  | 'continuity'
  | 'ethics'
  | 'service'
  | 'cybersecurity'
  | 'data-protection'
  | 'leadership'
  | 'risk'
  | 'environment'
  | 'people'
  | 'audit'
  | 'project'
  | 'quality'
  | 'safety'
  | 'incident'

export const COURSE_GLYPHS: readonly CourseGlyph[] = [
  'continuity',
  'ethics',
  'service',
  'cybersecurity',
  'data-protection',
  'leadership',
  'risk',
  'environment',
  'people',
  'audit',
  'project',
  'quality',
  'safety',
  'incident',
]

interface CategoryStyle {
  theme: CoverTheme
  glyph: CourseGlyph
}

/** The six AQS course categories, as written in the course summaries. */
export const CATEGORY_STYLES: Readonly<Record<string, CategoryStyle>> = {
  'Environment, Risk & Resilience': { theme: 'sage', glyph: 'risk' },
  'Compliance & Digital Responsibility': { theme: 'blue', glyph: 'cybersecurity' },
  'Business & Professional Development': { theme: 'amber', glyph: 'project' },
  'Leadership & Human Resources': { theme: 'clay', glyph: 'leadership' },
  'Quality & Operational Excellence': { theme: 'ink', glyph: 'quality' },
  'Occupational Health & Safety': { theme: 'brick', glyph: 'safety' },
}

/** The approved mark for each of the 14 AQS courses, by exact title. */
export const COURSE_TITLE_GLYPHS: Readonly<Record<string, CourseGlyph>> = {
  'Business Continuity and Emergency Preparedness': 'continuity',
  'Enterprise Risk Management Fundamentals': 'risk',
  'Environmental Management and Workplace Sustainability': 'environment',
  'Business Ethics, Anti-Bribery and Workplace Compliance': 'ethics',
  'Cybersecurity Awareness for Employees': 'cybersecurity',
  'Data Protection and Workplace Privacy': 'data-protection',
  'Customer Service and Client Relationship Management': 'service',
  'Project Management Fundamentals': 'project',
  'Effective Leadership and People Management': 'leadership',
  'Human Resource Management Essentials': 'people',
  'Internal Auditing and Corrective Action Management': 'audit',
  'Quality Management and Continuous Improvement': 'quality',
  'Workplace Health and Safety Fundamentals': 'safety',
  'Workplace Incident Reporting and Investigation': 'incident',
}

export interface CourseCover {
  theme: CoverTheme
  /** null: a course with no known category and no approved mark shows the ring and dot only. */
  glyph: CourseGlyph | null
  /** The category label shown on the cover, or null. */
  category: string | null
}

function normalise(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

const CATEGORY_BY_KEY = new Map(Object.entries(CATEGORY_STYLES).map(([name, style]) => [normalise(name), style]))
const GLYPH_BY_TITLE = new Map(Object.entries(COURSE_TITLE_GLYPHS).map(([title, glyph]) => [normalise(title), glyph]))

export function courseCover(course: { title: string; summary?: string | null; category?: string | null }): CourseCover {
  const category = course.category || courseLabels(course.summary).category
  const style = category ? CATEGORY_BY_KEY.get(normalise(category)) : undefined
  const titleGlyph = GLYPH_BY_TITLE.get(normalise(course.title ?? ''))
  return {
    theme: style?.theme ?? 'ink',
    glyph: titleGlyph ?? style?.glyph ?? null,
    category: category ?? null,
  }
}

/** The URL of a glyph's SVG file in public/. */
export function glyphUrl(glyph: CourseGlyph): string {
  return `/images/course-glyphs/${glyph}.svg`
}

/** Long category names go on two lines, breaking after the "&", so they never reach the mark. */
export function labelLines(category: string): string[] {
  const text = category.toUpperCase()
  if (text.length <= 24) return [text]
  const amp = text.lastIndexOf('&')
  if (amp > 0) return [text.slice(0, amp + 1).trim(), text.slice(amp + 1).trim()]
  const space = text.lastIndexOf(' ', 24)
  return space > 0 ? [text.slice(0, space), text.slice(space + 1)] : [text]
}
