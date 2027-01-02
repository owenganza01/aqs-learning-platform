import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Banner, Button, ConfirmDialog, Icon, TextArea, TextField } from '../../../components/ui'
import { cx } from '../../../lib/cx'
import { countOf } from '../../../lib/plural'
import { toAppError } from '../../api'
import { FocusOnOpen } from '../../components/FocusOnOpen'
import { LessonText } from '../../components/LessonText'
import { SaveArea } from '../../components/SaveBar/SaveBar'
import { useSaveable } from '../../components/SaveBar/save-context'
import { ActionFeedback } from '../../components/States'
import { readingMinutes } from '../../course-presentation'
import { authoring, getAuthoringCourse, type AuthoringCourse, type AuthoringLesson, type AuthoringModule } from '../../data/authoring'
import type { CaptionStatus } from '../../data/video'
import { LESSON_TYPE_LABEL } from '../../learner-model'
import { useDraft } from '../../useDraft'
import { useAction, type Resource } from '../../useResource'
import { FileList } from './FileList'
import { LESSON_ICON, LESSON_WITHHELD } from './course-words'
import { describeItem, type ChecklistItem } from './publication-checklist'
import { QuizEditor } from './QuizEditor'
import { VideoSteps } from './VideoSteps'
import styles from './Workspace.module.css'

/*
 * One lesson (Figma page 12, J1 to J3): what is written in the middle, what belongs to it at the side. Lesson
 * text is plain text: blank lines make paragraphs, and web addresses become links; "Preview" shows it as
 * learners see it. Every lesson is required (L6). Uploads are possible only while the course is an editable
 * draft (0010). People who may not edit read the lesson as it is, without switched-off fields.
 */

export type LessonPlace = {
  module: AuthoringModule
  moduleNumber: number
  /** Counted through the whole course, from 1. */
  number: number
  total: number
  previous: AuthoringLesson | null
  next: AuthoringLesson | null
}

export function LessonView({
  course,
  lesson,
  place,
  captions,
  editable,
  readable,
  confirmsCaptions,
  items,
  justAdded,
  onOpened,
  onOpen,
  onOutline,
  onReview,
  onChanged,
}: {
  course: AuthoringCourse
  lesson: AuthoringLesson
  place: LessonPlace
  captions: Resource<CaptionStatus[]>
  editable: boolean
  /** May read the lessons, not only the outline (L11 P3). */
  readable: boolean
  confirmsCaptions: boolean
  /** What this lesson still needs before the course can be proposed. */
  items: ChecklistItem[]
  /** Opened because it was just added, so its text or quiz takes the focus. */
  justAdded: boolean
  onOpened: () => void
  onOpen: (lessonId: string) => void
  /** Phones: back to the outline. */
  onOutline: () => void
  /** To Review and publish; given when nothing is left to do in the whole course. */
  onReview?: () => void
  onChanged: () => void
}) {
  const [unsaved, setUnsaved] = useState(false)
  const kind = LESSON_TYPE_LABEL[lesson.type]
  const video = lesson.type === 'video' ? <VideoSteps course={course} lesson={lesson} captions={captions} editable={editable} confirms={confirmsCaptions} onChanged={onChanged} /> : null
  return (
    <section aria-label="Lesson editor" className={styles.lesson}>
      {justAdded ? <FocusOnOpen target={`${lesson.type === 'reading' ? 'body' : lesson.type}-${lesson.id}`} onDone={onOpened} /> : null}
      <div className={styles.center}>
        <SaveArea className={styles.canvas} onSaved={onChanged} onUnsaved={setUnsaved} about={course.modules.map((m) => `${m.id}:${m.lessons.map((l) => l.id).join()}`).join(' ')}>
          <div className={styles.place}>
            <button type="button" className={styles.backToOutline} onClick={onOutline}>
              <Icon name="arrowLeft" size={18} /> Outline
            </button>
            <h2 id="lesson-place" tabIndex={-1} className={styles.placeText}>
              <Icon name={LESSON_ICON[lesson.type]} size={16} />
              <span>
                {kind} in {place.moduleNumber}. {place.module.title}
              </span>
            </h2>
            <span className={styles.steps}>
              <span className={styles.quiet}>
                {place.number} of {place.total}
              </span>
              <button type="button" className={styles.iconButton} disabled={!place.previous} onClick={() => place.previous && onOpen(place.previous.id)}>
                <Icon name="arrowLeft" size={18} label="Previous lesson" />
              </button>
              <button type="button" className={styles.iconButton} disabled={!place.next} onClick={() => place.next && onOpen(place.next.id)}>
                <Icon name="arrowRight" size={18} label="Next lesson" />
              </button>
            </span>
          </div>
          {!readable ? (
            <>
              <p className={styles.readTitle}>{lesson.title}</p>
              <Banner tone="info">{LESSON_WITHHELD}</Banner>
            </>
          ) : editable ? (
            <LessonForm courseId={course.id} lesson={lesson} onChanged={onChanged}>
              {video}
            </LessonForm>
          ) : (
            <ReadLesson lesson={lesson} published={course.status === 'published'}>
              {video}
            </ReadLesson>
          )}
          {readable && lesson.type === 'quiz' ? <QuizEditor courseId={course.id} lessonId={lesson.id} editable={editable} onChanged={onChanged} /> : null}
        </SaveArea>
      </div>
      {readable ? <LessonAside course={course} lesson={lesson} editable={editable} items={items} unsaved={unsaved} onReview={onReview} onChanged={onChanged} /> : null}
    </section>
  )
}

