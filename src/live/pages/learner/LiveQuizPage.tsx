import { useEffect, useMemo, useRef, useState, type Dispatch, type MouseEvent, type ReactNode, type SetStateAction } from 'react'
import { useParams } from 'react-router'
import { FocusLayout } from '../../../components/layout/FocusLayout'
import { Banner, Button, useConfirm } from '../../../components/ui'
import { cx } from '../../../lib/cx'
import styles from './Quiz.module.css'
import { NotFound } from '../../../pages/NotFound'
import { toAppError } from '../../api'
import { ErrorBanner, LoadingBlock, ReloadFailed } from '../../components/States'
import { UnsavedChanges } from '../../components/UnsavedChanges'
import { getCourseDetail, myCompletedLessons, myEnrollmentFor, type CourseDetail, type Enrollment } from '../../data/learning'
import {
  getQuizForLesson,
  getQuizStatus,
  myUsedUpQuizzes,
  newSubmissionKey,
  submitAttempt,
  type AttemptResult,
  type LearnerQuiz,
  type QuizStatus,
} from '../../data/quizzes'
import { orderedLessons } from '../../learner-model'
import { inAttemptOrder } from '../../shuffle'
import { useSession } from '../../session-context'
import { useUnsavedChanges } from '../../unsaved-context'
import { useAction, useResource } from '../../useResource'
import { countOf } from '../../../lib/plural'
import { CourseNotFound } from './CourseNotFound'
import { CheckAnswers, QuizResult, QuizReview, QuizStart } from './QuizViews'

/*
 * Quiz at /learn/courses/:courseId/quizzes/:lessonId (Figma page 12, L3 to L8; docs/redesign/learner-and-sign-in.md):
 * what to expect, one question at a time, a page to check every answer, the result, and the review.
 * Answers are graded in the database (T10, D19); retakes follow the quiz's settings (D32, G5); answers are
 * reviewed only when the quiz allows it (G6, G7).
 * WP-5: attempts are limited, so the check page points out unanswered questions before an attempt is used, and
 * leaving with answers chosen asks first.
 */

export type QuizData = {
  detail: CourseDetail
  enrollment: Enrollment | null
  done: Set<string>
  /** Issue 68: the other lessons whose quiz has no attempts left. */
  usedUp: Set<string>
  quiz: LearnerQuiz
  status: QuizStatus
}

/** Nothing when the course can't be read; 'no quiz' when it can, but has no such quiz. */
async function loadQuiz(courseId: string, lessonId: string, userId: string): Promise<QuizData | 'no quiz' | null> {
  const [detail, enrollment, done, quiz] = await Promise.all([
    getCourseDetail(courseId),
    myEnrollmentFor(userId, courseId),
    myCompletedLessons(userId, [courseId]),
    getQuizForLesson(lessonId),
  ])
  if (!detail) return null
  if (!quiz) return 'no quiz'
  const finished = done.get(courseId) ?? new Set<string>()
  // Only the course's other quizzes matter here: this one's attempts are in its status.
  const otherQuiz = orderedLessons(detail.outline).some((l) => l.type === 'quiz' && l.id !== lessonId && !finished.has(l.id))
  const [status, usedUp] = await Promise.all([getQuizStatus(quiz.id), otherQuiz ? myUsedUpQuizzes(userId, courseId) : new Set<string>()])
  return { detail, enrollment, done: finished, usedUp, quiz, status }
}

export default function LiveQuizPage() {
  const { courseId = '', quizId: lessonId = '' } = useParams()
  const { me, userId } = useSession()
  const data = useResource(() => loadQuiz(courseId, lessonId, userId ?? ''), `${courseId}:${lessonId}:${userId}`, { keepOnReloadError: true })
  const user = { name: me.state === 'ready' && me.data ? me.data.fullName || me.data.email : '', roleLabel: 'Learner' }

  if (data.state === 'loading' || data.state === 'error') {
    return (
      <main id="main-content" style={{ maxWidth: 800, margin: 'var(--space-32) auto', padding: '0 var(--space-16)' }}>
        {data.state === 'loading' ? <LoadingBlock label="Loading quiz" shape="form" /> : <ErrorBanner error={data.error} onRetry={data.reload} />}
      </main>
    )
  }
  if (!data.data) return <CourseNotFound courseId={courseId} />
  if (data.data === 'no quiz') return <NotFound />
  return (
    <QuizAttempt
      key={lessonId}
      data={data.data}
      user={user}
      onFinished={data.reload}
      reloadFailed={data.reloadError ? <ReloadFailed error={data.reloadError} onRetry={data.reload} /> : null}
    />
  )
}

type FlowProps = { data: QuizData; user: { name: string; roleLabel: string }; onFinished: () => void; reloadFailed: ReactNode }

