import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { FocusLayout } from '../../../components/layout/FocusLayout'
import { Banner, Button, ButtonLink, Icon, Skeleton } from '../../../components/ui'
import { cx } from '../../../lib/cx'
import { countOf } from '../../../lib/plural'
import styles from '../shared/Lesson.module.css'
import { NotFound } from '../../../pages/NotFound'
import { ErrorBanner, ReloadFailed } from '../../components/States'
import { CourseNotFound } from './CourseNotFound'
import { Attachments } from './Attachments'
import { LessonSheet } from '../../components/LessonSheet/LessonSheet'
import sheetStyles from '../../components/LessonSheet/LessonSheet.module.css'
import { VideoPlayer } from '../../components/VideoPlayer/VideoPlayer'
import { LessonText } from '../../components/LessonText'
import {
  completeLesson,
  getCourseDetail,
  getLessonContent,
  myCompletedLessons,
  myEnrollmentFor,
  type CourseDetail,
  type Enrollment,
  type LessonContent,
  type OutlineModule,
} from '../../data/learning'
import { myUsedUpQuizzes } from '../../data/quizzes'
import { lessonKind, lessonHref, orderedLessons, unfinishedElsewhere } from '../../learner-model'
import { useSession } from '../../session-context'
import { useAction, useResource } from '../../useResource'

/*
 * Lesson player at /learn/courses/:courseId/lessons/:lessonId, from the approved lesson player
 * (LessonPage.tsx). Text comes from the lesson; stored video and files come through 15-minute
 * signed URLs from the media-url Edge Function (P16, T8), refreshed before they expire.
 * "Mark as done" records completion on the server (P8); it cannot be undone (F8).
 */

type LessonData = {
  detail: CourseDetail
  enrollment: Enrollment | null
  done: Set<string>
  /** Issue 68: lessons whose quiz has no attempts left. */
  usedUp: Set<string>
  content: LessonContent
}

async function loadLesson(courseId: string, lessonId: string, userId: string): Promise<LessonData | null> {
  const [detail, enrollment, done, content, usedUp] = await Promise.all([
    getCourseDetail(courseId),
    myEnrollmentFor(userId, courseId),
    myCompletedLessons(userId, [courseId]),
    getLessonContent(lessonId),
    myUsedUpQuizzes(userId, courseId),
  ])
  if (!detail) return null
  return { detail, enrollment, done: done.get(courseId) ?? new Set(), usedUp, content }
}

export default function LiveLessonPage() {
  const { courseId = '', lessonId = '' } = useParams()
  const { me, userId } = useSession()
  const data = useResource(() => loadLesson(courseId, lessonId, userId ?? ''), `${courseId}:${lessonId}:${userId}`, { keepOnReloadError: true })
  const user = { name: me.state === 'ready' && me.data ? me.data.fullName || me.data.email : '', roleLabel: 'Learner' }

  if (data.state === 'loading') {
    return (
      <main id="main-content" style={{ maxWidth: 960, margin: 'var(--space-32) auto', padding: '0 var(--space-16)' }}>
        {/* CM3-8: a content-shaped skeleton (player frame, meta line, title, text). */}
        <div aria-busy="true" role="status" style={{ display: 'grid', gap: 'var(--space-12)' }}>
          <span className="visually-hidden">Loading lesson</span>
          <Skeleton height="auto" className={styles.video} />
          <Skeleton shape="text" width="40%" />
          <Skeleton shape="text" width="70%" height={28} />
          <Skeleton shape="text" />
          <Skeleton shape="text" />
          <Skeleton shape="text" width="85%" />
        </div>
      </main>
    )
  }
  if (data.state === 'error') {
    return (
      <main id="main-content" style={{ maxWidth: 960, margin: 'var(--space-32) auto', padding: '0 var(--space-16)' }}>
        <ErrorBanner error={data.error} onRetry={data.reload} />
      </main>
    )
  }
  if (!data.data) return <CourseNotFound courseId={courseId} />
  const lessons = orderedLessons(data.data.detail.outline)
  const index = lessons.findIndex((l) => l.id === lessonId)
  if (index === -1 || lessons[index].type === 'quiz') return <NotFound />
  return (
    <LessonContentView
      key={lessonId}
      data={data.data}
      index={index}
      user={user}
      onCompleted={data.reload}
      reloadFailed={data.reloadError ? <ReloadFailed error={data.reloadError} onRetry={data.reload} /> : null}
    />
  )
}