type Answer = 'replace' | 'see' | 'keep'

/** Issue 84: what to do when the lesson was saved elsewhere since it was opened. `dialog` belongs in the form. */
function useNewerVersionQuestion() {
  /** `title`: the other title, when only that changed. */
  const [question, setQuestion] = useState<{ title?: string } | null>(null)
  const resolver = useRef<((answer: Answer) => void) | null>(null)
  // A save that waits for the answer ends when the form goes.
  useEffect(() => () => resolver.current?.('keep'), [])
  const settle = (answer: Answer) => {
    resolver.current?.(answer)
    resolver.current = null
    setQuestion(null)
  }
  return {
    ask: (title?: string) => {
      setQuestion({ title })
      return new Promise<Answer>((resolve) => {
        resolver.current = resolve
      })
    },
    dialog: (
      <ConfirmDialog
        open={question !== null}
        title="Replace the newer version?"
        message={
          question?.title !== undefined
            ? `The lesson title was changed to “${question.title}” in another tab or by someone else. Saving yours replaces it.`
            : "This lesson was saved in another tab or by someone else after you opened it. Saving yours replaces that version, and it can't be brought back."
        }
        confirmLabel="Replace it"
        cancelLabel="Keep editing"
        instead={question?.title === undefined ? { label: 'See the saved version', busy: false, onSelect: () => settle('see') } : undefined}
        onConfirm={() => settle('replace')}
        onCancel={() => settle('keep')}
      />
    ),
  }
}

/** The text someone else saved, as it was typed, so that copied parts keep their lists. */
function SavedText({ heading, text, arrived }: { heading: string; text: string; /** Opened from the question: the keyboard goes there too. */ arrived: boolean }) {
  const title = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (!arrived) return
    const focus = () => title.current?.focus()
    // "Leave without saving?" may be open under the question. It closes a moment later and takes the focus with it.
    const open = document.querySelector('dialog[open]')
    if (open) open.addEventListener('close', focus, { once: true })
    else focus()
  }, [arrived])
  return (
    <div>
      <p ref={title} tabIndex={-1} className={cx(styles.fieldTitle, styles.savedTitle)}>
        {heading}
      </p>
      <p className={styles.quiet}>To use this version, choose Discard. To use parts of it, copy them into your text under Write.</p>
      <div className={styles.paper}>{text.trim() ? <div className={cx(styles.prose, styles.asTyped)}>{text}</div> : <p className={styles.quiet}>Nothing written yet.</p>}</div>
    </div>
  )
}

