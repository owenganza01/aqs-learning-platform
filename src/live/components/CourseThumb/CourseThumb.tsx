import type { ReactNode } from 'react'
import { publicThumbnailUrl } from '../../data/learning'
import { CourseArtwork } from '../CourseArtwork/CourseArtwork'
import styles from './CourseThumb.module.css'

/*
 * A 64px course thumbnail for course lists (Teaching Studio, Platform Admin). The uploaded thumbnail
 * comes first; without one, the compact Direction A cover (the subject mark on the category tint).
 * Decorative: the course title is next to it in the same row.
 */
export function CourseThumb({ course }: { course: { title: string; summary?: string | null; thumbnailPath?: string | null } }) {
  const url = publicThumbnailUrl(course.thumbnailPath ?? null)
  return (
    <span className={styles.thumb} aria-hidden="true">
      {url ? <img src={url} alt="" width={64} height={64} className={styles.image} loading="lazy" /> : <CourseArtwork title={course.title} summary={course.summary} variant="compact" />}
    </span>
  )
}

/** A thumbnail followed by the row's text, kept on one line on wide screens. */
export function CourseThumbRow({ course, children }: { course: { title: string; summary?: string | null; thumbnailPath?: string | null }; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <CourseThumb course={course} />
      <div className={styles.text}>{children}</div>
    </div>
  )
}
