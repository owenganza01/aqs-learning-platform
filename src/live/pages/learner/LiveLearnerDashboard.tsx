import { Link } from 'react-router'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Banner, ButtonLink, EmptyState, ProgressBar, Table } from '../../../components/ui'
import { cx } from '../../../lib/cx'
import { CourseArtwork } from '../../components/CourseArtwork/CourseArtwork'
import { CourseLabels, CourseStructure, CourseTagline } from '../../components/CourseMeta/CourseMeta'
import styles from '../../../pages/LearnerDashboardPage.module.css'
import home from './LearnerHome.module.css'
import { DashboardSection, SectionHeading } from '../../components/Dashboard/Dashboard'
import { ErrorBanner, LoadingBlock } from '../../components/States'
import { LiveShell } from '../../components/LiveShell'
import { publicThumbnailUrl, type CourseSummary } from '../../data/learning'
import { lessonHref } from '../../learner-model'
import { learnerShell } from '../../navigation'
import { useSession } from '../../session-context'
import { useResource } from '../../useResource'
import { ACTION_LABEL, COURSE_COLUMNS } from './course-columns'
import { loadLearnerOverview, type EnrolledCourse } from './learner-overview'
import { formatDate, isOverdue } from '../../../lib/format-date'
import { countOf } from '../../../lib/plural'

/*
 * Live learner dashboard at /learn. Layout and wording from the approved learner dashboard
 * (LearnerDashboardPage.tsx, frames 1-4). Fields the approved data model does not hold
 * (category, level, duration, star ratings) are left out rather than invented; certificates
 * are outside the first release (P21) and the dimmed sidebar item is their only signal (1-8).
 */

const TINTS = [styles.tintBlue, styles.tintOrange, styles.tintBlueStrong]

export default function LiveLearnerDashboard() {
  const { me, userId } = useSession()
  const overview = useResource(() => loadLearnerOverview(userId ?? ''), `overview:${userId}`, { keepAs: 'learner-overview' })
  const firstName = me.state === 'ready' && me.data ? me.data.fullName.split(' ')[0] || me.data.email : ''

  return (
    <LiveShell shell={learnerShell()}>
      <PageHeader title={`Welcome back${firstName ? `, ${firstName}` : ''}`} description={toFinish(overview.state === 'ready' ? overview.data.enrolled : [])} />

      {overview.state === 'loading' ? <LoadingBlock label="Loading your dashboard" shape="cards" /> : null}
      {overview.state === 'error' ? <ErrorBanner error={overview.error} onRetry={overview.reload} /> : null}
      {overview.state === 'ready' && overview.data.unavailable.length > 0 ? (
        <Banner tone="info">
          {overview.data.unavailable.length === 1
            ? `${overview.data.unavailable[0].title} is not available right now. `
            : `${overview.data.unavailable.length} of your courses are not available right now. `}
          Your records are kept. <Link to="/my-courses">See My courses</Link>
        </Banner>
      ) : null}
      {overview.state === 'ready' ? (
        <DashboardBody enrolled={overview.data.enrolled} others={overview.data.others} />
      ) : null}
    </LiveShell>
  )
}

/** One line under the greeting: what is left, in words. */
function toFinish(enrolled: EnrolledCourse[]): string | undefined {
  if (enrolled.length === 0) return undefined
  const open = enrolled.filter((c) => c.status !== 'completed').length
  return open === 0 ? 'You have finished all your courses.' : `You have ${countOf(open, 'course')} to finish.`
}

/** Overdue and soonest due first, then what is under way, then what has not been started, then finished courses. */
function byUrgency(a: EnrolledCourse, b: EnrolledCourse): number {
  const rank = { 'in-progress': 0, 'not-started': 1, completed: 2 } as const
  const finished = (c: EnrolledCourse) => (c.status === 'completed' ? 1 : 0)
  const due = (c: EnrolledCourse) => (c.enrollment.dueAt ? Date.parse(c.enrollment.dueAt) : Infinity)
  const dueOrder = due(a) === due(b) ? 0 : due(a) - due(b)
  return finished(a) - finished(b) || dueOrder || rank[a.status] - rank[b.status] || a.course.title.localeCompare(b.course.title)
}

const HOME_ROWS = 5

