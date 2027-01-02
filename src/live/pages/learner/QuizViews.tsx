import { useState, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router'
import { Badge, Button, ButtonLink, Icon } from '../../../components/ui'
import { cx } from '../../../lib/cx'
import { countOf } from '../../../lib/plural'
import { ErrorBanner, LoadingBlock } from '../../components/States'
import { getQuizReview, type AttemptResult, type LearnerQuiz } from '../../data/quizzes'
import { lessonKind, lessonHref, orderedLessons, unfinishedElsewhere } from '../../learner-model'
import { useSession } from '../../session-context'
import { inAttemptOrder } from '../../shuffle'
import { useResource } from '../../useResource'
import { AttemptsHelp } from './AttemptsHelp'
import type { QuizData } from './LiveQuizPage'
import styles from './Quiz.module.css'

/* The quiz's steps around the questions (Figma page 12, L3 and L5 to L8). Each takes focus on its heading. */

type Heading = { headingRef: RefObject<HTMLHeadingElement | null> }

/** When the correct answers can be seen, in one sentence (G6, G7). */
function revealSentence(quiz: LearnerQuiz): string {
  if (quiz.revealPolicy === 'never') return 'The correct answers are not shown for this quiz.'
  return quiz.retakeAfterPass
    ? 'You see the correct answers once you use your last attempt.'
    : 'You see the correct answers once you pass or use your last attempt.'
}

export function QuizStart({ data, headingRef, onStart }: Heading & { data: QuizData; onStart: () => void }) {
  const { quiz, status, detail } = data
  const index = detail.outline.findIndex((m) => m.lessons.some((l) => l.id === quiz.lessonId))
  const lesson = detail.outline[index]?.lessons.find((l) => l.id === quiz.lessonId)
  return (
    <>
      <div>
        <h1 className={styles.heading} tabIndex={-1} ref={headingRef}>
          {lesson?.title ?? 'Quiz'}
        </h1>
        {index >= 0 ? (
          <p className={styles.lead}>
            Module {index + 1} · {detail.outline[index].title}
          </p>
        ) : null}
      </div>
      <dl className={styles.terms}>
        <div>
          <dt>Questions</dt>
          <dd>{quiz.questions.length}</dd>
        </div>
        <div>
          <dt>To pass</dt>
          <dd>{quiz.passMark}%</dd>
        </div>
        <div>
          <dt>Attempts left</dt>
          <dd>
            {status.attemptsLeft} of {quiz.maxAttempts}
          </dd>
        </div>
      </dl>
      <ul className={styles.points}>
        {[
          'You can go back and change any answer until you submit.',
          "Leaving before you submit doesn't use an attempt, but your answers are not kept.",
          revealSentence(quiz),
        ].map((text) => (
          <li key={text}>
            <Icon name="check" size={18} strokeWidth={2.5} />
            {text}
          </li>
        ))}
      </ul>
      <div className={styles.actions}>
        <Button onClick={onStart}>Start quiz</Button>
      </div>
    </>
  )
}

export function CheckAnswers({
  quiz,
  chosen,
  attemptsLeft,
  busy,
  unconfirmed,
  problem,
  headingRef,
  onOpen,
  onBack,
  onSubmit,
}: Heading & {
  quiz: LearnerQuiz
  chosen: Record<string, string[]>
  attemptsLeft: number
  busy: boolean
  /** An earlier submit got no reply, so the answers may have arrived and the attempt may be used. */
  unconfirmed: boolean
  /** Why submitting didn't work, directly above its button. */
  problem: ReactNode
  onOpen: (index: number) => void
  onBack: () => void
  onSubmit: () => void
}) {
  const missing = quiz.questions.filter((q) => !chosen[q.id]?.length).length
  return (
    <>
      <div>
        <h1 className={styles.heading} tabIndex={-1} ref={headingRef}>
          Check your answers
        </h1>
        <p className={styles.lead}>
          {unconfirmed ? '' : "You haven't submitted yet. "}
          {missing > 0 ? `${countOf(missing, 'question')} ${missing === 1 ? 'has' : 'have'} no answer, and would count as wrong.` : 'Every question has an answer.'}
        </p>
      </div>
      <ol className={styles.answers}>
        {quiz.questions.map((question, index) => {
          const labels = question.options.filter((o) => chosen[question.id]?.includes(o.id)).map((o) => o.label)
          return (
            <li key={question.id} className={cx(labels.length === 0 && styles.answerMissing)}>
              <span className={styles.answerNumber} aria-hidden="true">
                {index + 1}
              </span>
              <div className={styles.answerText}>
                <p className={styles.answerPrompt}>{question.prompt}</p>
                {labels.length === 0 ? (
                  <p className={styles.notAnswered}>
                    <Icon name="alert" size={16} /> Not answered
                  </p>
                ) : (
                  labels.map((label) => (
                    <p key={label} className={styles.answerChosen}>
                      {label}
                    </p>
                  ))
                )}
              </div>
              <Button variant="text" size="sm" onClick={() => onOpen(index)}>
                {labels.length === 0 ? 'Answer' : 'Change'}
                <span className="visually-hidden"> question {index + 1}</span>
              </Button>
            </li>
          )
        })}
      </ol>
      <div className={styles.submit}>
        <p>
          {unconfirmed ? '' : attemptsLeft === 1 ? 'Submitting uses your last attempt. ' : `Submitting uses 1 of your ${countOf(attemptsLeft, 'attempt')}. `}
          You can't change your answers afterwards.
        </p>
        {problem}
        <div className={styles.actions}>
          <Button loading={busy} onClick={onSubmit}>
            Submit answers
          </Button>
          <Button variant="secondary" onClick={onBack}>
            Back to the questions
          </Button>
        </div>
      </div>
    </>
  )
}

export function QuizResult({
  data,
  result,
  wasOpen,
  headingRef,
  onReview,
  onRetry,
}: Heading & { data: QuizData; result: AttemptResult | null; wasOpen: boolean; onReview: () => void; onRetry: () => void }) {
  const { detail, quiz, status } = data
  const courseId = detail.course.id
  const lessons = orderedLessons(detail.outline)
  const index = lessons.findIndex((l) => l.id === quiz.lessonId)
  const next = index >= 0 && index < lessons.length - 1 ? lessons[index + 1] : null
  const archived = detail.course.status === 'archived'
  const score = result?.score ?? status.bestScore ?? 0
  const passed = result?.passed ?? status.passed
  // Right after an attempt the result is newer than the status, which reloads in the background.
  const waiting = result !== null && status.attemptsUsed < result.attemptNumber
  const passedEver = status.passed || passed
  const attemptsLeft = result ? Math.min(status.attemptsLeft, quiz.maxAttempts - result.attemptNumber) : status.attemptsLeft
  const canRetake = !archived && attemptsLeft > 0 && (!passedEver || quiz.retakeAfterPass)
  // After the last lesson: what is still unfinished, or else the completion page.
  const open = archived ? null : unfinishedElsewhere(detail.outline, data.done, quiz.lessonId, data.usedUp)
  // Issue 68: a quiz with no attempts left is passed over; when nothing else is open, the course can't be finished.
  const blocked = archived || open ? null : unfinishedElsewhere(detail.outline, data.done, quiz.lessonId)
  const onward = next && (archived || !data.usedUp.has(next.id)) ? next : null
  const unfinished = onward ? null : open
  const finishedNow = wasOpen && passedEver && !archived && !open && !blocked
  const module = detail.outline.find((m) => m.lessons.some((l) => l.id === quiz.lessonId))
  const again = passedEver ? [] : (module?.lessons.filter((l) => l.type !== 'quiz') ?? [])
  const scored = result ? `You scored ${score}%.` : status.attemptsUsed > 1 ? `Your best score from ${countOf(status.attemptsUsed, 'attempt')} is ${score}%.` : `You scored ${score}%.`

  return (
    <>
      <div>
        <span className={cx(styles.mark, !passed && styles.markNot)} aria-hidden="true">
          <Icon name={passed ? 'check' : 'info'} size={26} />
        </span>
        <h1 className={styles.heading} tabIndex={-1} ref={headingRef}>
          {passed ? 'You passed' : passedEver ? 'Not passed this time' : canRetake ? 'Not passed yet' : 'Not passed'}
        </h1>
        <p className={styles.message}>
          {scored} {passed ? `You needed ${quiz.passMark}%.` : `You need ${quiz.passMark}% to pass.`}{' '}
          {passed
            ? blocked
              ? `This course isn't complete yet. You have no attempts left for ${blocked.title}.`
              : unfinished
                ? 'You still have other lessons to finish in this course.'
                : finishedNow && next
                  ? 'You have now finished every lesson in this course.'
                  : next || archived
                    ? null
                    : 'That was the last lesson of the course.'
            : passedEver
              ? 'You passed this quiz earlier, so it still counts as completed.'
              : canRetake
                ? `You have ${countOf(attemptsLeft, 'attempt')} left.`
                : archived
                  ? 'This course is archived, so its quizzes can no longer be taken.'
                  : <>You have used all your attempts. <AttemptsHelp source={data.enrollment?.source} /></>}
        </p>
      </div>

      <div className={styles.scale} aria-hidden="true">
        <div className={styles.track}>
          <div className={cx(styles.fill, !passed && styles.fillNot)} style={{ width: `${score}%` }} />
          <span className={styles.passLine} style={{ left: `${quiz.passMark}%` }} />
        </div>
        <span className={styles.passLabel} style={{ left: `clamp(48px, ${quiz.passMark}%, calc(100% - 48px))` }}>
          Pass mark {quiz.passMark}%
        </span>
      </div>

      <div className={styles.actions}>
        {passedEver && blocked ? (
          <ButtonLink to={`/courses/${courseId}`}>Back to course</ButtonLink>
        ) : passedEver ? (
          <ButtonLink to={!finishedNow && (onward || unfinished) ? lessonHref(courseId, (onward ?? unfinished)!) : `/learn/courses/${courseId}/complete`}>
            {finishedNow ? 'Finish course' : onward ? 'Next lesson' : unfinished ? `Continue with ${unfinished.title}` : 'Finish course'}
          </ButtonLink>
        ) : null}
        {canRetake ? (
          <Button variant={passedEver ? 'secondary' : 'primary'} onClick={onRetry}>
            Try again
          </Button>
        ) : null}
        {status.answersRevealed ? (
          <Button variant="secondary" onClick={onReview}>
            Review answers
          </Button>
        ) : null}
        {passedEver ? null : (
          <ButtonLink variant="secondary" to={`/courses/${courseId}`}>
            Back to course
          </ButtonLink>
        )}
      </div>

      {again.length > 0 ? (
        <section aria-labelledby="again-heading">
          <h2 className={styles.subheading} id="again-heading">
            {canRetake ? 'Worth another look first' : 'Lessons this quiz was about'}
          </h2>
          <ul className={styles.lessons}>
            {again.map((lesson) => (
              <li key={lesson.id}>
                <Icon name={lesson.type === 'video' ? 'video' : 'reading'} size={18} />
                <Link to={lessonHref(courseId, lesson)}>{lesson.title}</Link>
                <span>{lessonKind(lesson)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {status.answersRevealed || waiting ? null : <p className={styles.note}>{revealSentence(quiz)}</p>}
    </>
  )
}

export function QuizReview({ quiz, headingRef, onBack }: Heading & { quiz: LearnerQuiz; onBack: () => void }) {
  const { userId } = useSession()
  const review = useResource(() => getQuizReview(quiz.id, userId ?? ''), `${quiz.id}:${userId}`)
  const [onlyWrong, setOnlyWrong] = useState(false)
  const rows = review.state === 'ready' ? new Map(review.data.rows.map((row) => [row.optionId, row])) : new Map<string, never>()
  // The answers stand where they stood when the learner answered.
  const shown = review.state === 'ready' && review.data.key ? inAttemptOrder(quiz, review.data.key) : quiz
  const questions = shown.questions.map((question, index) => {
    const options = question.options.map((option) => ({ ...option, chosen: rows.get(option.id)?.selected ?? false, right: rows.get(option.id)?.isCorrect ?? false }))
    return {
      ...question,
      number: index + 1,
      options,
      answered: options.some((o) => o.chosen),
      // The database's own rule: every right answer chosen, and nothing else.
      right: options.every((o) => o.chosen === o.right),
      explanation: review.state === 'ready' ? review.data.rows.find((row) => row.questionId === question.id && row.explanation)?.explanation : null,
    }
  })
  const wrong = questions.filter((q) => !q.right)

  return (
    <>
      <div>
        <h1 className={styles.heading} tabIndex={-1} ref={headingRef}>
          Review your answers
        </h1>
        {review.state === 'ready' ? (
          <p className={styles.lead}>
            {questions.length - wrong.length} of {questions.length} correct in your best attempt.
          </p>
        ) : null}
      </div>
      {review.state === 'loading' ? <LoadingBlock label="Loading your answers" shape="form" /> : null}
      {review.state === 'error' ? <ErrorBanner error={review.error} onRetry={review.reload} /> : null}
      {review.state === 'ready' ? (
        <>
          {wrong.length > 0 && wrong.length < questions.length ? (
            <div className={styles.filters} role="group" aria-label="Show">
              <button type="button" aria-pressed={!onlyWrong} onClick={() => setOnlyWrong(false)}>
                All {questions.length}
              </button>
              <button type="button" aria-pressed={onlyWrong} onClick={() => setOnlyWrong(true)}>
                {wrong.length} to look at
              </button>
            </div>
          ) : null}
          <ol className={styles.reviewList}>
            {(onlyWrong ? wrong : questions).map((question) => (
              <li key={question.id} className={styles.reviewCard}>
                <div className={styles.reviewHead}>
                  <span className={styles.counter}>Question {question.number}</span>
                  <Badge tone={question.right ? 'success' : 'danger'}>{question.right ? 'Correct' : question.answered ? 'Incorrect' : 'Not answered'}</Badge>
                </div>
                <h2 className={styles.subheading}>{question.prompt}</h2>
                <ul className={styles.reviewOptions}>
                  {question.options.map((option) => {
                    const note = option.chosen ? (option.right ? 'Your answer, correct' : 'Your answer') : option.right ? 'Correct answer' : null
                    return (
                      <li key={option.id} className={cx(option.right && styles.right, option.chosen && styles.chosen, option.chosen && !option.right && styles.wrong)}>
                        <span className={styles.reviewIcon}>{note ? <Icon name={option.right ? 'check' : 'close'} size={18} strokeWidth={2.5} /> : null}</span>
                        <span className={styles.reviewText}>{option.label}</span>
                        {note ? <span className={styles.reviewNote}>{note}</span> : null}
                      </li>
                    )
                  })}
                </ul>
                {question.explanation ? (
                  <div className={styles.why}>
                    <p>Why</p>
                    <p>{question.explanation}</p>
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        </>
      ) : null}
      <div className={styles.actions}>
        <Button variant="secondary" onClick={onBack}>
          Back to result
        </Button>
      </div>
    </>
  )
}
