import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { Badge, Banner, Button, Select, TextArea, TextField, useConfirm, useTextPrompt } from '../../../components/ui'
import { rpc, type AppError } from '../../api'
import { ActionFeedback, Loaded, ReloadFailed } from '../../components/States'
import { courseQuestions, type AuthoringCourse, type AuthoringLesson, type QuestionTexts } from '../../data/authoring'
import { formatDate } from '../../learner-model'
import { useUnsavedChanges } from '../../unsaved-context'
import { useAction, useResource } from '../../useResource'
import styles from './Workspace.module.css'

/*
 * Corrections to a published course (P4, G4): typo, formatting or broken-link fixes only,
 * with a reason and an attestation that the meaning does not change. Another person approves
 * (organization courses: an Organization Admin; platform courses: a Platform Admin). Each
 * applied correction can be reverted with the same approval. Structure, quiz settings and
 * answer keys never change (P5): clone the course instead.
 */

type Target = 'course_title' | 'course_summary' | 'module_title' | 'lesson_title' | 'lesson_body' | 'quiz_question_prompt' | 'quiz_option_label' | 'question_explanation'
type Row = {
  id: string
  target: string
  target_id: string
  old_text: string
  new_text: string
  reason: string
  note: string
  status: 'pending' | 'applied' | 'declined' | 'withdrawn'
  reverts_id: string | null
  reverted_by_id: string | null
  proposed_by_name: string
  proposed_by_me: boolean
  proposed_at: string
  decided_by_name: string | null
  decline_reason: string | null
}

const TARGET_LABEL: Record<string, string> = {
  course_title: 'Course title',
  course_summary: 'Course summary',
  module_title: 'Module title',
  lesson_title: 'Lesson title',
  lesson_body: 'Lesson text',
  quiz_question_prompt: 'Quiz question',
  quiz_option_label: 'Quiz answer option',
  question_explanation: 'Answer explanation',
}
const STATUS_LABEL = { pending: 'Waiting for approval', applied: 'Applied', declined: 'Declined', withdrawn: 'Withdrawn' } as const
const REASON_LABEL: Record<string, string> = { typo: 'Typo', formatting: 'Formatting', broken_link: 'Broken link replaced' }
const STATUS_TONE = { pending: 'warning', applied: 'success', declined: 'neutral', withdrawn: 'neutral' } as const

/** The database's limits (0053). Summary, lesson text and explanation count as typed, the others without spaces around them. */
const LIMIT: Record<Target, number> = {
  course_title: 200,
  course_summary: 2000,
  module_title: 200,
  lesson_title: 200,
  lesson_body: 200_000,
  quiz_question_prompt: 2000,
  quiz_option_label: 500,
  question_explanation: 5000,
}
const AS_TYPED: Target[] = ['course_summary', 'lesson_body', 'question_explanation']

/** Issue 76: what the database would refuse, said while it is typed. */
function textProblem(target: Target, text: string): string | undefined {
  const trimmed = text.trim()
  if (!trimmed) return "Write the corrected text. A correction can't leave it empty."
  // The database counts characters, not the two halves of an emoji.
  const length = [...(AS_TYPED.includes(target) ? text : trimmed)].length
  if (target === 'course_title') return length < 2 || length > 200 ? 'Use 2 to 200 characters.' : undefined
  if (length <= LIMIT[target]) return undefined
  if (LIMIT[target] === 200) return 'Use at most 200 characters.'
  return `Use at most ${LIMIT[target].toLocaleString('en-GB')} characters. You have ${length.toLocaleString('en-GB')}.`
}

