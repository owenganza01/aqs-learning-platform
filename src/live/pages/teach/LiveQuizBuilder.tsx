import { useLayoutEffect, useRef, useState } from 'react'
import { useParams } from 'react-router'
import { PageTrail } from '../../../components/layout/PageTrail'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Banner, Button, Card, CardHeader, Select, TextArea, TextField, highImpact, useConfirm } from '../../../components/ui'
import styles from './QuizBuilder.module.css'
import { NotFound } from '../../../pages/NotFound'
import { ActionFeedback, ErrorBanner, LoadingBlock, ReloadFailed } from '../../components/States'
import { LiveShell } from '../../components/LiveShell'
import { UnsavedChanges } from '../../components/UnsavedChanges'
import {
  getAuthoringCourse,
  getBuilderQuiz,
  quizAuthoring,
  type AuthoringCourse,
  type BuilderQuestion,
  type BuilderQuiz,
} from '../../data/authoring'
import { newProgress, type OptionDraft } from '../../data/quiz-save'
import { instructorShell, platformShell } from '../../navigation'
import { useCurrentOrgOptional } from '../../org-context'
import { useSession } from '../../session-context'
import { useUnsavedChanges } from '../../unsaved-context'
import { useDraft } from '../../useDraft'
import { useAction, useResource } from '../../useResource'
import editor from './CourseEditor.module.css'
import { countOf } from '../../../lib/plural'

/*
 * Quiz builder at .../courses/:courseId/quizzes/:lessonId, from the approved quiz builder
 * frame (InstructorQuizBuilderPage.tsx). Settings: pass mark (L6, default 70%), attempts
 * (D32, default 3), retakes after passing (G5) and when answers are shown (G6, G7).
 * Explanations are staff-only until answers are revealed (G8). Publication checks every
 * question (0009): at least two options; single choice exactly one correct answer.
 */

const LETTERS = 'ABCDEFGHIJ'
/** The database needs some text for a question; authors see an empty field until they write theirs. */
const UNWRITTEN = 'New question'
const emptyOption = (): OptionDraft => ({ id: null, label: '', isCorrect: false })

type Loaded = { course: AuthoringCourse; quiz: BuilderQuiz | null }

export default function LiveQuizBuilder() {
  const { courseId = '', quizId: lessonId = '' } = useParams()
  const org = useCurrentOrgOptional()
  const { userId } = useSession()
  const data = useResource<Loaded | null>(async () => {
    const course = await getAuthoringCourse(courseId)
    if (!course) return null
    return { course, quiz: await getBuilderQuiz(lessonId, courseId) }
  }, `${courseId}:${lessonId}`, { keepOnReloadError: true })
  const shell = org ? instructorShell(org.slug, org.name) : platformShell()
  const coursePath = org ? `/o/${org.slug}/teach/courses/${courseId}` : `/admin/courses/${courseId}`

  return (
    <LiveShell shell={shell}>
      {data.state === 'loading' ? <LoadingBlock label="Loading quiz" shape="editor" /> : null}
      {data.state === 'error' ? <ErrorBanner error={data.error} onRetry={data.reload} /> : null}
      {data.state === 'ready' && !data.data ? <NotFound /> : null}
      {data.state === 'ready' && data.data ? (
        <UnsavedChanges key={lessonId}>
          {data.reloadError ? <ReloadFailed error={data.reloadError} onRetry={data.reload} /> : null}
          <Builder data={data.data} lessonId={lessonId} userId={userId ?? ''} coursePath={coursePath} onChanged={data.reload} />
        </UnsavedChanges>
      ) : null}
    </LiveShell>
  )
}