function LessonContentView({
  data,
  index,
  user,
  onCompleted,
  reloadFailed,
}: {
  data: LessonData
  index: number
  user: { name: string; roleLabel: string }
  onCompleted: () => void
  reloadFailed: ReactNode
}) {
  const { course, outline } = data.detail
  const lessons = orderedLessons(outline)
  const lesson = lessons[index]
  const moduleTitle = outline.find((m) => m.lessons.some((l) => l.id === lesson.id))?.title ?? ''
  const previous = index > 0 ? lessons[index - 1] : null
  const next = index < lessons.length - 1 ? lessons[index + 1] : null
  const isDone = data.done.has(lesson.id)
  const percent = lessons.length ? Math.round((data.done.size / lessons.length) * 100) : 0
  const readOnly = course.status === 'archived'
  // WP-5: at the end of the course, go to what is still unfinished instead of a dead end.
  const unfinished = readOnly ? null : unfinishedElsewhere(outline, data.done, lesson.id, data.usedUp)
  // Issue 68: a quiz with no attempts left is passed over while another lesson is open, and else shows its result.
  const nextUsedUp = !readOnly && next !== null && data.usedUp.has(next.id)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const outlineId = useId()
  // A long outline scrolls on its own; bring the current lesson into it without moving the page.
  const outlineRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const box = outlineRef.current
    const current = box?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!box || !current) return
    const offset = current.getBoundingClientRect().top - box.getBoundingClientRect().top
    if (offset < 0 || offset > box.clientHeight - 80) box.scrollTop += offset - box.clientHeight / 3
  }, [lesson.id])
  const complete = useAction(() => completeLesson(lesson.id))
  const [marked, setMarked] = useState(false)
  // CM2-4: the saved video position is kept per learner (browser storage only).
  const { userId: sessionUserId } = useSession()
  const [sheetOpen, setSheetOpen] = useState(false)

  if (!data.enrollment) {
    return (
      <FocusLayout back={{ label: 'course', to: `/courses/${course.id}` }} title={course.title} user={user}>
        <Banner tone="info">
          {course.enrollmentPolicy === 'assigned'
            ? 'Your organization assigns this course. Ask your organization admin to assign it to you to open its lessons.'
            : 'Enroll in this course to open its lessons.'}
        </Banner>
        <p style={{ marginTop: 'var(--space-16)' }}>
          <ButtonLink to={`/courses/${course.id}`}>Go to the course page</ButtonLink>
        </p>
      </FocusLayout>
    )
  }

  // One bright button at a time: record this lesson first, then move on. Rehearsing the tester guide showed that
  // "Next lesson" alone looked like progress and recorded nothing.
  const settled = isDone || readOnly
  // All three belong to the lesson: the bar lines them up with its text (Figma page 12, G; owner, 30 December 2026).
  const footer = (
    <div className={styles.footer}>
      {previous ? (
        <ButtonLink variant="secondary" to={lessonHref(course.id, previous)} iconStart="arrowLeft" className={styles.previous}>
          Previous lesson
        </ButtonLink>
      ) : (
        <Button variant="secondary" disabled iconStart="arrowLeft" className={styles.previous}>
          Previous lesson
        </Button>
      )}
      <Button
        className={styles.markDone}
        variant={settled ? 'secondary' : 'primary'}
        disabled={settled}
        loading={complete.busy}
        onClick={async () => {
          if (!(await complete.run()).ok) return
          setMarked(true)
          onCompleted()
        }}
      >
        {isDone ? 'Completed' : 'Mark as done'}
      </Button>
      {/* Issue 70: the last lesson to finish is not always the last in order. Looking back later still leads on. */}
      {data.enrollment.status === 'completed' && (marked || !next) ? (
        <ButtonLink variant="primary" to={`/learn/courses/${course.id}/complete`} iconEnd="arrowRight">
          Finish course
        </ButtonLink>
      ) : next && !(nextUsedUp && unfinished) ? (
        <ButtonLink variant={settled ? 'primary' : 'secondary'} to={lessonHref(course.id, next)} iconEnd="arrowRight">
          {nextUsedUp ? 'See result' : next.type === 'quiz' ? 'Go to quiz' : 'Next lesson'}
        </ButtonLink>
      ) : unfinished ? (
        <ButtonLink variant={settled ? 'primary' : 'secondary'} to={lessonHref(course.id, unfinished)} iconEnd="arrowRight">
          Next unfinished lesson
        </ButtonLink>
      ) : !readOnly && data.usedUp.size > 0 ? (
        <ButtonLink variant={settled ? 'primary' : 'secondary'} to={`/courses/${course.id}`}>
          Back to course
        </ButtonLink>
      ) : (
        <Button variant="primary" disabled iconEnd="arrowRight">
          Next lesson
        </Button>
      )}
    </div>
  )

  return (
    <FocusLayout
      back={{ label: 'course', to: `/courses/${course.id}` }}
      title={course.title}
      titleLevel="h2"
      progress={{ label: 'Your progress', value: percent }}
      user={user}
      footer={footer}
    >
      {readOnly ? <Banner tone="info">This course is archived. You can still read it; new progress isn't recorded.</Banner> : null}
      {reloadFailed}
      {complete.error ? <Banner tone="danger">{complete.error.message}</Banner> : null}

      <div className={styles.body}>
        <button
          type="button"
          className={styles.outlineToggle}
          aria-expanded={outlineOpen}
          aria-controls={outlineId}
          onClick={() => setOutlineOpen((open) => !open)}
        >
          Course content
        </button>

        <aside ref={outlineRef} className={cx(styles.outline, outlineOpen && styles.outlineOpen)} id={outlineId} aria-label="Course content">
          <p className={styles.outlineSummary}>
            {data.done.size} of {countOf(lessons.length, 'lesson')} completed
          </p>
          <OutlineList courseId={course.id} outline={outline} currentLessonId={lesson.id} done={data.done} />
        </aside>

        <article className={styles.content}>
          {lesson.type === 'video' ? (
            <VideoPlayer
              lessonId={lesson.id}
              userId={sessionUserId ?? ''}
              title={lesson.title}
              videoPath={data.content.videoPath}
              youtubeId={data.content.youtubeId}
              className={styles.video}
            />
          ) : null}

          <p className={styles.meta}>
            {moduleTitle} · Lesson {index + 1} of {lessons.length} · {lessonKind(lesson)}
          </p>
          {/* A.2: the lesson is the page's subject, so its title is the one h1 (the course title is h2). */}
          <h1 className={styles.lessonTitle}>{lesson.title}</h1>

          {/* Phase 3 (Phase 1 audit E1): the lesson text is the lesson, so it stays on the page at every
              width. The approved sheet (CM3-4, G15) still offers Overview and Documents on narrow screens. */}
          {data.content.body ? (
            <section className={styles.section} aria-label="Lesson text">
              <LessonText body={data.content.body} className={styles.lessonBody} />
            </section>
          ) : null}

          {/* CM3-4 (G15): on narrow screens Overview and Documents open in the sheet. */}
          <div className={sheetStyles.mobileOnly}>
            <Button variant="secondary" onClick={() => setSheetOpen(true)}>
              Lesson details
            </Button>
            <LessonSheet
              open={sheetOpen}
              onClose={() => setSheetOpen(false)}
              title={lesson.title}
              overview={data.content.body ? <LessonText body={data.content.body} className={styles.lessonBody} /> : <p>This lesson has no text.</p>}
              documents={data.content.resources.some((r) => r.downloadable) ? <Attachments resources={data.content.resources} /> : <p>No documents for this lesson.</p>}
              documentCount={data.content.resources.filter((r) => r.downloadable).length}
            />
          </div>

          <div className={sheetStyles.desktopOnly}>
            {data.content.resources.length > 0 ? <Attachments resources={data.content.resources} /> : null}
          </div>
        </article>
      </div>
    </FocusLayout>
  )
}