/** Home of a learner (redesign, 25 December 2026; Figma page 12, screen C): the next lesson, then the courses. */
function DashboardBody({ enrolled, others }: { enrolled: EnrolledCourse[]; others: CourseSummary[] }) {
  const ordered = enrolled.slice().sort(byUrgency)
  const next = ordered.find((c) => c.status !== 'completed' && c.progress.next) ?? null
  const rest = ordered.filter((c) => c !== next)

  return (
    <>
      {next ? <ContinueHero course={next} /> : null}

      {rest.length > 0 || enrolled.length === 0 ? (
        <DashboardSection
          id="my-courses-heading"
          title={next ? 'Your other courses' : 'My courses'}
          action={
            enrolled.length > 0 ? (
              <ButtonLink variant="text" size="sm" to="/my-courses">
                All my courses
              </ButtonLink>
            ) : null
          }
        >
          {enrolled.length === 0 ? (
            <EmptyState
              title="Start your first course"
              description="Courses your organization assigns to you appear here. You can also join an open course."
              action={<ButtonLink to="/catalog">Browse courses</ButtonLink>}
            />
          ) : (
            <Table caption="My courses" columns={COURSE_COLUMNS} rows={rest.slice(0, HOME_ROWS)} getRowKey={(c) => c.course.id} />
          )}
        </DashboardSection>
      ) : null}

      {others.length > 0 ? (
        <section className={home.more} aria-labelledby="explore-heading">
          <SectionHeading
            id="explore-heading"
            title="More courses open to you"
            action={
              <ButtonLink variant="text" size="sm" to="/catalog">
                Find courses
              </ButtonLink>
            }
          />
          <ul className={cx(styles.grid, styles.gridThree)}>
            {others.slice(0, 3).map((course, index) => (
              <li key={course.id}>
                <CatalogCard course={course} tint={TINTS[index % TINTS.length]} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}

export const COURSE_TINTS = TINTS

export function CourseImage({ course, tint, wide = false }: { course: CourseSummary; tint: string; wide?: boolean }) {
  const url = publicThumbnailUrl(course.thumbnailPath)
  const className = cx(styles.image, tint, wide && styles.imageWide)
  if (url) {
    return (
      <div className={className} aria-hidden="true">
        <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit' }} />
      </div>
    )
  }
  // Task 8-2: no thumbnail yet, so the course's own artwork in AQS colours, not an empty box.
  return (
    <div className={className} aria-hidden="true">
      <CourseArtwork title={course.title} summary={course.summary} />
    </div>
  )
}

function ContinueHero({ course }: { course: EnrolledCourse }) {
  const next = course.progress.next
  if (!next) return null
  const dueAt = course.enrollment.dueAt
  return (
    <section className={home.hero} aria-labelledby="continue-heading">
      <div className={home.heroImage}>
        <CourseImage course={course.course} tint={styles.tintBlue} />
      </div>
      <div className={home.heroDetails}>
        <h2 className={home.heroHeading} id="continue-heading">
          {course.status === 'not-started' ? 'Start learning' : 'Continue learning'}
        </h2>
        <h3 className={home.heroTitle}>{course.course.title}</h3>
        <p className={home.heroNext}>
          Next: Lesson {next.position} — {next.lesson.title}
        </p>
        <div className={home.heroProgress}>
          <ProgressBar value={course.progress.percent} label="Course progress" hideLabel />
          <span className={home.heroFootnote}>
            {course.progress.done} of {countOf(course.progress.total, 'lesson')} completed
          </span>
        </div>
        <div className={home.heroActions}>
          <ButtonLink to={lessonHref(course.course.id, next.lesson)}>{ACTION_LABEL[course.status]}</ButtonLink>
          {dueAt ? (
            isOverdue(dueAt, false) ? (
              <Badge tone="danger">Overdue · due {formatDate(dueAt)}</Badge>
            ) : (
              <Badge tone="info">Due {formatDate(dueAt)}</Badge>
            )
          ) : null}
        </div>
      </div>
    </section>
  )
}

function CatalogCard({ course, tint }: { course: CourseSummary; tint: string }) {
  return (
    <article className={styles.card}>
      <CourseImage course={course} tint={tint} />
      <div className={styles.cardBody}>
        <h3 className={styles.cardTitle}>{course.title}</h3>
        {/* Phase 3 (W16, Phase 2 section D): tagline and labels, no summary paragraph. */}
        <CourseTagline course={course} />
        <CourseLabels course={course} />
        <CourseStructure course={course} />
        <ButtonLink variant="text" iconEnd="arrowRight" to={`/courses/${course.id}`} className={styles.viewCourse}>
          View course
          <span className="visually-hidden"> {course.title}</span>
        </ButtonLink>
      </div>
    </article>
  )
}