function Builder({
  data,
  lessonId,
  userId,
  coursePath,
  onChanged,
}: {
  data: Loaded
  lessonId: string
  userId: string
  coursePath: string
  onChanged: () => void
}) {
  const { course, quiz } = data
  const lesson = course.modules.flatMap((m) => m.lessons).find((l) => l.id === lessonId)
  const editable =
    course.staff.some((s) => s.userId === userId) && course.status === 'draft' && course.publicationRequestedAt === null
  const { draft, dirty, edit, markSaved } = useDraft<{ passMark: number; attempts: number; retake: boolean; reveal: string }>({
    passMark: quiz?.passMark ?? 70,
    attempts: quiz?.maxAttempts ?? 3,
    retake: quiz?.retakeAfterPass ?? false,
    reveal: quiz?.revealPolicy ?? 'after_final_attempt',
  })
  const { passMark, attempts, retake, reveal } = draft
  useUnsavedChanges(editable && dirty)
  const [message, setMessage] = useState<string | null>(null)
  const settings = useAction(() =>
    quizAuthoring.saveSettings(lessonId, { passMark, maxAttempts: attempts, retakeAfterPass: retake, revealPolicy: reveal }),
  )
  const change = (changes: Partial<typeof draft>) => {
    setMessage(null)
    edit(changes)
  }
  const list = useAction(async (work: () => Promise<unknown>) => {
    await work()
    onChanged()
  })
  const { confirm, dialog } = useConfirm()

  if (!lesson || lesson.type !== 'quiz') return <NotFound />

  return (
    <>
      <PageTrail
        trail={[
          { label: 'Courses', to: coursePath.replace(/\/[^/]+$/, '') },
          { label: course.title, to: `${coursePath}?lesson=${lessonId}` },
          { label: lesson.title },
        ]}
      />
      <PageHeader title="Quiz builder" description={`${course.title} · ${lesson.title}`} />
      {!editable ? (
        <div className={styles.notice}>
          <Banner tone="info">
            {/* Phase 3 (W33): one reason per case. */}
            {course.status === 'draft'
              ? course.staff.some((s) => s.userId === userId)
                ? 'Read only: the course is waiting for approval.'
                : 'Read only: you aren’t one of this course’s staff.'
              : 'Read only: quizzes of a published course are frozen. Typos in questions can be fixed with a correction.'}
          </Banner>
        </div>
      ) : null}

      <Card as="section" padding="md" aria-label="Quiz editor" className={styles.editor}>
        {dialog}
        <CardHeader
          title="Quiz editor"
          subtitle={`${quiz?.questions.length ?? 0} ${quiz?.questions.length === 1 ? 'question' : 'questions'}`}
          headingLevel="h2"
          size="md"
        />
        <form
          className={styles.settings}
          onSubmit={async (event) => {
            event.preventDefault()
            setMessage(null)
            if ((await settings.run()).ok) {
              markSaved(draft)
              setMessage('Settings saved.')
              onChanged()
            }
          }}
        >
          <div className={styles.settingsRow}>
            <TextField
              id="quiz-pass-mark"
              label="Pass mark (%)"
              type="number"
              min={1}
              max={100}
              value={passMark}
              disabled={!editable}
              onChange={(e) => change({ passMark: Number(e.target.value) })}
            />
            <Select
              id="quiz-attempts"
              label="Attempts allowed"
              value={String(attempts)}
              disabled={!editable}
              onChange={(e) => change({ attempts: Number(e.target.value) })}
              options={Array.from({ length: 20 }, (_, i) => ({ value: String(i + 1), label: countOf(i + 1, 'attempt') }))}
            />
          </div>
          <div className={styles.settingsRow}>
            <Select
              id="quiz-reveal"
              label="Show correct answers"
              value={reveal}
              disabled={!editable}
              onChange={(e) => change({ reveal: e.target.value })}
              options={[
                { value: 'after_final_attempt', label: 'After the final attempt (or a pass)' },
                { value: 'never', label: 'Never' },
              ]}
            />
            <label className={editor.checkLabel}>
              <input type="checkbox" checked={retake} disabled={!editable} onChange={(e) => change({ retake: e.target.checked })} />
              <span>Allow retakes after passing</span>
            </label>
          </div>
          <ActionFeedback error={settings.error} success={message} />
          {editable ? (
            <div>
              <Button type="submit" variant={quiz ? 'secondary' : 'primary'} loading={settings.busy}>
                {quiz ? 'Save settings' : 'Create quiz'}
              </Button>
            </div>
          ) : null}
        </form>

        {quiz ? (
          <>
            <div className={styles.questionsHeader}>
              <h3 className={styles.sectionTitle}>Questions</h3>
              <p className={styles.hint}>Mark the correct answers. Single choice needs exactly one.</p>
            </div>
            <ActionFeedback error={list.error} />
            <ol className={styles.questionList}>
              {quiz.questions.map((question, index) => (
                <QuestionEditor
                  key={question.id}
                  question={question}
                  index={index}
                  count={quiz.questions.length}
                  editable={editable}
                  onMove={(by) => {
                    const ids = quiz.questions.map((q) => q.id)
                    ids.splice(index, 1)
                    ids.splice(index + by, 0, question.id)
                    void list.run(() => quizAuthoring.reorderQuestions(quiz.id, ids))
                  }}
                  onDelete={async () => {
                    const ok = await confirm(
                      highImpact({
                        title: `Delete question ${index + 1}?`,
                        happens: `“${question.prompt}” is deleted with its answer options and explanation.`,
                        kept: 'The other questions and the quiz settings are kept.',
                        canUndo: false,
                        confirmLabel: 'Delete question',
                      }),
                    )
                    if (ok) void list.run(() => quizAuthoring.deleteQuestion(question.id))
                  }}
                  onSaved={onChanged}
                />
              ))}
            </ol>
            {editable ? (
              <div className={styles.addRow}>
                <Button variant="neutral" loading={list.busy} onClick={() => list.run(() => quizAuthoring.addQuestion(quiz.id, UNWRITTEN, 'single'))}>
                  Add question
                </Button>
              </div>
            ) : null}
          </>
        ) : (
          <p className={styles.hint}>Create the quiz to add questions.</p>
        )}
      </Card>
    </>
  )
}