/** What can be corrected in one place: the course page, or a lesson with its module and its quiz questions (Q-P4-2). */
function targetsFor(course: AuthoringCourse, lesson: AuthoringLesson | null, questions: QuestionTexts[]): Array<{ value: Target; label: string; id: string; text: string; group?: string }> {
  if (!lesson)
    return [
      { value: 'course_title', label: 'Course title', id: course.id, text: course.title },
      { value: 'course_summary', label: 'Course summary', id: course.id, text: course.summary },
    ]
  const module = course.modules.find((m) => m.lessons.some((l) => l.id === lesson.id))
  return [
    ...(lesson.type !== 'quiz' ? [{ value: 'lesson_body' as const, label: `Lesson text: ${lesson.title}`, id: lesson.id, text: lesson.body }] : []),
    { value: 'lesson_title', label: `Lesson title: ${lesson.title}`, id: lesson.id, text: lesson.title },
    ...(module ? [{ value: 'module_title' as const, label: `Module: ${module.title}`, id: module.id, text: module.title }] : []),
    ...questions
      .filter((q) => q.quizId === lesson.quizId)
      .flatMap((q, index) => {
        const name = `Question ${index + 1}`
        const group = `${name}: ${q.prompt.length > 60 ? `${q.prompt.slice(0, 60)}…` : q.prompt}`
        return [
          { value: 'quiz_question_prompt' as const, label: `${name}: ${lesson.title}`, id: q.id, text: q.prompt, group },
          ...q.options.map((o, i) => ({ value: 'quiz_option_label' as const, label: `${name}, answer ${String.fromCharCode(65 + i)}: ${lesson.title}`, id: o.id, text: o.label, group })),
          // An explanation is stored under its question.
          { value: 'question_explanation' as const, label: `${name}, explanation: ${lesson.title}`, id: q.id, text: q.explanation, group },
        ]
      }),
  ]
}

/** What an action did, below its buttons (issue 77). It takes the focus when the button that was pressed is gone. */
function Outcome({ error, message, shown }: { error: AppError | null; message: string | null; /** Changes when the buttons above do. */ shown: unknown }) {
  const result = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (message && (document.activeElement === document.body || document.activeElement === null)) result.current?.focus()
  }, [message, shown])
  return (
    <div ref={result} tabIndex={-1} className={styles.result}>
      <ActionFeedback error={error} success={message} />
    </div>
  )
}

