import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ActionMenu, Button, FormDialog, Icon, Select, TextArea, TextField, highImpact, useConfirm } from '../../../components/ui'
import { cx } from '../../../lib/cx'
import { countOf } from '../../../lib/plural'
import { FocusOnOpen } from '../../components/FocusOnOpen'
import { useSaveable } from '../../components/SaveBar/save-context'
import { ActionFeedback, ErrorBanner, LoadingBlock, ReloadFailed } from '../../components/States'
import { getBuilderQuiz, quizAuthoring, type BuilderQuestion, type BuilderQuiz } from '../../data/authoring'
import { newProgress, type OptionDraft } from '../../data/quiz-save'
import { useUnsavedChanges } from '../../unsaved-context'
import { useDraft } from '../../useDraft'
import { useAction, useResource } from '../../useResource'
import styles from './Workspace.module.css'

/*
 * The quiz of a lesson, edited where the lesson is (Figma page 12, J2). Its rules are one sentence with a
 * button to change them: pass mark (L6, 70% at first), attempts (D32, 3 at first), retakes after passing (G5)
 * and when answers are shown (G6, G7). Questions are one-line cards; one is open at a time, and what was typed
 * in the others is kept and counted in the save bar. Explanations are for course staff until answers are
 * revealed (G8). The database checks every question when the course is proposed (0009).
 */

const LETTERS = 'ABCDEFGHIJ'
/** The database needs some text for a question; authors see an empty field until they write theirs. */
const UNWRITTEN = 'New question'
const DEFAULT_RULES: Rules = { passMark: 70, maxAttempts: 3, retakeAfterPass: false, revealPolicy: 'after_final_attempt' }
const emptyOption = (): OptionDraft => ({ id: null, label: '', isCorrect: false })

type Rules = Pick<BuilderQuiz, 'passMark' | 'maxAttempts' | 'retakeAfterPass' | 'revealPolicy'>
type QuestionDraft = { prompt: string; type: BuilderQuestion['type']; explanation: string; options: OptionDraft[] }

const rulesText = (r: Rules) =>
  [
    `Pass mark ${r.passMark}%.`,
    `${countOf(r.maxAttempts, 'attempt')}.`,
    r.revealPolicy === 'never' ? 'Correct answers are never shown.' : 'Correct answers are shown after the last attempt, or after a pass.',
    r.retakeAfterPass ? 'Learners may take it again after passing.' : '',
  ]
    .filter(Boolean)
    .join(' ')

/** What a question still needs, and whether it can be saved as it is. `keysHidden`: whether an answer is marked correct is not known. */
function questionProblem({ prompt, type, options }: QuestionDraft, keysHidden = false): { text: string; blocks: boolean } | null {
  const correct = options.filter((o) => o.isCorrect).length
  if (!prompt.trim()) return { text: 'Write the question.', blocks: true }
  if (options.some((o) => !o.label.trim())) return { text: 'Write every answer, or remove the empty ones.', blocks: true }
  if (new Set(options.map((o) => o.label.trim())).size < options.length) return { text: 'Two answers are the same. Change one of them, or remove it.', blocks: true }
  if (options.length < 2) return { text: 'Add at least two answers.', blocks: false }
  if (keysHidden) return null
  if (type === 'single' && correct !== 1) return { text: 'Mark exactly one correct answer.', blocks: false }
  if (type === 'multiple' && correct < 1) return { text: 'Mark at least one correct answer.', blocks: false }
  return null
}

const draftOf = (question: BuilderQuestion, editable: boolean): QuestionDraft => {
  const unwritten = editable && question.prompt === UNWRITTEN && question.options.length === 0
  return {
    prompt: unwritten ? '' : question.prompt,
    type: question.type,
    explanation: question.explanation,
    options: unwritten ? [emptyOption(), emptyOption()] : question.options.map((o) => ({ id: o.id, label: o.label, isCorrect: o.isCorrect })),
  }
}

