import type { ReactNode } from 'react'
import { useCourseCover } from '../../useCourseCover'
import { CourseArtwork } from '../CourseArtwork/CourseArtwork'
import { cx } from '../../../lib/cx'
import styles from './CourseThumb.module.css'

/*
 * A 64px course thumbnail for course lists (Teaching Studio, Platform Admin). The uploaded thumbnail
 * comes first; without one, the compact Direction A cover (the subject mark on the category tint).
 * Decorative: the course title is next to it in the same row.
 */
export function CourseThumb({ course, small = false }: { course: { id: string; title: string; summary?: string | null; category?: string | null; thumbnailPath?: string | null }; /** 40px, for the tables on the home pages. */ small?: boolean }) {
  const cover = useCourseCover(course)
  return (
    <span className={cx(styles.thumb, small && styles.small)} aria-hidden="true">
      {cover.url ? <img src={cover.url} alt="" width={64} height={64} className={styles.image} loading="lazy" onError={cover.onError} /> : cover.artwork ? <CourseArtwork title={course.title} summary={course.summary} category={course.category} variant="compact" /> : null}
    </span>
  )
}

/** A thumbnail followed by the row's text, kept on one line on wide screens. */
export function CourseThumbRow({ course, small, children }: { small?: boolean; course: { id: string; title: string; summary?: string | null; category?: string | null; thumbnailPath?: string | null }; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <CourseThumb course={course} small={small} />
      <div className={styles.text}>{children}</div>
    </div>
  )
}