function OutlineList({
  courseId,
  outline,
  currentLessonId,
  done,
}: {
  courseId: string
  outline: OutlineModule[]
  currentLessonId: string
  done: ReadonlySet<string>
}) {
  return (
    <ol className={styles.modules}>
      {outline.map((module, moduleIndex) => {
        const moduleDone = module.lessons.length > 0 && module.lessons.every((l) => done.has(l.id))
        return (
          <li key={module.id} className={styles.module}>
            <p className={styles.moduleTitle}>
              {moduleIndex + 1}. {module.title}
            </p>
            <p className={styles.moduleMeta}>
              {countOf(module.lessons.length, 'lesson')}
              {moduleDone ? ' · Completed' : ''}
            </p>
            <ul className={styles.lessons}>
              {module.lessons.map((lesson) => {
                const isCurrent = lesson.id === currentLessonId
                const state = isCurrent ? 'Current lesson' : done.has(lesson.id) ? 'Completed' : null
                return (
                  <li key={lesson.id} className={cx(styles.lesson, isCurrent && styles.lessonCurrent)}>
                    <Link
                      to={lessonHref(courseId, lesson)}
                      className={styles.lessonLink}
                      aria-current={isCurrent ? 'page' : undefined}
                    >
                      {lesson.title}
                    </Link>
                    <span className={styles.lessonMeta}>
                      {lessonKind(lesson)}
                      {state ? ` · ${state}` : ''}
                      {state === 'Completed' ? <Icon name="check" size={12} className={styles.doneIcon} /> : null}
                    </span>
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