export function QuizEditor({ courseId, lessonId, editable, onChanged }: { courseId: string; lessonId: string; editable: boolean; /** Reads the course and its checklist again. */ onChanged: () => void }) {
  const data = useResource(() => getBuilderQuiz(lessonId, courseId), `${courseId}:${lessonId}`, { keepOnReloadError: true })
  return (
    <section className={styles.quiz} aria-labelledby={`quiz-${lessonId}`}>
      <h3 id={`quiz-${lessonId}`} tabIndex={-1} className={styles.fieldTitle}>
        Questions
      </h3>
      {data.state === 'loading' ? <LoadingBlock label="Loading quiz" rows={3} /> : null}
      {data.state === 'error' ? <ErrorBanner error={data.error} onRetry={data.reload} /> : null}
      {data.state === 'ready' ? (
        <>
          {data.reloadError ? <ReloadFailed error={data.reloadError} onRetry={data.reload} /> : null}
          <Questions lessonId={lessonId} quiz={data.data} editable={editable} onReload={data.reload} onChanged={onChanged} />
        </>
      ) : null}
    </section>
  )
}

function Questions({ lessonId, quiz, editable, onReload, onChanged }: { lessonId: string; quiz: BuilderQuiz | null; editable: boolean; onReload: () => void; onChanged: () => void }) {
  const questions = quiz?.questions ?? []
  const rules: Rules = quiz ?? DEFAULT_RULES
  // The first question that needs something opens by itself, so "Open quiz" in the checklist lands on it.
  const [openId, setOpenId] = useState<string | null>(() => (editable ? (questions.find((q) => questionProblem(draftOf(q, editable)))?.id ?? null) : null))
  const [added, setAdded] = useState<string | null>(null)
  const [changingRules, setChangingRules] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const { confirm, dialog } = useConfirm()
  const reload = () => {
    onReload()
    onChanged()
  }
  const run = useAction(async (work: () => Promise<unknown>, done: string) => {
    setMessage(null)
    await work()
    setMessage(done)
    reload()
  })
  const addQuestion = () =>
    run.run(async () => {
      const id = await quizAuthoring.addQuestion(quiz?.id ?? (await quizAuthoring.saveSettings(lessonId, DEFAULT_RULES)), UNWRITTEN, 'single')
      setOpenId(id)
      setAdded(id)
    }, 'Question added.')
  const move = (from: number, by: -1 | 1) => {
    if (!quiz) return
    const ids = questions.map((q) => q.id)
    const [id] = ids.splice(from, 1)
    ids.splice(from + by, 0, id)
    void run.run(() => quizAuthoring.reorderQuestions(quiz.id, ids), `Question ${from + 1} is now question ${from + by + 1}.`)
  }

  return (
    <>
      {dialog}
      {changingRules ? (
        <RulesDialog
          lessonId={lessonId}
          rules={rules}
          onCancel={() => setChangingRules(false)}
          onSaved={() => {
            setChangingRules(false)
            setMessage('Rules saved.')
            reload()
          }}
        />
      ) : null}
      <div className={styles.rules}>
        <p>{rulesText(rules)}</p>
        {editable ? (
          <Button variant="secondary" size="sm" onClick={() => setChangingRules(true)}>
            Change rules
          </Button>
        ) : null}
      </div>
      <ActionFeedback error={run.error} />
      <p role="status" aria-atomic="true" className="visually-hidden">
        {message}
      </p>
      {questions.length === 0 && !editable ? <p className={styles.quiet}>This quiz has no questions.</p> : null}
      {quiz?.keysHidden ? <p className={styles.quiet}>Only the course staff see the correct answers and the explanations. Every question needs a correct answer before the course can be proposed.</p> : null}
      <ol className={styles.questions}>
        {questions.map((question, index) => (
          <QuestionCard
            key={question.id}
            question={question}
            index={index}
            count={questions.length}
            editable={editable}
            keysHidden={quiz?.keysHidden ?? false}
            open={openId === question.id}
            focus={added === question.id}
            onFocused={() => setAdded(null)}
            onToggle={(open) => setOpenId(open ? question.id : null)}
            onMove={(by) => move(index, by)}
            onDelete={async () => {
              const ok = await confirm(
                highImpact({
                  title: `Delete question ${index + 1}?`,
                  happens: `“${question.prompt}” is deleted with its answers and explanation.`,
                  kept: 'The other questions and the rules are kept.',
                  canUndo: false,
                  confirmLabel: 'Delete question',
                }),
              )
              if (ok) void run.run(() => quizAuthoring.deleteQuestion(question.id), `Question ${index + 1} deleted.`)
            }}
            onSaved={onReload}
          />
        ))}
      </ol>
      {editable ? (
        <div>
          <Button variant="secondary" size="sm" iconStart="plus" loading={run.busy} onClick={() => void addQuestion()}>
            Add a question
          </Button>
        </div>
      ) : null}
    </>
  )
}

