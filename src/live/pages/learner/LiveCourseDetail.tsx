import { useId, useState, type CSSProperties } from 'react'
import { Link, useParams } from 'react-router'
import { PublicLayout } from '../../../components/layout/PublicLayout'
import { Banner, Button, ButtonLink, Card, Icon } from '../../../components/ui'
import { useAuth } from '../../../lib/auth-context'
import { cx } from '../../../lib/cx'
import { countOf } from '../../../lib/plural'
import { CourseArtwork } from '../../components/CourseArtwork/CourseArtwork'
import { CourseLabels, CourseTagline } from '../../components/CourseMeta/CourseMeta'
import { courseFacts, courseStructure, objectivesFrom } from '../../course-presentation'
import { myCertificates } from '../../data/certificates'
import styles from '../../../pages/CourseDetailPage.module.css'
import { NotFound } from '../../../pages/NotFound'
import { query } from '../../api'
import { LiveShell } from '../../components/LiveShell'
import { ErrorBanner, LoadingBlock } from '../../components/States'
import { learnerShell } from '../../navigation'
import { LessonText } from '../../components/LessonText'
import {
  enrol,
  getCourseDetail,
  getCourseDocuments,
  myCompletedLessons,
  myEnrollmentFor,
  publicThumbnailUrl,
  type CourseDetail,
  type LessonContent,
  type Enrollment,
  type OutlineModule,
} from '../../data/learning'
import { LESSON_TYPE_LABEL, lessonHref, progressOf } from '../../learner-model'
import { useAction, useResource } from '../../useResource'
import { Attachments } from './Attachments'

/*
 * Course detail at /courses/:courseId, from frame 1 of the course detail design
 * (CourseDetailPage.tsx; the design is still "Needs review"). The design's outcomes,
 * requirements, level and instructor biography are not part of the approved data model, so
 * those blocks are not shown. Enrolment follows F1, L5 and L8: self-enrolment only where a
 * public course allows it; organization courses are assigned by an Organization Admin.
 */

