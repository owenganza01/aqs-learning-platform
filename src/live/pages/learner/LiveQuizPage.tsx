import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useParams } from 'react-router'
import { FocusLayout } from '../../../components/layout/FocusLayout'
import { Banner, Button, useConfirm } from '../../../components/ui'
import { cx } from '../../../lib/cx'
import styles from './Quiz.module.css'
import { NotFound } from '../../../pages/NotFound'
import { ErrorBanner, LoadingBlock, ReloadFailed } from '../../components/States'
import { UnsavedChanges } from '../../components/UnsavedChanges'
import { getCourseDetail, myCompletedLessons, myEnrollmentFor, type CourseDetail, type Enrollment } from '../../data/learning'
import {
  getQuizForLesson,
  getQuizStatus,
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
  quiz: LearnerQuiz
  status: QuizStatus
}

async function loadQuiz(courseId: string, lessonId: string, userId: string): Promise<QuizData | null> {
  const [detail, enrollment, done, quiz] = await Promise.all([
    getCourseDetail(courseId),
    myEnrollmentFor(userId, courseId),
    myCompletedLessons(userId, [courseId]),
    getQuizForLesson(lessonId),
  ])
  if (!detail || !quiz) return null
  const status = await getQuizStatus(quiz.id)
  return { detail, enrollment, done: done.get(courseId) ?? new Set(), quiz, status }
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
  if (!data.data) return <NotFound />
  return (
    <UnsavedChanges
      key={lessonId}
      title="Leave this quiz?"
      message="Your answers aren't submitted. If you leave now, they're lost. Leaving doesn't use an attempt."
      leaveLabel="Leave quiz"
      stayLabel="Stay"
    >
      <QuizFlow
        data={data.data}
        user={user}
        onFinished={data.reload}
        reloadFailed={data.reloadError ? <ReloadFailed error={data.reloadError} onRetry={data.reload} /> : null}
      />
    </UnsavedChanges>
  )
}

type View = { kind: 'start' } | { kind: 'questions'; checking: boolean } | { kind: 'check' } | { kind: 'result'; result: AttemptResult | null } | { kind: 'review' }

function QuizFlow({
  data,
  user,
  onFinished,
  reloadFailed,
}: {
  data: QuizData
  user: { name: string; roleLabel: string }
  onFinished: () => void
  reloadFailed: ReactNode
}) {
  const { detail, status } = data
  const lesson = orderedLessons(detail.outline).find((l) => l.id === data.quiz.lessonId)
  const finished = status.attemptsLeft === 0 || (status.passed && !data.quiz.retakeAfterPass)
  const [view, setView] = useState<View>(finished || status.attemptsUsed > 0 ? { kind: 'result', result: null } : { kind: 'start' })
  const [current, setCurrent] = useState(0)
  const [chosen, setChosen] = useState<Record<string, string[]>>({})
  const [key, setKey] = useState(newSubmissionKey)
  const quiz = useMemo(() => inAttemptOrder(data.quiz, key), [data.quiz, key])
  const total = quiz.questions.length
  const submit = useAction(() => submitAttempt(quiz.id, Object.values(chosen).flat(), key))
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

  const frame = (children: ReactNode, progress?: { label: string; value?: number }) => (
    <FocusLayout back={back} eyebrow={lesson?.title} title={detail.course.title} titleLevel="h2" progress={progress} user={user}>
      <div className={styles.content}>{children}</div>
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
        <QuizResult
          data={data}
          result={view.result}
          headingRef={headingRef}
          onReview={() => setView({ kind: 'review' })}
          onRetry={() => {
            setChosen({})
            setCurrent(0)
            setKey(newSubmissionKey())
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
        {submit.error ? <Banner tone="danger">{submit.error.message} Your answers are kept; you can submit again.</Banner> : null}
        <CheckAnswers
          quiz={quiz}
          chosen={chosen}
          attemptsLeft={status.attemptsLeft}
          headingRef={headingRef}
          busy={submit.busy}
          onOpen={open}
          onBack={() => {
            setCurrent(total - 1)
            setView({ kind: 'questions', checking: false })
          }}
          onSubmit={async () => {
            if (unanswered.length > 0) {
              const ok = await confirm({
                title: `Submit with ${countOf(unanswered.length, 'unanswered question')}?`,
                message: `Unanswered questions count as wrong, and submitting uses one of your attempts (${status.attemptsLeft} left).`,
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
