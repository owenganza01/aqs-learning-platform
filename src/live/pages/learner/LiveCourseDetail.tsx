import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { PublicLayout } from '../../../components/layout/PublicLayout'
import { Badge, Banner, Button, ButtonLink, Icon, ProgressBar, type IconName } from '../../../components/ui'
import { useAuth } from '../../../lib/auth-context'
import { cx } from '../../../lib/cx'
import { countOf } from '../../../lib/plural'
import { CourseArtwork } from '../../components/CourseArtwork/CourseArtwork'
import { courseFacts, courseStructure, objectivesFrom } from '../../course-presentation'
import { myCertificates } from '../../data/certificates'
import styles from './CourseDetail.module.css'
import { query } from '../../api'
import { LiveShell } from '../../components/LiveShell'
import { ErrorBanner, LoadingBlock } from '../../components/States'
import { learnerShell } from '../../navigation'
import {
  enrol,
  getCourseDetail,
  getCourseDocuments,
  myCompletedLessons,
  myEnrollmentFor,
  type CourseDetail,
  type LessonContent,
  type Enrollment,
} from '../../data/learning'
import { myUsedUpQuizzes } from '../../data/quizzes'
import { formatCompletionDate, formatDueDate, formatEnrollmentDate, lessonHref, progressOf } from '../../learner-model'
import { isOverdue } from '../../../lib/format-date'
import { useCourseCover } from '../../useCourseCover'
import { useAction, useResource } from '../../useResource'
import { Attachments } from './Attachments'
import { AttemptsHelp } from './AttemptsHelp'
import { CourseNotFound } from './CourseNotFound'
import { CourseOutline } from './CourseOutline'

/*
 * Course details at /courses/:courseId (Figma page 12, L1 and L2; docs/redesign/learner-and-sign-in.md).
 * One address, two jobs. Before joining, the page helps a person decide: what the course is, what they
 * will be able to do, how long it takes, and one button. After joining it is the course's home: what is
 * next, how far they are, and every lesson with its state.
 * Enrolment follows F1, L5 and L8: self-enrolment only where a public course allows it; organization
 * courses are assigned by an Organization Admin.
 */

type DetailData = {
  detail: CourseDetail
  enrollment: Enrollment | null
  done: Set<string>
  /** Issue 68: lessons whose quiz has no attempts left. */
  usedUp: Set<string>
  previews: Map<string, string>
  /** A10: course documents the database lets this person see (none when signed out or not enrolled). */
  documents: LessonContent['resources']
  /** What learners will be able to do: the course's outcomes (0046), or its "About this course" lesson when readable. */
  objectives: string[]
  /** Phase 3 (W19): the person's certificate for this course, if one was issued. */
  certificateId: string | null
}

/** The approved courses open with an "About this course" lesson that lists the objectives. */
const ABOUT_LESSON = /^about this course$/i

async function loadDetail(courseId: string, userId: string | null): Promise<DetailData | null> {
  const detail = await getCourseDetail(courseId)
  if (!detail) return null
  const previewIds = detail.outline.flatMap((m) => m.lessons).filter((l) => l.isPreview).map((l) => l.id)
  const aboutLesson = detail.outline[0]?.lessons[0]
  // 0046: a course with its own outcomes needs no second look; an older one lists them in its first lesson.
  const aboutId = detail.course.outcomes.length === 0 && aboutLesson && ABOUT_LESSON.test(aboutLesson.title.trim()) ? aboutLesson.id : null
  const [enrollment, done, previews, documents, about, usedUp] = await Promise.all([
    userId ? myEnrollmentFor(userId, courseId) : Promise.resolve(null),
    userId ? myCompletedLessons(userId, [courseId]) : Promise.resolve(new Map<string, Set<string>>()),
    previewIds.length
      ? query<Array<{ lesson_id: string; body: string }>>((db) =>
          db.from('lesson_contents').select('lesson_id, body').in('lesson_id', previewIds),
        )
      : Promise.resolve([]),
    userId ? getCourseDocuments(courseId) : Promise.resolve([]),
    // Row rules decide: nothing comes back when the person may not read the lesson.
    aboutId
      ? query<Array<{ body: string }>>((db) => db.from('lesson_contents').select('body').eq('lesson_id', aboutId))
      : Promise.resolve([]),
    userId ? myUsedUpQuizzes(userId, courseId) : Promise.resolve(new Set<string>()),
  ])
  const certificates = userId && enrollment?.status === 'completed' ? ((await myCertificates()) ?? []) : []
  const certificate = certificates.find((c) => c.courseId === courseId)
  return {
    detail,
    enrollment,
    done: done.get(courseId) ?? new Set(),
    usedUp,
    previews: new Map(previews.map((p) => [p.lesson_id, p.body])),
    documents,
    objectives: detail.course.outcomes.length > 0 ? detail.course.outcomes : objectivesFrom(about[0]?.body),
    certificateId: certificate?.id ?? null,
  }
}