/** Issue 67: after a lost reply the database may already have the answers, and it counts the first ones it got (D19). */
function QuizAttempt(props: FlowProps) {
  const [lost, setLost] = useState<string[]>([])
  return (
    <UnsavedChanges
      title="Leave this quiz?"
      message={
        lost.length > 0
          ? "We couldn't confirm that your answers arrived. If you leave now, you can't send them again."
          : "Your answers aren't submitted. If you leave now, they're lost. Leaving doesn't use an attempt."
      }
      leaveLabel="Leave quiz"
      stayLabel="Stay"
    >
      <QuizFlow {...props} lost={lost} setLost={setLost} />
    </UnsavedChanges>
  )
}

type View = { kind: 'start' } | { kind: 'questions'; checking: boolean } | { kind: 'check' } | { kind: 'result'; result: AttemptResult | null } | { kind: 'review' }

function QuizFlow({
  data,
  user,
  onFinished,
  reloadFailed,
  lost,
  setLost,
}: FlowProps & {
  /** The answers of each submit of this attempt that got no reply. */
  lost: string[]
  setLost: Dispatch<SetStateAction<string[]>>
}) {
  const { detail, status } = data
  const lesson = orderedLessons(detail.outline).find((l) => l.id === data.quiz.lessonId)
  const finished = status.attemptsLeft === 0 || (status.passed && !data.quiz.retakeAfterPass)
  // Issue 70: the course was still open when this page was opened, so passing may be what finishes it.
  const [wasOpen] = useState(data.enrollment?.status === 'active')
  const [view, setView] = useState<View>(finished || status.attemptsUsed > 0 ? { kind: 'result', result: null } : { kind: 'start' })
  const [current, setCurrent] = useState(0)
  const [chosen, setChosen] = useState<Record<string, string[]>>({})
  const [key, setKey] = useState(newSubmissionKey)
  const quiz = useMemo(() => inAttemptOrder(data.quiz, key), [data.quiz, key])
  const total = quiz.questions.length
  const answers = Object.values(chosen).flat()
  const sent = [...answers].sort().join()
  const submit = useAction(async () => {
    try {
      return await submitAttempt(quiz.id, answers, key)
    } catch (caught) {
      if (['network', 'unknown'].includes(toAppError(caught).kind)) setLost((before) => [...before, sent])
      throw caught
    }
  })
  // The result is for answers sent earlier, and others were sent after them.
  const [firstCounted, setFirstCounted] = useState(false)
  const back = { label: 'course', to: `/courses/${detail.course.id}` }
  const archived = detail.course.status === 'archived'
  const { confirm, dialog } = useConfirm()
  const unanswered = quiz.questions.flatMap((q, i) => (chosen[q.id]?.length ? [] : [i]))
  const answering = view.kind === 'questions' || view.kind === 'check'
  useUnsavedChanges(answering && unanswered.length < total)

  // Each step replaces the page's content, so the reader is taken to its heading (not on the first load).
  const headingRef = useRef<HTMLHeadingElement>(null)
  const step = `${view.kind}:${view.kind === 'questions' ? current : ''}`
  const shownStep = useRef(step)
  useEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
    headingRef.current?.focus()
    window.scrollTo(0, 0)
  }, [step])

  // Issue 69: the second press of a double click was made on the step before, so it does nothing on this one. A mouse says
  // which press that is (`detail`); for touch, the same spot within half a second counts. The keyboard has no `detail`.
  const press = useRef({ at: 0, x: 0, y: 0, step: '' })
  const oncePerStep = (event: MouseEvent) => {
    if (event.detail === 0) return
    const last = press.current
    const near = event.timeStamp - last.at < 500 && Math.hypot(event.clientX - last.x, event.clientY - last.y) < 24
    const again = event.detail > 1 || (near && (event.nativeEvent as PointerEvent).pointerType !== 'mouse')
    if (again && last.step !== step) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    press.current = { at: event.timeStamp, x: event.clientX, y: event.clientY, step }
  }

  const frame = (children: ReactNode, progress?: { label: string; value?: number }) => (
    <FocusLayout back={back} eyebrow={lesson?.title} title={detail.course.title} titleLevel="h2" progress={progress} user={user}>
      <div className={styles.content} onClickCapture={oncePerStep}>
        {children}
      </div>
    </FocusLayout>
  )

  if (!data.enrollment) {
    return (
      <FocusLayout back={back} title={detail.course.title} user={user}>
        <Banner tone="info">
          {detail.course.enrollmentPolicy === 'assigned'
            ? 'Your organization assigns this course. Ask your organization admin to assign it to you to take its quizzes.'
            : 'Enroll in this course to take its quizzes.'}
        </Banner>
      </FocusLayout>
    )
  }

  if (archived && (answering || view.kind === 'start')) {
    return (
      <FocusLayout back={back} title={detail.course.title} user={user}>
        <Banner tone="info">This course is archived. Its quizzes can no longer be taken.</Banner>
      </FocusLayout>
    )
  }

  if (view.kind === 'review') return frame(<QuizReview quiz={data.quiz} headingRef={headingRef} onBack={() => setView({ kind: 'result', result: null })} />)

  if (view.kind === 'result') {
    const passed = status.passed || (view.result?.passed ?? false)
    return frame(
      <>
        {reloadFailed}
        {firstCounted ? <Banner tone="info">This result is for the first answers that reached us. Changes you made after that don't count.</Banner> : null}
        <QuizResult
          data={data}
          result={view.result}
          wasOpen={wasOpen}
          headingRef={headingRef}
          onReview={() => setView({ kind: 'review' })}
          onRetry={() => {
            setChosen({})
            setCurrent(0)
            setKey(newSubmissionKey())
            setLost([])
            setFirstCounted(false)
            setView({ kind: 'questions', checking: false })
          }}
        />
      </>,
      // A.8 (verification finding 3): "Quiz complete" is only on the result screen, and only once it is passed.
      // No percentage: beside the score it would read as a second one.
      passed ? { label: 'Quiz complete' } : undefined,
    )
  }

  if (view.kind === 'start') return frame(<QuizStart data={data} headingRef={headingRef} onStart={() => setView({ kind: 'questions', checking: false })} />)

  if (view.kind === 'check') {
    const open = (index: number) => {
      setCurrent(index)
      setView({ kind: 'questions', checking: true })
    }
    return frame(
      <>
        {dialog}
        <CheckAnswers
          quiz={quiz}
          chosen={chosen}
          attemptsLeft={status.attemptsLeft}
          headingRef={headingRef}
          busy={submit.busy}
          unconfirmed={lost.length > 0}
          problem={
            submit.error && !['network', 'unknown'].includes(submit.error.kind) ? (
              <Banner tone="danger">{submit.error.message} Your answers are kept; you can submit again.</Banner>
            ) : lost.length > 0 ? (
              // The key has each lost reply read out again.
              <Banner key={lost.length} tone="danger">
                We couldn't confirm that your answers arrived. Submit again to see your result. This doesn't use another attempt. If they did arrive, changes you make now don't count.
              </Banner>
            ) : null
          }
          onOpen={open}
          onBack={() => {
            setCurrent(total - 1)
            setView({ kind: 'questions', checking: false })
          }}
          onSubmit={async () => {
            if (unanswered.length > 0) {
              const ok = await confirm({
                title: `Submit with ${countOf(unanswered.length, 'unanswered question')}?`,
                message:
                  lost.length > 0
                    ? 'Unanswered questions count as wrong.'
                    : `Unanswered questions count as wrong, and submitting uses one of your attempts (${status.attemptsLeft} left).`,
                confirmLabel: 'Submit anyway',
                cancelLabel: 'Go to the question',
              })
              if (!ok) {
                open(unanswered[0])
                return
              }
            }
            const outcome = await submit.run()
            if (outcome.ok) {
              setLost([])
              setFirstCounted(outcome.value.replay && lost.some((list) => list !== sent))
              setView({ kind: 'result', result: outcome.value })
              onFinished()
            }
          }}
        />
      </>,
      { label: `${total - unanswered.length} of ${total} answered`, value: Math.round(((total - unanswered.length) / total) * 100) },
    )
  }

  const question = quiz.questions[current]
  const isLast = current === total - 1
  const selected = chosen[question.id] ?? []
  const toggle = (optionId: string) =>
    setChosen((value) => {
      const now = value[question.id] ?? []
      if (question.type === 'single') return { ...value, [question.id]: [optionId] }
      return { ...value, [question.id]: now.includes(optionId) ? now.filter((id) => id !== optionId) : [...now, optionId] }
    })
  const toCheck = () => setView({ kind: 'check' })

  return frame(
    <>
      <fieldset className={styles.fieldset} key={question.id}>
        <legend className={styles.legend}>
          <span className={styles.counter}>
            Question {current + 1} of {total}
          </span>
          <h1 className={styles.prompt} tabIndex={-1} ref={headingRef}>
            {question.prompt}
          </h1>
        </legend>
        <p className={styles.hint}>{question.type === 'single' ? 'Choose one answer.' : 'Choose every answer that is right.'}</p>
        <div className={styles.options}>
          {question.options.map((option) => {
            const isSelected = selected.includes(option.id)
            return (
              <label key={option.id} className={cx(styles.option, isSelected && styles.optionSelected)}>
                <input
                  type={question.type === 'single' ? 'radio' : 'checkbox'}
                  name={`question-${question.id}`}
                  className={styles.input}
                  checked={isSelected}
                  onChange={() => toggle(option.id)}
                />
                <span>{option.label}</span>
              </label>
            )
          })}
        </div>
      </fieldset>

      {view.checking ? (
        <div className={styles.actions}>
          <Button onClick={toCheck}>Back to your answers</Button>
        </div>
      ) : (
        <div className={styles.actionsApart}>
          <Button variant="secondary" onClick={() => (current === 0 ? setView({ kind: 'start' }) : setCurrent((n) => n - 1))}>
            Previous
          </Button>
          {isLast ? (
            <Button onClick={toCheck}>Check your answers</Button>
          ) : (
            <Button onClick={() => setCurrent((n) => n + 1)}>Next</Button>
          )}
        </div>
      )}
    </>,
    // A.8 (verification finding 3): while answering, the header counts questions.
    { label: `Question ${current + 1} of ${total}`, value: Math.round(((current + 1) / total) * 100) },
  )
}