function RulesDialog({ lessonId, rules, onCancel, onSaved }: { lessonId: string; rules: Rules; onCancel: () => void; onSaved: () => void }) {
  const [draft, setDraft] = useState<Rules>({ passMark: rules.passMark, maxAttempts: rules.maxAttempts, retakeAfterPass: rules.retakeAfterPass, revealPolicy: rules.revealPolicy })
  const [mark, setMark] = useState(String(rules.passMark))
  const edit = (changes: Partial<Rules>) => setDraft((d) => ({ ...d, ...changes }))
  const markOk = /^\d+$/.test(mark) && Number(mark) >= 1 && Number(mark) <= 100
  useUnsavedChanges(mark !== String(rules.passMark) || draft.maxAttempts !== rules.maxAttempts || draft.retakeAfterPass !== rules.retakeAfterPass || draft.revealPolicy !== rules.revealPolicy)
  const save = useAction(async () => {
    await quizAuthoring.saveSettings(lessonId, { ...draft, passMark: Number(mark) })
    onSaved()
  })
  return (
    <FormDialog title="Quiz rules" submitLabel="Save rules" busy={save.busy} disabled={!markOk} onSubmit={() => void save.run()} onCancel={onCancel}>
      <TextField id="quiz-pass-mark" label="Pass mark (%)" inputMode="numeric" value={mark} autoFocus error={markOk ? undefined : 'Enter a whole number from 1 to 100.'} onChange={(e) => setMark(e.target.value.trim())} />
      <Select
        id="quiz-attempts"
        label="Attempts allowed"
        value={String(draft.maxAttempts)}
        onChange={(e) => edit({ maxAttempts: Number(e.target.value) })}
        options={Array.from({ length: 20 }, (_, i) => ({ value: String(i + 1), label: countOf(i + 1, 'attempt') }))}
      />
      <Select
        id="quiz-reveal"
        label="Show correct answers"
        value={draft.revealPolicy}
        onChange={(e) => edit({ revealPolicy: e.target.value as Rules['revealPolicy'] })}
        options={[
          { value: 'after_final_attempt', label: 'After the last attempt, or after a pass' },
          { value: 'never', label: 'Never' },
        ]}
      />
      <label className={styles.check}>
        <input type="checkbox" checked={draft.retakeAfterPass} onChange={(e) => edit({ retakeAfterPass: e.target.checked })} />
        <span>Allow retakes after passing</span>
      </label>
      <ActionFeedback error={save.error} />
    </FormDialog>
  )
}