export default function LiveCourseDetail() {
  const { courseId = '' } = useParams()
  const { session } = useAuth()
  const userId = session?.user.id ?? null
  const data = useResource(() => loadDetail(courseId, userId), `${courseId}:${userId}`)

  if (data.state === 'ready' && !data.data) return <CourseNotFound courseId={courseId} />

  const page = (
    <>
      {data.state === 'loading' ? (
        <div className={cx(styles.container, !session && styles.waiting)}>
          <LoadingBlock label="Loading course" shape="detail" />
        </div>
      ) : null}
      {data.state === 'error' ? (
        <div className={cx(styles.container, !session && styles.waiting)}>
          <ErrorBanner error={data.error} onRetry={data.reload} />
        </div>
      ) : null}
      {data.state === 'ready' && data.data ? (
        <DetailContent data={data.data} signedIn={!!session} onChanged={data.reload} />
      ) : null}
    </>
  )
  // Redesign: a signed-in person stays in their workspace; the public site's header is for visitors.
  return session ? <LiveShell shell={learnerShell()}><div className={styles.inFrame}>{page}</div></LiveShell> : <PublicLayout>{page}</PublicLayout>
}

type ContentProps = { data: DetailData; signedIn: boolean; onChanged: () => void }

function DetailContent(props: ContentProps) {
  return props.data.enrollment ? <MyCourse data={props.data} enrollment={props.data.enrollment} /> : <Deciding {...props} />
}

/* ------------------------------------------------------------ Before joining */

function Deciding({ data, signedIn, onChanged }: ContentProps) {
  const { course, outline } = data.detail
  const facts = courseFacts(course)
  const cover = useCourseCover(course)
  return (
    <div className={cx(styles.container, styles.deciding)}>
      <header className={styles.intro}>
        {facts.category ? <p className={styles.category}>{facts.category}</p> : null}
        <h1 className={styles.title} id="course-title">
          {course.title}
        </h1>
        {course.tagline ? <p className={styles.tagline}>{course.tagline}</p> : null}
      </header>

      <section className={styles.panel} aria-label="Join this course">
        <div className={styles.cover} aria-hidden="true">
          {cover.url ? <img src={cover.url} alt="" onError={cover.onError} /> : cover.artwork ? <CourseArtwork title={course.title} summary={course.summary} category={course.category} /> : null}
        </div>
        <div className={styles.panelBody}>
          <JoinControl data={data} signedIn={signedIn} onChanged={onChanged} />
          <CourseFactList data={data} structure />
        </div>
      </section>

      <div className={styles.body}>
        <Outcomes items={data.objectives} />
        <About text={facts.about} />
        <CourseOutline modules={outline} courseId={course.id} previews={data.previews} />
      </div>
    </div>
  )
}