export function CorrectionsPanel({
  course,
  lesson: opened,
  isStaff,
  canDecide,
  canPropose,
  onApplied,
}: {
  course: AuthoringCourse
  /** The lesson that was open in the course: a correction starts there. */
  lesson: AuthoringLesson | null
  /** Only the course staff read, and so correct, explanations (G8). */
  isStaff: boolean
  canDecide: boolean
  canPropose: boolean
  /** A correction or a revert changed the course, so it is read again. */
  onApplied: () => void
}) {
  const [lessonId, setLessonId] = useState(opened?.id ?? '')
  const lesson = course.modules.flatMap((m) => m.lessons).find((l) => l.id === lessonId) ?? null
  const list = useResource(() => rpc<Row[]>('course_corrections', { p_course: course.id }), course.id, { keepOnReloadError: true })
  const hasQuiz = course.modules.some((m) => m.lessons.some((l) => l.quizId))
  const questions = useResource(() => (hasQuiz ? courseQuestions(course.id) : Promise.resolve([])), `${course.id}:${hasQuiz}`, { keepOnReloadError: true })
  const questionTexts = questions.data ?? []
  const targets = targetsFor(course, lesson, questionTexts).filter((t) => t.value !== 'question_explanation' || (isStaff && t.text !== ''))
  // Issue 78: a row carries the name its text has in the form.
  const names = new Map([null, ...course.modules.flatMap((m) => m.lessons)].flatMap((l) => targetsFor(course, l, questionTexts)).map((t) => [`${t.value}:${t.id}`, t.label]))
  const [targetIndex, setTargetIndex] = useState(0)
  const target = targets[Math.min(targetIndex, targets.length - 1)]
  const [text, setText] = useState(target.text)
  const [startedFrom, setStartedFrom] = useState(target.text)
  const [reason, setReason] = useState('typo')
  const [attest, setAttest] = useState(false)
  const [note, setNote] = useState('')
  const [writing, setWriting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [proposed, setProposed] = useState<string | null>(null)
  const { ask, dialog: declineDialog } = useTextPrompt()
  const { confirm, dialog: confirmDialog } = useConfirm()
  // Text already sent as a proposal stays in the box but is not unsaved work.
  const mayReplaceText = async () =>
    !textEdited ||
    (await confirm({
      title: 'Discard this correction?',
      message: "The corrected text hasn't been proposed. Choosing something else to correct replaces it.",
      confirmLabel: 'Discard text',
      cancelLabel: 'Keep editing',
    }))
  // An approval can change the text that is being corrected. Only words typed here outlive that; otherwise the box
  // follows, or proposing it would undo the approval. Adjusted during render, as React recommends for state that follows a prop.
  if (target.text !== startedFrom) {
    setStartedFrom(target.text)
    if (text === startedFrom || text === proposed) setText(target.text)
  }
  const textEdited = text !== target.text && text !== proposed
  useUnsavedChanges(canPropose && (textEdited || note.trim() !== ''))
  // Where the last action started: the ID of a correction, or the form.
  const [place, setPlace] = useState('form')
  const act = useAction(async (from: string, work: () => Promise<unknown>, done: string) => {
    setPlace(from)
    setMessage(null)
    await work()
    setMessage(done)
    list.reload()
  })
  const approve = async (id: string) => {
    const done = await act.run(id, () => rpc('decide_course_correction', { p_correction: id, p_approve: true }), 'Correction applied.')
    if (!done.ok) return
    onApplied()
    questions.reload()
  }
  // From "Review corrections" (#corrections): bring the corrections into view. Once only.
  const { hash } = useLocation()
  const arrived = useRef(false)
  const ready = list.state === 'ready'
  useEffect(() => {
    if (!ready || arrived.current || hash !== '#corrections') return
    arrived.current = true
    const heading = document.getElementById('corrections')
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView({ block: 'center' })
  }, [ready, hash])
  const reloadError = list.state === 'ready' ? (list.reloadError ?? (questions.state === 'ready' ? questions.reloadError : undefined)) : undefined
  const outcome = (of: string) => (place === of ? { error: act.error, message } : { error: null, message: null })
  const openForm = (now: boolean) => {
    setMessage(null)
    act.clearError()
    setWriting(now)
  }
  const problem = text === target.text ? undefined : textProblem(target.value, text)
  const waiting = list.state === 'ready' && list.data.some((row) => row.status === 'pending' && row.target === target.value && row.target_id === target.id)

  return (
    <section aria-label="Corrections" className={styles.panel}>
      {declineDialog}
      {confirmDialog}
      <h2 id="corrections" tabIndex={-1} className={styles.panelTitle}>
        Corrections
      </h2>
      <p className={styles.panelText}>Fix a typo, formatting or a broken link. Another person checks it before learners see it.</p>
      {reloadError ? (
        <ReloadFailed
          error={reloadError}
          onRetry={() => {
            list.reload()
            questions.reload()
          }}
        />
      ) : null}

      <Loaded resource={list} label="Loading corrections" loading="table">
        {(rows) =>
          rows.length === 0 ? (
            <p className={styles.quiet}>No corrections yet.</p>
          ) : (
            <ul className={styles.corrections}>
              {rows
                .slice()
                .reverse()
                .map((row) => (
                  <li key={row.id}>
                    <p className={styles.correctionTop}>
                      <strong>
                        {row.reverts_id ? 'Revert: ' : ''}
                        {names.get(`${row.target}:${row.target_id}`) ?? TARGET_LABEL[row.target] ?? row.target}
                      </strong>
                      <Badge tone={STATUS_TONE[row.status]}>{row.reverted_by_id ? 'Reverted' : STATUS_LABEL[row.status]}</Badge>
                    </p>
                    <p className={styles.quiet}>
                      {REASON_LABEL[row.reason] ?? row.reason.replace('_', ' ')}. Proposed by {row.proposed_by_name} on {formatDate(row.proposed_at)}.
                      {row.decided_by_name && row.status !== 'withdrawn' ? ` Decided by ${row.decided_by_name}.` : ''}
                      {row.decline_reason ? ` Reason: ${row.decline_reason}` : ''}
                    </p>
                    {row.note ? <p className={styles.quiet}>Note: {row.note}</p> : null}
                    {/* A decision needs both texts, so a waiting correction shows them at once. */}
                    <details className={styles.change} open={row.status === 'pending'}>
                      <summary>See the change</summary>
                      <div className={styles.diff}>
                        <del>{row.old_text || '(empty)'}</del>
                        <ins>{row.new_text || '(empty)'}</ins>
                      </div>
                    </details>
                    <div className={styles.row}>
                      {row.status === 'pending' && canDecide && !row.proposed_by_me ? (
                        <>
                          <Button size="sm" onClick={() => void approve(row.id)}>
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="neutral"
                            onClick={async () => {
                              const why = await ask({ title: 'Decline this correction?', label: 'Reason for declining', confirmLabel: 'Decline correction', maxLength: 1000 })
                              if (why)
                                void act.run(row.id, () => rpc('decide_course_correction', { p_correction: row.id, p_approve: false, p_reason: why }), 'Correction declined.')
                            }}
                          >
                            Decline
                          </Button>
                        </>
                      ) : null}
                      {row.status === 'pending' && row.proposed_by_me ? (
                        <Button size="sm" variant="text" onClick={() => act.run(row.id, () => rpc('withdraw_course_correction', { p_correction: row.id }), 'Correction withdrawn.')}>
                          Withdraw
                        </Button>
                      ) : null}
                      {row.status === 'applied' && !row.reverted_by_id && canPropose ? (
                        <Button size="sm" variant="text" onClick={() => act.run(row.id, () => rpc('propose_correction_revert', { p_correction: row.id }), 'Revert proposed.')}>
                          Propose revert
                        </Button>
                      ) : null}
                    </div>
                    <Outcome {...outcome(row.id)} shown={rows} />
                  </li>
                ))}
            </ul>
          )
        }
      </Loaded>
      {canPropose && !writing ? (
        <div>
          <Button variant="secondary" size="sm" onClick={() => openForm(true)}>
            Suggest a correction
          </Button>
        </div>
      ) : null}
      {canPropose && writing ? (
        <form
          aria-label="New correction"
          className={styles.stack}
          onSubmit={async (event) => {
            event.preventDefault()
            const done = await act.run(
              'form',
              () =>
                rpc('propose_course_correction', {
                  p_target: target.value,
                  p_target_id: target.id,
                  p_new_text: text,
                  p_reason: reason,
                  p_attest: attest,
                  p_note: note,
                }),
              'Correction proposed. Another person must approve it.',
            )
            if (done.ok) {
              setProposed(text)
              setAttest(false)
              setNote('')
              setWriting(false)
            }
          }}
        >
          <Select
            id="correction-where"
            label="Where"
            autoFocus
            value={lessonId}
            onChange={async (e) => {
              const id = e.target.value
              if (!(await mayReplaceText())) return
              const next = course.modules.flatMap((m) => m.lessons).find((l) => l.id === id) ?? null
              setLessonId(id)
              setTargetIndex(0)
              setText(targetsFor(course, next, questionTexts)[0].text)
            }}
            options={[{ value: '', label: 'The course page' }, ...course.modules.flatMap((m, index) => m.lessons.map((l) => ({ value: l.id, label: `${index + 1}. ${m.title}: ${l.title}` })))]}
          />
          <Select
            id="correction-target"
            label="What to correct"
            hint={lesson?.type === 'quiz' && !isStaff ? 'Only the course staff can correct explanations.' : undefined}
            error={waiting ? 'A correction of this text is already waiting for approval.' : undefined}
            value={String(targetIndex)}
            onChange={async (e) => {
              const index = Number(e.target.value)
              if (!(await mayReplaceText())) return
              setTargetIndex(index)
              setText(targets[index].text)
            }}
            options={targets.map((t, index) => ({ value: String(index), label: t.label, group: t.group }))}
          />
          {lesson?.type === 'quiz' && questions.state === 'error' ? (
            <Banner
              tone="warning"
              action={
                <Button variant="secondary" size="sm" onClick={questions.reload}>
                  Try again
                </Button>
              }
            >
              We couldn't load the quiz questions just now. You can still correct the titles.
            </Banner>
          ) : null}
          <TextArea id="correction-text" label="Corrected text" rows={target.value === 'lesson_body' ? 10 : 3} value={text} error={problem} onChange={(e) => setText(e.target.value)} />
          <Select
            id="correction-reason"
            label="Reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            options={[
              { value: 'typo', label: 'Typo' },
              { value: 'formatting', label: 'Formatting' },
              { value: 'broken_link', label: 'Broken link replaced' },
            ]}
          />
          <TextField id="correction-note" label="Note"
            optional value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          <label className={styles.check}>
            <input type="checkbox" checked={attest} onChange={(e) => setAttest(e.target.checked)} />
            <span>I confirm this correction does not change the meaning.</span>
          </label>
          <div className={styles.row}>
            <Button type="submit" size="sm" disabled={!attest || text === target.text || problem !== undefined || waiting} loading={act.busy}>
              Propose correction
            </Button>
            <Button
              variant="text"
              size="sm"
              onClick={async () => {
                if (!(await mayReplaceText())) return
                setText(target.text)
                setNote('')
                openForm(false)
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      <Outcome {...outcome('form')} shown={writing} />
    </section>
  )
}