function QuestionEditor({
  question,
  index,
  count,
  editable,
  onMove,
  onDelete,
  onSaved,
}: {
  question: BuilderQuestion
  index: number
  count: number
  editable: boolean
  onMove: (by: -1 | 1) => void
  onDelete: () => void
  onSaved: () => void
}) {
  const unwritten = editable && question.prompt === UNWRITTEN && question.options.length === 0
  const { draft, dirty, edit, markSaved } = useDraft<{ prompt: string; type: BuilderQuestion['type']; explanation: string; options: OptionDraft[] }>({
    prompt: unwritten ? '' : question.prompt,
    type: question.type,
    explanation: question.explanation,
    options: unwritten ? [emptyOption(), emptyOption()] : question.options.map((o) => ({ id: o.id, label: o.label, isCorrect: o.isCorrect })),
  })
  const { prompt, type, options, explanation } = draft
  useUnsavedChanges(editable && dirty)
  const [saved, setSaved] = useState(false)
  // After a save this question is locked until the page has re-read it: new options get their IDs from
  // the database, and saving again without them would add the same options twice.
  const [savedFrom, setSavedFrom] = useState<BuilderQuestion | null>(null)
  // Another action's reload may replace `question` while this one is being saved: lock against the latest.
  const latest = useRef(question)
  useLayoutEffect(() => {
    latest.current = question
  })
  const change = (changes: Partial<typeof draft>) => {
    setSaved(false)
    edit(changes)
  }
  const setOptions = (update: (list: OptionDraft[]) => OptionDraft[]) => change({ options: update(options) })
  const [progress] = useState(newProgress)
  const save = useAction(() => quizAuthoring.saveQuestion(question, { prompt, type, explanation, options }, progress))
  const locked = !editable || save.busy || savedFrom === question
  const label = `Question ${index + 1}`
  const correctCount = options.filter((o) => o.isCorrect).length
  const problem = !prompt.trim()
    ? 'Write the question.'
    : options.length < 2
      ? 'Add at least two options.'
      : options.some((o) => !o.label.trim())
        ? 'Write every answer option, or remove the empty ones.'
        : type === 'single' && correctCount !== 1
          ? 'Mark exactly one correct answer.'
          : type === 'multiple' && correctCount < 1
            ? 'Mark at least one correct answer.'
            : null

  return (
    <li className={styles.question}>
      <div className={styles.questionTop}>
        <p className={styles.questionTitle}>{label}</p>
        <div className={styles.questionActions}>
          <Badge>{type === 'single' ? 'Single choice' : 'Multiple choice'}</Badge>
          {editable ? (
            <>
              <Button variant="text" size="sm" disabled={index === 0} onClick={() => onMove(-1)}>
                Move up<span className="visually-hidden"> {label}</span>
              </Button>
              <Button variant="text" size="sm" disabled={index === count - 1} onClick={() => onMove(1)}>
                Move down<span className="visually-hidden"> {label}</span>
              </Button>
              <Button needsConnection variant="text" size="sm" onClick={onDelete}>
                Delete<span className="visually-hidden"> {label}</span>
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <TextField id={`q-${question.id}`} label={`${label} text`} value={prompt} disabled={locked} maxLength={2000} onChange={(e) => change({ prompt: e.target.value })} />
      <Select
        id={`q-type-${question.id}`}
        label="Answer type"
        value={type}
        disabled={locked}
        onChange={(e) => change({ type: e.target.value as BuilderQuestion['type'] })}
        options={[
          { value: 'single', label: 'Single choice' },
          { value: 'multiple', label: 'Multiple choice (select all that apply)' },
        ]}
      />

      <fieldset className={styles.options}>
        <legend className={styles.legend}>Answer options</legend>
        {options.map((option, optionIndex) => (
          <div key={option.id ?? `new-${optionIndex}`} className={styles.optionRow}>
            <input
              type={type === 'single' ? 'radio' : 'checkbox'}
              name={`correct-${question.id}`}
              className={styles.radio}
              aria-label={`Correct answer: option ${LETTERS[optionIndex]} for ${label}`}
              checked={option.isCorrect}
              disabled={locked}
              onChange={() =>
                setOptions((list) =>
                  list.map((o, i) => (type === 'single' ? { ...o, isCorrect: i === optionIndex } : i === optionIndex ? { ...o, isCorrect: !o.isCorrect } : o)),
                )
              }
            />
            <span className={styles.optionLetter} aria-hidden="true">
              {LETTERS[optionIndex]}
            </span>
            <input
              type="text"
              className={styles.optionInput}
              aria-label={`Option ${LETTERS[optionIndex]} for ${label}`}
              value={option.label}
              disabled={locked}
              maxLength={500}
              onChange={(e) => setOptions((list) => list.map((o, i) => (i === optionIndex ? { ...o, label: e.target.value } : o)))}
            />
            {option.isCorrect ? <span className={styles.correct}>Correct answer</span> : null}
            {editable ? (
              <Button variant="text" size="sm" disabled={locked} onClick={() => setOptions((list) => list.filter((_, i) => i !== optionIndex))}>
                Remove<span className="visually-hidden"> option {LETTERS[optionIndex]}</span>
              </Button>
            ) : null}
          </div>
        ))}
        {editable && options.length < 10 ? (
          <Button variant="text" size="sm" iconStart="plus" disabled={locked} onClick={() => setOptions((list) => [...list, emptyOption()])}>
            Add option
          </Button>
        ) : null}
      </fieldset>

      <TextArea
        id={`q-expl-${question.id}`}
        label="Explanation (shown when answers are revealed)"
        rows={2}
        value={explanation}
        disabled={locked}
        maxLength={5000}
        onChange={(e) => change({ explanation: e.target.value })}
      />
      {problem ? (
        <p className={styles.error} role="status">
          {problem}
        </p>
      ) : null}
      <ActionFeedback error={save.error} success={saved ? `${label} saved.` : null} />
      {editable ? (
        <div>
          <Button
            variant="secondary"
            size="sm"
            loading={save.busy}
            disabled={savedFrom === question || options.some((o) => !o.label.trim()) || !prompt.trim()}
            onClick={async () => {
              setSaved(false)
              if (!(await save.run()).ok) return
              markSaved(draft)
              setSaved(true)
              setSavedFrom(latest.current)
              onSaved()
            }}
          >
            Save {label.toLowerCase()}
          </Button>
          {dirty && !save.busy ? <p className={styles.hint}>Not saved yet.</p> : null}
        </div>
      ) : null}
    </li>
  )
}