function JoinControl({ data, signedIn, onChanged }: ContentProps) {
  const { course } = data.detail
  const action = useAction(() => enrol(course.id))

  if (course.status !== 'published') return <p className={styles.note}>This course is no longer open for new learners.</p>

  if (course.visibility !== 'public' || course.enrollmentPolicy !== 'open') {
    return (
      <p className={styles.note}>
        {course.visibility === 'organization'
          ? 'Your organization assigns this course. Ask your organization administrator if you need it.'
          : 'Enrollment in this course is arranged by its organization.'}
      </p>
    )
  }

  if (!signedIn) {
    const next = encodeURIComponent(`/courses/${course.id}`)
    return (
      <div className={styles.join}>
        <ButtonLink to={`/sign-in?next=${next}`} fullWidth>
          Sign in to enroll
        </ButtonLink>
        <p className={styles.note}>
          New to AQS? <Link to={`/sign-up?next=${next}`}>Create a free account</Link>
        </p>
      </div>
    )
  }

  return (
    <div className={styles.join}>
      {action.error ? <Banner tone="danger">{action.error.message}</Banner> : null}
      <Button
        fullWidth
        loading={action.busy}
        onClick={async () => {
          if ((await action.run()).ok) onChanged()
        }}
      >
        Enroll
      </Button>
      <p className={styles.note}>You can start straight away, and leave and come back whenever you like.</p>
    </div>
  )
}

/* ------------------------------------------------------------- After joining */

function MyCourse({ data, enrollment }: { data: DetailData; enrollment: Enrollment }) {
  const { course, outline } = data.detail
  const facts = courseFacts(course)
  const completed = enrollment.status === 'completed'
  const progress = progressOf(outline, data.done, data.usedUp)
  const next = completed || course.status === 'archived' ? null : (progress.next?.lesson ?? null)
  const overdue = isOverdue(enrollment.dueAt, completed)
  return (
    <div className={styles.container}>
      <header className={styles.intro}>
        <h1 className={styles.title} id="course-title">
          {course.title}
        </h1>
        {course.tagline ? <p className={styles.tagline}>{course.tagline}</p> : null}
        <ul className={styles.terms} aria-label="Your enrollment">
          <li>{enrollment.source === 'assigned' ? 'Assigned by your organization' : `Enrolled ${formatEnrollmentDate(enrollment.enrolledAt, enrollment.completedAt)}`}</li>
          {enrollment.dueAt && !completed && course.status !== 'archived' ? (
            <li>
              {overdue ? 'Was due' : 'Due'} {formatDueDate(enrollment.dueAt)}
              {overdue ? <Badge tone="danger">Overdue</Badge> : null}
            </li>
          ) : null}
          {course.status === 'archived' ? (
            <li>
              <Badge tone="neutral">Archived</Badge>
            </li>
          ) : null}
        </ul>
      </header>

      {completed ? (
        <Band heading="You completed this course" label="Your result" done>
          <p className={styles.bandText}>
            {enrollment.completedAt ? `Completed ${formatCompletionDate(enrollment.completedAt)}. ` : ''}You can look back at any lesson.
          </p>
          <div className={styles.bandActions}>
            {data.certificateId ? <ButtonLink to={`/certificates/${data.certificateId}`}>View certificate</ButtonLink> : null}
            {outline[0]?.lessons[0] ? (
              <ButtonLink to={lessonHref(course.id, outline[0].lessons[0])} variant={data.certificateId ? 'secondary' : 'primary'}>
                Review course
              </ButtonLink>
            ) : null}
          </div>
        </Band>
      ) : course.status === 'archived' ? (
        <Band heading="This course is archived" label="Your progress">
          <p className={styles.bandText}>
            You can still read it, but new progress isn't recorded. You finished {progress.done} of {countOf(progress.total, 'lesson')}.
          </p>
          {outline[0]?.lessons[0] ? (
            <div className={styles.bandActions}>
              <ButtonLink to={lessonHref(course.id, outline[0].lessons[0])} variant="secondary">
                Review course
              </ButtonLink>
            </div>
          ) : null}
        </Band>
      ) : progress.blocked ? (
        <Band eyebrow="No attempts left" heading={progress.blocked.title} label="Your progress">
          <p className={styles.bandText}>
            You have used all your attempts. <AttemptsHelp source={enrollment.source} /> You finished {progress.done} of {countOf(progress.total, 'lesson')}.
          </p>
          <div className={styles.bandActions}>
            <ButtonLink to={lessonHref(course.id, progress.blocked)} variant="secondary">
              See result
            </ButtonLink>
          </div>
        </Band>
      ) : (
        <Band
          label="Your next step"
          eyebrow={next ? (progress.done === 0 ? 'Start here' : `Up next · Module ${outline.findIndex((m) => m.lessons.some((l) => l.id === next.id)) + 1}`) : undefined}
          heading={next?.title ?? 'Every lesson is done'}
        >
          <div className={styles.bandProgress}>
            <ProgressBar label="Course progress" hideLabel value={progress.percent} />
            <span>
              {progress.done} of {countOf(progress.total, 'lesson')} done
            </span>
          </div>
          {next ? (
            <div className={styles.bandActions}>
              <ButtonLink to={lessonHref(course.id, next)}>{progress.done === 0 ? 'Start course' : 'Continue course'}</ButtonLink>
            </div>
          ) : null}
        </Band>
      )}

      <div className={styles.columns}>
        <div className={styles.body}>
          <CourseOutline modules={outline} courseId={course.id} mine={{ done: data.done, nextId: next?.id ?? null }} />
          <Outcomes items={data.objectives} />
          <About text={facts.about} />
        </div>
        <aside className={styles.side} aria-label="About the course">
          <section className={styles.sideCard} aria-labelledby="facts-heading">
            <h2 className={styles.sideTitle} id="facts-heading">
              About the course
            </h2>
            <CourseFactList data={data} category structure />
          </section>
          <Attachments resources={data.documents} title="Course documents" narrow />
        </aside>
      </div>
    </div>
  )
}