function QuestionCard({
  question,
  index,
  count,
  editable,
  keysHidden,
  open,
  focus,
  onFocused,
  onToggle,
  onMove,
  onDelete,
  onSaved,
}: {
  question: BuilderQuestion
  index: number
  count: number
  editable: boolean
  keysHidden: boolean
  open: boolean
  /** Just added: its text takes the focus. */
  focus: boolean
  onFocused: () => void
  onToggle: (open: boolean) => void
  onMove: (by: -1 | 1) => void
  onDelete: () => void
  onSaved: () => void
}) {
  const { draft, dirty, edit, markSaved, discard } = useDraft<QuestionDraft>(draftOf(question, editable))
  const { prompt, type, options, explanation } = draft
  // After a save this question is locked until the page has re-read it: new answers get their IDs from the
  // database, and saving again without them would add the same answers twice.
  const [savedFrom, setSavedFrom] = useState<BuilderQuestion | null>(null)
  const [busy, setBusy] = useState(false)
  // Another action's reload may replace `question` while this one is being saved: lock against the latest.
  const latest = useRef(question)
  useLayoutEffect(() => {
    latest.current = question
  })
  const [progress] = useState(newProgress)
  const [explaining, setExplaining] = useState(false)
  const label = `Question ${index + 1}`
  const locked = !editable || busy || savedFrom === question
  const problem = questionProblem(draft, keysHidden)
  const card = useRef<HTMLLIElement>(null)
  const [focusOption, setFocusOption] = useState<number | null>(null)
  useEffect(() => {
    if (focusOption !== null) card.current?.querySelectorAll<HTMLInputElement>('[data-answer]')[focusOption]?.focus()
  }, [focusOption, options.length])

  const { save } = useSaveable({
    label: `Save ${label.toLowerCase()}`,
    done: `${label} saved.`,
    dirty: editable && dirty && savedFrom !== question,
    problem: problem?.blocks ? `${label}: ${problem.text}` : null,
    discard,
    reveal: () => onToggle(true),
    save: async () => {
      setBusy(true)
      try {
        await quizAuthoring.saveQuestion(question, draft, progress)
        markSaved(draft)
        setSavedFrom(latest.current)
        onSaved()
      } finally {
        setBusy(false)
      }
    },
  })
  const setOptions = (update: (list: OptionDraft[]) => OptionDraft[]) => edit({ options: update(options) })
  const addOption = () => {
    setOptions((list) => [...list, emptyOption()])
    setFocusOption(options.length)
  }
  const correct = options.filter((o) => o.isCorrect).map((o) => o.label.trim()).filter(Boolean)
  const bodyId = `question-${question.id}`

  return (
    <li ref={card} className={styles.question} data-open={open || undefined}>
      <div className={styles.questionTop}>
        <h4 className={styles.questionHeading}>
          <button type="button" className={styles.questionToggle} aria-expanded={open} aria-controls={bodyId} onClick={() => onToggle(!open)}>
            <span className={styles.questionText}>
              {open && editable ? label : `${index + 1}. ${prompt.trim() || 'Not written yet'}`}
            </span>
            <Icon name={open ? 'chevronUp' : 'chevronDown'} size={18} />
          </button>
        </h4>
        {editable ? (
          <ActionMenu
            label={`Actions for ${label.toLowerCase()}`}
            items={[
              { label: 'Move up', disabled: index === 0, reason: 'It is the first question.', onSelect: () => onMove(-1) },
              { label: 'Move down', disabled: index === count - 1, reason: 'It is the last question.', onSelect: () => onMove(1) },
              { label: 'Delete question…', tone: 'danger', onSelect: onDelete },
            ]}
          />
        ) : null}
      </div>
      {!open ? (
        <p className={cx(styles.quiet, styles.questionLine)}>
          {type === 'single' ? 'Single choice' : 'Multiple choice'}.{' '}
          {problem ? <span className={styles.needs}>{problem.text}</span> : keysHidden ? `${countOf(options.length, 'answer')}.` : `Correct: ${correct.join('; ')}`}
          {editable && dirty && savedFrom !== question ? <strong> Not saved yet.</strong> : null}
        </p>
      ) : null}

      <div id={bodyId} hidden={!open} className={styles.questionBody}>
        {!editable ? (
          <ReadOnlyQuestion question={question} />
        ) : (
          <>
            {focus && open ? <FocusOnOpen target={`q-${question.id}`} onDone={onFocused} /> : null}
            <TextField
              id={`q-${question.id}`}
              label="Question"
              value={prompt}
              disabled={locked}
              maxLength={2000}
              onChange={(e) => edit({ prompt: e.target.value })}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                save()
              }}
            />
            <Select
              id={`q-type-${question.id}`}
              label="Kind of answer"
              value={type}
              disabled={locked}
              onChange={(e) => edit({ type: e.target.value as BuilderQuestion['type'] })}
              options={[
                { value: 'single', label: 'One correct answer' },
                { value: 'multiple', label: 'Several correct answers' },
              ]}
            />
            <fieldset className={styles.answers}>
              <legend className={styles.legend}>{type === 'single' ? 'Answers. Choose the correct one.' : 'Answers. Choose every correct one.'}</legend>
              {options.map((option, at) => (
                <div key={option.id ?? `new-${at}`} className={styles.answer}>
                  <input
                    type={type === 'single' ? 'radio' : 'checkbox'}
                    name={`correct-${question.id}`}
                    className={styles.answerMark}
                    aria-label={`Answer ${LETTERS[at]} is correct`}
                    checked={option.isCorrect}
                    disabled={locked}
                    onChange={() => setOptions((list) => list.map((o, i) => (type === 'single' ? { ...o, isCorrect: i === at } : i === at ? { ...o, isCorrect: !o.isCorrect } : o)))}
                  />
                  <input
                    type="text"
                    data-answer=""
                    className={styles.answerText}
                    aria-label={`Answer ${LETTERS[at]}`}
                    value={option.label}
                    disabled={locked}
                    maxLength={500}
                    onChange={(e) => setOptions((list) => list.map((o, i) => (i === at ? { ...o, label: e.target.value } : o)))}
                    onKeyDown={(e) => {
                      // Enter goes to the next answer, and adds one after the last.
                      if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
                      e.preventDefault()
                      if (at < options.length - 1) setFocusOption(at + 1)
                      else if (option.label.trim() && options.length < LETTERS.length) addOption()
                    }}
                    onFocus={() => setFocusOption(null)}
                  />
                  <span className={styles.answerState}>{option.isCorrect ? 'Correct' : ''}</span>
                  <button type="button" className={styles.iconButton} disabled={locked} onClick={() => setOptions((list) => list.filter((_, i) => i !== at))}>
                    <Icon name="close" size={16} label={`Remove answer ${LETTERS[at]}`} />
                  </button>
                </div>
              ))}
              <div className={styles.row}>
                {options.length < LETTERS.length ? (
                  <Button variant="text" size="sm" iconStart="plus" disabled={locked} onClick={addOption}>
                    Add an answer
                  </Button>
                ) : null}
                {!explanation && !explaining ? (
                  <Button variant="text" size="sm" iconStart="plus" disabled={locked} onClick={() => setExplaining(true)}>
                    Add an explanation
                  </Button>
                ) : null}
              </div>
            </fieldset>
            {explanation || explaining ? (
              <TextArea id={`q-expl-${question.id}`} label="Explanation" hint="Learners see it when the correct answers are shown." rows={2} value={explanation} disabled={locked} maxLength={5000} onChange={(e) => edit({ explanation: e.target.value })} />
            ) : null}
            {explaining && !explanation ? <FocusOnOpen target={`q-expl-${question.id}`} /> : null}
            {problem ? (
              <p className={styles.needs} role="status">
                {problem.text}
              </p>
            ) : null}
          </>
        )}
      </div>
    </li>
  )
}

function ReadOnlyQuestion({ question }: { question: BuilderQuestion }) {
  return (
    <>
      <ul className={styles.readAnswers}>
        {question.options.map((option) => (
          <li key={option.id} data-correct={option.isCorrect || undefined}>
            {option.isCorrect ? <Icon name="check" size={16} label="Correct answer" /> : null}
            <span>{option.label}</span>
          </li>
        ))}
      </ul>
      {question.explanation ? <p className={styles.quiet}>Explanation: {question.explanation}</p> : null}
    </>
  )
}
