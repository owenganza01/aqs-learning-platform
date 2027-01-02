import { Link } from 'react-router'
import { countOf } from '../../../lib/plural'
import { courseFacts } from '../../course-presentation'
import type { CourseSummary } from '../../data/learning'
import { useCourseCover } from '../../useCourseCover'
import { CourseArtwork } from '../CourseArtwork/CourseArtwork'
import styles from './CourseCard.module.css'

/*
 * A course to choose (Figma page 12, screen E): cover, title, one line about it, one line of facts and how to
 * join. The whole card opens the course; the title is the one link, so it is read and tabbed to once.
 */
export function CourseCard({ course, headingLevel: Heading = 'h3' }: { course: CourseSummary; headingLevel?: 'h2' | 'h3' }) {
  const facts = courseFacts(course)
  const cover = useCourseCover(course)
  const line = [facts.level, facts.duration, countOf(course.lessonCount, 'lesson')].filter(Boolean).join(' · ')
  return (
    <article className={styles.card}>
      <div className={styles.cover} aria-hidden="true">
        {cover.url ? <img src={cover.url} alt="" loading="lazy" onError={cover.onError} /> : cover.artwork ? <CourseArtwork title={course.title} summary={course.summary} category={course.category} /> : null}
      </div>
      <div className={styles.copy}>
        <Heading className={styles.title}>
          <Link to={`/courses/${course.id}`} className={styles.link}>
            {course.title}
          </Link>
        </Heading>
        {course.tagline ? <p className={styles.tagline}>{course.tagline}</p> : null}
        {/* The artwork already carries the subject; with an uploaded image, also while it is on its way, it is written here. */}
        {facts.category ? <p className={cover.artwork ? 'visually-hidden' : styles.facts}>{facts.category}</p> : null}
        <p className={styles.facts}>{line}</p>
        <p className={styles.join}>{joinLine(course)}</p>
      </div>
    </article>
  )
}

function joinLine(course: CourseSummary): string {
  if (course.visibility === 'organization') return 'Your organization assigns this course'
  return course.enrollmentPolicy === 'open' ? 'Open to everyone' : 'Arranged by its organization'
}