function Band({ label, eyebrow, heading, done = false, children }: { label: string; eyebrow?: string; heading: string; done?: boolean; children: ReactNode }) {
  return (
    <section className={cx(styles.band, done && styles.bandDone)} aria-label={label}>
      <div className={styles.bandHead}>
        {eyebrow ? <p className={styles.eyebrow}>{eyebrow}</p> : null}
        <h2 className={styles.bandTitle}>
          {done ? <Icon name="checkCircle" size={24} /> : null}
          {heading}
        </h2>
      </div>
      {children}
    </section>
  )
}

/* ------------------------------------------------------------------- Shared */

function CourseFactList({ data, category = false, structure = false }: { data: DetailData; category?: boolean; structure?: boolean }) {
  const { course, instructors } = data.detail
  const facts = courseFacts(course)
  const rows: Array<[IconName, string, string | null]> = [
    ['bookOpen', 'Subject', category ? facts.category : null],
    ['clock', 'Time', facts.duration],
    ['barChart', 'Level', facts.level],
    ['fileText', 'Content', structure ? courseStructure(course) : null],
    ['user', instructors.length > 1 ? 'Instructors' : 'Instructor', instructors.join(', ') || null],
  ]
  return (
    <dl className={styles.facts}>
      {rows.map(([icon, label, value]) =>
        value ? (
          <div key={label}>
            <dt>
              <Icon name={icon} size={18} />
              {label}
            </dt>
            <dd>{value}</dd>
          </div>
        ) : null,
      )}
    </dl>
  )
}

function Outcomes({ items }: { items: string[] }) {
  if (items.length === 0) return null
  return (
    <section aria-labelledby="learn-heading">
      <h2 className={styles.sectionTitle} id="learn-heading">
        What you will be able to do
      </h2>
      <ul className={styles.outcomes}>
        {items.map((item) => (
          <li key={item}>
            <Icon name="check" size={18} strokeWidth={2.5} />
            {item}
          </li>
        ))}
      </ul>
    </section>
  )
}

function About({ text }: { text: string }) {
  if (!text) return null
  return (
    <section aria-labelledby="about-heading">
      <h2 className={styles.sectionTitle} id="about-heading">
        About this course
      </h2>
      <p className={styles.about}>{text}</p>
    </section>
  )
}