type DetailData = {
  detail: CourseDetail
  enrollment: Enrollment | null
  done: Set<string>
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
  const [enrollment, done, previews, documents, about] = await Promise.all([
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
  ])
  const certificates = userId && enrollment?.status === 'completed' ? ((await myCertificates()) ?? []) : []
  const certificate = certificates.find((c) => c.courseId === courseId)
  return {
    detail,
    enrollment,
    done: done.get(courseId) ?? new Set(),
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

  if (data.state === 'ready' && !data.data) return <NotFound />

  const page = (
    <>
      {data.state === 'loading' ? (
        <div className={styles.container}>
          <LoadingBlock label="Loading course" shape="detail" />
        </div>
      ) : null}
      {data.state === 'error' ? (
        <div className={styles.container}>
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

function DetailContent({ data, signedIn, onChanged }: { data: DetailData; signedIn: boolean; onChanged: () => void }) {
  const { course, outline, instructors } = data.detail
  const structure = courseStructure(course)
  const about = courseFacts(course).about
  const thumbnail = publicThumbnailUrl(course.thumbnailPath)
  const enrolled = data.enrollment !== null

  return (
    <>
      {/* Phase 3 (W17, Phase 2 section D): title → tagline → labels (shown once) → action. */}
      <section className={cx(styles.hero, 'on-dark')} aria-labelledby="course-title">
        <div className={cx(styles.container, styles.heroInner)}>
          <div className={styles.heroText}>
            <h1 className={styles.heroTitle} id="course-title">
              {course.title}
            </h1>
            <CourseTagline course={course} onDark className={styles.heroSummary} />
            <CourseLabels course={course} onDark className={styles.heroLabels} />
            <ul className={styles.heroMeta} aria-label="Course details">
              {instructors.length > 0 ? (
                <li>
                  <span className="visually-hidden">Instructor: </span>
                  {instructors.join(', ')}
                </li>
              ) : null}
              <li>{structure}</li>
              {course.status === 'archived' ? <li>Archived</li> : null}
            </ul>
            <EnrolControl data={data} signedIn={signedIn} onChanged={onChanged} />
          </div>

          <figure className={styles.imageCard}>
            {thumbnail ? (
              <img src={thumbnail} alt="" className={styles.imagePlaceholder} style={{ objectFit: 'cover' }} />
            ) : (
              <div className={styles.imagePlaceholder} aria-hidden="true" style={{ border: 0, padding: 0 }}>
                <CourseArtwork title={course.title} summary={course.summary} category={course.category} />
              </div>
            )}
          </figure>
        </div>
      </section>

      {about || data.objectives.length > 0 ? (
        <section className={styles.learn} aria-label="About this course">
          <div className={styles.container}>
            {about ? (
              <>
                <h2 className={cx('text-section', styles.sectionTitle)} id="about-heading">
                  About this course
                </h2>
                <p className={styles.aboutCourse}>{about}</p>
              </>
            ) : null}
            {data.objectives.length > 0 ? (
              <>
                <h2 className={cx('text-section', styles.sectionTitle, about && styles.learnSecond)} id="learn-heading">
                  What you will be able to do
                </h2>
                <ul
                  className={cx(styles.outcomes, styles.outcomesLive)}
                  style={{ '--outcome-rows': Math.ceil(data.objectives.length / 2) } as CSSProperties}
                >
                  {data.objectives.map((objective) => (
                    <li key={objective} className={styles.outcome}>
                      <span className={styles.checkCircle} aria-hidden="true">
                        <Icon name="check" size={14} strokeWidth={2.5} />
                      </span>
                      {objective}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      <div className={styles.lower}>
        <div className={cx(styles.container, styles.lowerInner)}>
          <section aria-labelledby="content-heading">
            <h2 className={cx('text-section', styles.sectionTitle)} id="content-heading">
              Course content
            </h2>
            <ModuleList
              courseId={course.id}
              modules={outline}
              linkLessons={enrolled}
              done={data.done}
              previews={data.previews}
            />
            {enrolled ? <Attachments resources={data.documents} title="Course documents" /> : null}
          </section>

          <aside className={styles.sidebar} aria-label="Instructors">
            {instructors.length > 0 ? (
              <Card as="section" padding="md" className={styles.sideCard} aria-labelledby="instructor-heading">
                <h2 className={styles.sideTitle} id="instructor-heading">
                  {instructors.length > 1 ? 'Instructors' : 'Instructor'}
                </h2>
                {instructors.map((name) => (
                  <div className={styles.instructor} key={name}>
                    <span className={styles.instructorPhoto} aria-hidden="true">
                      {name
                        .split(' ')
                        .map((part) => part[0])
                        .slice(0, 2)
                        .join('')}
                    </span>
                    <div>
                      <p className={styles.instructorName}>{name}</p>
                    </div>
                  </div>
                ))}
              </Card>
            ) : null}
          </aside>
        </div>
      </div>
    </>
  )
}

function EnrolControl({ data, signedIn, onChanged }: { data: DetailData; signedIn: boolean; onChanged: () => void }) {
  const { course, outline } = data.detail
  const action = useAction(() => enrol(course.id))

  if (data.enrollment) {
    const progress = progressOf(outline, data.done)
    return (
      <div className={styles.accessBlock}>
        <p className={styles.accessNote}>
          {data.enrollment.status === 'completed'
            ? 'You completed this course.'
            : `${progress.done} of ${countOf(progress.total, 'lesson')} completed.`}
        </p>
        {/* Phase 3 (W19): a completed course offers its next steps. */}
        {data.enrollment.status === 'completed' ? (
          <div className={styles.completedActions}>
            {outline[0]?.lessons[0] ? (
              <ButtonLink to={lessonHref(course.id, outline[0].lessons[0])} variant={data.certificateId ? 'secondary' : 'primary'}>
                Review course
              </ButtonLink>
            ) : null}
            {data.certificateId ? <ButtonLink to={`/certificates/${data.certificateId}`}>View certificate</ButtonLink> : null}
          </div>
        ) : progress.next ? (
          <ButtonLink to={lessonHref(course.id, progress.next.lesson)} className={styles.enroll}>
            {progress.done === 0 ? 'Start course' : 'Continue course'}
          </ButtonLink>
        ) : null}
      </div>
    )
  }

  if (course.status !== 'published') {
    return <p className={styles.accessNote}>This course is no longer open for new learners.</p>
  }

  if (course.visibility === 'public' && course.enrollmentPolicy === 'open') {
    if (!signedIn) {
      return (
        <div className={styles.accessBlock}>
          <p className={styles.accessNote}>Sign in or create a free account to enroll.</p>
          <ButtonLink to={`/sign-in?next=${encodeURIComponent(`/courses/${course.id}`)}`} className={styles.enroll}>
            Sign in to enroll
          </ButtonLink>
        </div>
      )
    }
    return (
      <div className={styles.accessBlock}>
        {action.error ? <Banner tone="danger">{action.error.message}</Banner> : null}
        <Button
          className={styles.enroll}
          loading={action.busy}
          onClick={async () => {
            if ((await action.run()).ok) onChanged()
          }}
        >
          Enroll
        </Button>
      </div>
    )
  }

  return (
    <div className={styles.accessBlock}>
      <p className={styles.accessNote}>
        {course.visibility === 'organization'
          ? 'Your organization assigns this course. Ask your organization administrator if you need it.'
          : 'Enrollment in this course is arranged by its organization.'}
      </p>
    </div>
  )
}

function ModuleList({
  courseId,
  modules,
  linkLessons,
  done,
  previews,
}: {
  courseId: string
  modules: OutlineModule[]
  linkLessons: boolean
  done: ReadonlySet<string>
  previews: Map<string, string>
}) {
  const baseId = useId()
  const [openIds, setOpenIds] = useState<string[]>(modules[0] ? [modules[0].id] : [])
  const [openPreview, setOpenPreview] = useState<string | null>(null)
  const toggle = (id: string) =>
    setOpenIds((current) => (current.includes(id) ? current.filter((openId) => openId !== id) : [...current, id]))

  return (
    <ol className={styles.modules}>
      {modules.map((module, index) => {
        const isOpen = openIds.includes(module.id)
        const panelId = `${baseId}-${module.id}`
        return (
          <li key={module.id} className={cx(styles.module, isOpen && styles.moduleOpen)}>
            <h3 className={styles.moduleHeading}>
              <button
                type="button"
                className={styles.moduleButton}
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => toggle(module.id)}
              >
                <span className={styles.moduleNumber} aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span className={styles.moduleText}>
                  <span className={styles.moduleTitle}>
                    <span className="visually-hidden">Module {index + 1}: </span>
                    {module.title}
                  </span>
                  <span className={styles.moduleMeta}>{countOf(module.lessons.length, 'lesson')}</span>
                </span>
                <Icon name={isOpen ? 'chevronUp' : 'chevronDown'} size={20} className={styles.chevron} />
              </button>
            </h3>
            <ul id={panelId} className={styles.lessons} hidden={!isOpen}>
              {module.lessons.map((lesson) => {
                const preview = previews.get(lesson.id)
                return (
                  <li key={lesson.id} className={styles.lesson}>
                    <span className={styles.lessonTitle}>
                      {linkLessons ? (
                        <Link to={lessonHref(courseId, lesson)} className={styles.lessonLink}>
                          {lesson.title}
                        </Link>
                      ) : (
                        lesson.title
                      )}
                      {done.has(lesson.id) ? (
                        <>
                          {' '}
                          <Icon name="check" size={14} label="Completed" />
                        </>
                      ) : null}
                    </span>
                    <span className={styles.lessonType}>{LESSON_TYPE_LABEL[lesson.type]}</span>
                    <span className={styles.lessonDuration}>
                      {preview !== undefined && !linkLessons ? (
                        <Button
                          variant="text"
                          size="sm"
                          aria-expanded={openPreview === lesson.id}
                          onClick={() => setOpenPreview(openPreview === lesson.id ? null : lesson.id)}
                        >
                          Preview
                        </Button>
                      ) : null}
                    </span>
                    {openPreview === lesson.id && preview !== undefined ? (
                      <div style={{ gridColumn: '1 / -1', paddingTop: 'var(--space-8)' }}>
                        <LessonText body={preview} />
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </li>
        )
      })}
    </ol>
  )
}