/** `children`: the video, between the title and its description. */
function LessonForm({ courseId, lesson, onChanged, children }: { courseId: string; lesson: AuthoringLesson; onChanged: () => void; children: ReactNode }) {
  const { draft, base, opened, dirty, edit, markSaved, discard, found, replaces } = useDraft({ title: lesson.title, body: lesson.body })
  const [chosen, setChosen] = useState<'write' | 'preview' | 'saved'>('write')
  const { ask, dialog } = useNewerVersionQuestion()
  // "Saved" is offered once the person was told of the newer text, until they replace it or take it.
  const [told, setTold] = useState(false)
  const [arrived, setArrived] = useState(false)
  const newerText = draft.body !== base.body && opened.body !== base.body
  if (told && !newerText) setTold(false)
  const view = chosen === 'saved' && !(told && newerText) ? 'write' : chosen
  const show = (next: typeof chosen) => {
    setArrived(false)
    setChosen(next)
  }
  const hasText = lesson.type !== 'quiz'
  const { save } = useSaveable({
    label: 'Save lesson',
    done: 'Lesson saved.',
    dirty,
    problem: draft.title.trim() ? null : 'Give the lesson a title.',
    discard,
    reveal: () => {
      // Only the title can be missing; after a failed save the cursor stays in the text.
      if (!draft.title.trim()) document.getElementById(`title-${lesson.id}`)?.focus()
    },
    save: async () => {
      let titleLeft = draft.title !== base.title
      const textLeft = hasText && draft.body !== base.body
      // What the person started from, and the newest saved version that is known: a refresh may have found one first.
      let from = opened
      let saved = base
      let refused = false
      for (;;) {
        const titleNewer = titleLeft && from.title.trim() !== saved.title.trim()
        const textNewer = textLeft && from.body !== saved.body
        if (refused || titleNewer || textNewer) {
          // One question for the lesson, also when both were changed.
          const about = textNewer || !titleLeft ? 'text' : 'title'
          if (about === 'text') setTold(true)
          const answer = await ask(about === 'title' ? saved.title : undefined)
          if (answer === 'see') {
            setChosen('saved')
            setArrived(true)
          }
          if (answer !== 'replace') throw toAppError({ code: 'PT409' }) // the same words as the database's refusal
          from = saved
          replaces({ ...(titleLeft && { title: saved.title }), ...(textLeft && { body: saved.body }) })
        }
        try {
          if (titleLeft) {
            await authoring.renameLesson(lesson.id, draft.title.trim(), from.title)
            markSaved({ title: draft.title })
            titleLeft = false
          }
          if (textLeft) {
            await authoring.setBody(lesson.id, draft.body, from.body)
            markSaved({ body: draft.body })
          }
          return
        } catch (caught) {
          if (toAppError(caught).kind !== 'changed') throw caught
          const fresh = (await getAuthoringCourse(courseId).catch(() => null))?.modules.flatMap((m) => m.lessons).find((l) => l.id === lesson.id)
          if (!fresh) throw caught
          refused = true
          saved = { title: fresh.title, body: fresh.body }
          found({ ...(titleLeft && { title: saved.title }), ...(textLeft && { body: saved.body }) })
          onChanged()
        }
      }
    },
  })
  const words = draft.body.trim() ? draft.body.trim().split(/\s+/).length : 0
  const textLabel = lesson.type === 'video' ? 'Description' : 'Lesson text'

  return (
    <>
      {dialog}
      <TextField
        id={`title-${lesson.id}`}
        label="Lesson title"
        value={draft.title}
        maxLength={200}
        onChange={(e) => edit({ title: e.target.value })}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
          e.preventDefault()
          save()
        }}
      />
      {children}
      {hasText ? (
        <div className={styles.textField}>
          <div className={styles.switch} role="group" aria-label={told ? 'Write, preview or see the saved version' : 'Write or preview'}>
            <button type="button" aria-pressed={view === 'write'} onClick={() => show('write')}>
              Write
            </button>
            <button type="button" aria-pressed={view === 'preview'} onClick={() => show('preview')}>
              Preview
            </button>
            {told ? (
              <button type="button" aria-pressed={view === 'saved'} onClick={() => show('saved')}>
                Saved
              </button>
            ) : null}
          </div>
          <div hidden={view !== 'write'}>
            <TextArea
              id={`body-${lesson.id}`}
              className={lesson.type === 'video' ? styles.shortText : styles.longText}
              label={textLabel}
              hint={`${words > 0 && lesson.type === 'reading' ? `${countOf(words, 'word')}, about ${countOf(readingMinutes(words), 'minute')} to read. ` : ''}Leave a blank line between paragraphs. Start lines with - or 1. for a list.`}
              rows={lesson.type === 'video' ? 4 : 14}
              value={draft.body}
              maxLength={200000}
              onChange={(e) => edit({ body: e.target.value })}
            />
          </div>
          {view === 'saved' ? <SavedText heading={`${textLabel}, the saved version`} text={base.body} arrived={arrived} /> : null}
          {view === 'preview' ? (
            <div>
              <p className={styles.fieldTitle}>{textLabel}, as learners see it</p>
              <div className={styles.paper}>{draft.body.trim() ? <LessonText body={draft.body} className={styles.prose} /> : <p className={styles.quiet}>Nothing written yet.</p>}</div>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  )
}

function ReadLesson({ lesson, published, children }: { lesson: AuthoringLesson; published: boolean; children: ReactNode }) {
  return (
    <>
      <p className={styles.readTitle}>{lesson.title}</p>
      {published ? <Banner tone="info">This course is published. Fix typos, formatting or broken links with a correction, in Review and publish.</Banner> : null}
      {children}
      {lesson.type === 'quiz' ? null : lesson.body.trim() ? (
        <div className={styles.paper}>
          <LessonText body={lesson.body} className={styles.prose} />
        </div>
      ) : (
        <p className={styles.quiet}>No text.</p>
      )}
    </>
  )
}

function LessonAside({
  course,
  lesson,
  editable,
  items,
  unsaved,
  onReview,
  onChanged,
}: {
  course: AuthoringCourse
  lesson: AuthoringLesson
  editable: boolean
  items: ChecklistItem[]
  /** What is known here is about the saved lesson, so it waits for the save. */
  unsaved: boolean
  onReview?: () => void
  onChanged: () => void
}) {
  const isPublic = course.visibility === 'public'
  const [message, setMessage] = useState<string | null>(null)
  const sample = useAction(async (work: () => Promise<unknown>, done: string) => {
    setMessage(null)
    await work()
    setMessage(done)
    onChanged()
  })
  const done = [
    ...(lesson.type !== 'quiz' && lesson.body.trim() ? [lesson.type === 'video' ? 'Has a description' : 'Has text'] : []),
    ...(lesson.type === 'video' && lesson.videoPath ? ['Video attached'] : []),
    ...(lesson.type === 'quiz' && items.length === 0 ? ['Nothing is missing'] : []),
    ...(lesson.resources.length > 0 ? [`${countOf(lesson.resources.length, 'file')} for learners`] : []),
  ]
  return (
    <section aria-label="About this lesson" className={styles.aside}>
      {editable && (done.length > 0 || items.length > 0) ? (
        <section aria-labelledby="lesson-state">
          <h3 id="lesson-state" className={styles.asideTitle}>
            {lesson.type === 'quiz' ? 'This quiz' : 'This lesson'}
          </h3>
          {unsaved ? (
            <p className={styles.quiet}>Save the {lesson.type === 'quiz' ? 'quiz' : 'lesson'} to check it again.</p>
          ) : (
            <ul className={styles.checks}>
              {done.map((text) => (
                <li key={text}>
                  <Icon name="check" size={16} label="Done" />
                  <span>{text}</span>
                </li>
              ))}
              {items.map((item, index) => (
                <li key={`${item.code}-${index}`} className={styles.needs}>
                  <Icon name="alert" size={16} label="Still to do" />
                  <span>{describeItem(item, isPublic).text}</span>
                </li>
              ))}
            </ul>
          )}
          {onReview && !unsaved ? (
            <>
              <p className={styles.quiet}>Nothing is left to do in this course.</p>
              <div>
                <Button variant="secondary" size="sm" onClick={onReview}>
                  Review and publish
                </Button>
              </div>
            </>
          ) : null}
        </section>
      ) : null}
      {lesson.type === 'quiz' ? (
        <section aria-labelledby="quiz-learners">
          <h3 id="quiz-learners" className={styles.asideTitle}>
            How learners see it
          </h3>
          <p className={styles.quiet}>One question at a time. They can go back before they submit.</p>
        </section>
      ) : (
        <section aria-labelledby={`materials-${lesson.id}`}>
          <h3 id={`materials-${lesson.id}`} tabIndex={-1} className={styles.asideTitle}>
            Files
          </h3>
          <FileList
            files={lesson.resources}
            editable={editable}
            readable
            addLabel="Add files"
            kept="The lesson and its other files are kept."
            upload={(file, downloadable, onProgress) => authoring.addResource(lesson.id, file, downloadable, onProgress)}
            onChanged={onChanged}
          />
        </section>
      )}
      {lesson.type === 'reading' && isPublic ? (
        <section aria-labelledby="free-sample">
          <h3 id="free-sample" className={styles.asideTitle}>
            Free sample
          </h3>
          <p className={styles.quiet}>
            {lesson.isPreview
              ? 'Approved. Anyone can read this lesson on the course page.'
              : lesson.previewRequested
                ? 'Requested. The approver decides when the course is published.'
                : editable
                  ? 'Let visitors read this lesson before they enroll. An approver decides.'
                  : 'This lesson is not a free sample.'}
          </p>
          <ActionFeedback error={sample.error} success={message} />
          {editable ? (
            lesson.previewRequested || lesson.isPreview ? (
              <Button variant="secondary" size="sm" loading={sample.busy} onClick={() => void sample.run(() => authoring.removePreview(lesson.id), 'No longer a free sample.')}>
                {lesson.isPreview ? 'Stop the free sample' : 'Withdraw the request'}
              </Button>
            ) : (
              <Button variant="secondary" size="sm" loading={sample.busy} onClick={() => void sample.run(() => authoring.requestPreview(lesson.id), 'Free sample requested.')}>
                Request a free sample
              </Button>
            )
          ) : null}
        </section>
      ) : null}
    </section>
  )
}
