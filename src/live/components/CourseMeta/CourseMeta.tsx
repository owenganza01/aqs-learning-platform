import { cx } from '../../../lib/cx'
import { courseLabels, courseStructure, labelList } from '../../course-presentation'
import styles from './CourseMeta.module.css'

/*
 * Phase 3 course presentation (Phase 2 section D, W16, W17): the one-line tagline (0039, course data)
 * and the labels row (category · level · time, read from the summary's prefix), the same everywhere.
 */
type CourseLike = { summary: string; tagline: string | null; moduleCount?: number; lessonCount?: number }

export function CourseTagline({ course, onDark = false, className }: { course: CourseLike; onDark?: boolean; className?: string }) {
  if (!course.tagline) return null
  return <p className={cx(styles.tagline, onDark && styles.onDark, className)}>{course.tagline}</p>
}

export function CourseLabels({ course, onDark = false, className }: { course: CourseLike; onDark?: boolean; className?: string }) {
  const labels = labelList(courseLabels(course.summary))
  if (labels.length === 0) return null
  return (
    <ul className={cx(styles.labels, onDark && styles.onDark, className)} aria-label="Category, level and time">
      {labels.map((label) => (
        <li key={label}>{label}</li>
      ))}
    </ul>
  )
}

export function CourseStructure({ course, className }: { course: { moduleCount: number; lessonCount: number }; className?: string }) {
  return <p className={cx(styles.structure, className)}>{courseStructure(course)}</p>
}
