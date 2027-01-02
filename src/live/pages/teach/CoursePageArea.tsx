import { useEffect, useRef, useState } from 'react'
import { ActionMenu, Banner, Button, Select, TextArea, TextField, highImpact, useConfirm } from '../../../components/ui'
import { CATEGORY_STYLES } from '../../components/CourseArtwork/course-cover'
import { CourseCard } from '../../components/CourseCard/CourseCard'
import { SaveArea } from '../../components/SaveBar/SaveBar'
import { useSaveable } from '../../components/SaveBar/save-context'
import { ActionFeedback, ErrorBanner, LoadingBlock } from '../../components/States'
import { COURSE_LEVELS, courseLabels, readingMinutes } from '../../course-presentation'
import { authoring, type AuthoringCourse } from '../../data/authoring'
import { publicThumbnailUrl } from '../../data/learning'
import { useDraft } from '../../useDraft'
import { useAction, useResource } from '../../useResource'
import { FileList } from './FileList'
import styles from './Workspace.module.css'

/*
 * "Course page" (Figma page 12, J4): everything learners read before they start, in one form with one save,
 * beside the card as it will look. A draft: whoever may edit it. A published course: its Organization Admins
 * (Platform Admins for platform courses) may change the short line, the facts and the outcomes (0039, 0046);
 * the title and summary are changed with a correction (P4). The database decides.
 */
export function CoursePageArea({
  course,
  editable,
  canEditFacts,
  isOwnerAdmin,
  isStaff,
  onChanged,
}: {
  course: AuthoringCourse
  editable: boolean
  canEditFacts: boolean
  /** Only an admin of the course's owner may set the short line (0039). */
  isOwnerAdmin: boolean
  isStaff: boolean
  onChanged: () => void
}) {
  const server = {
    title: course.title,
    // 0046: once the facts have their own fields, the labels typed at the start of an older summary are left out.
    summary: course.category ? courseLabels(course.summary).about : course.summary,
    tagline: course.tagline ?? '',
    category: course.category ?? '',
    level: course.level ?? '',
    minutes: course.durationMinutes ? String(course.durationMinutes) : '',
    outcomes: course.outcomes,
  }
  const { draft, base, edit, markSaved, discard } = useDraft(server)
  return (
    <div className={styles.columns}>
      <SaveArea className={styles.main} barClassName={styles.cardBar} onSaved={onChanged}>
        <CourseForm course={course} editable={editable} canEditFacts={canEditFacts} isOwnerAdmin={isOwnerAdmin} draft={draft} base={base} edit={edit} markSaved={markSaved} discard={discard} />
        {isStaff ? <CourseDocuments course={course} editable={editable} /> : null}
      </SaveArea>
      <aside aria-label="Course card and cover image" className={styles.side}>
        <section aria-labelledby="card-look">
          <h2 id="card-look" className={styles.asideTitle}>
            How the card looks
          </h2>
          {/* The real card, for looking at only: it follows what is typed. */}
          <div inert className={styles.cardPreview}>
            <CourseCard
              course={{
                ...course,
                title: draft.title.trim() || 'Course title',
                summary: draft.summary,
                tagline: draft.tagline.trim() || null,
                category: draft.category || null,
                level: draft.level || null,
                durationMinutes: Number(draft.minutes) || null,
                moduleCount: course.modules.length,
                lessonCount: course.modules.reduce((n, m) => n + m.lessons.length, 0),
              }}
            />
          </div>
          <p className={styles.quiet}>{course.status === 'published' ? 'Changes as you type. Learners see it when you save.' : 'Changes as you type. Learners see it once the course is published.'}</p>
        </section>
        <CoverImage course={course} editable={editable} onChanged={onChanged} />
      </aside>
    </div>
  )
}

type Draft = { title: string; summary: string; tagline: string; category: string; level: string; minutes: string; outcomes: string[] }
const written = (outcomes: string[]) => outcomes.map((o) => o.trim()).filter(Boolean)

function CourseForm({
  course,
  editable,
  canEditFacts,
  isOwnerAdmin,
  draft,
  base,
  edit,
  markSaved,
  discard,
}: {
  course: AuthoringCourse
  editable: boolean
  canEditFacts: boolean
  isOwnerAdmin: boolean
  draft: Draft
  base: Draft
  edit: (changes: Partial<Draft>) => void
  markSaved: (values: Partial<Draft>) => void
  discard: () => void
}) {
  const outcomes = written(draft.outcomes)
  const minutes = draft.minutes.trim() === '' ? null : Number(draft.minutes)
  const minutesError = minutes !== null && !(Number.isInteger(minutes) && minutes >= 1 && minutes <= 6000) ? 'Enter whole minutes, from 1 to 6000.' : undefined
  const outcomeError = (text: string) => (text.trim() !== '' && (text.trim().length < 3 || text.trim().length > 300) ? 'Use 3 to 300 characters.' : undefined)
  const detailsChanged = draft.title !== base.title || draft.summary !== base.summary
  const factsChanged = draft.category !== base.category || draft.level !== base.level || draft.minutes !== base.minutes || JSON.stringify(outcomes) !== JSON.stringify(written(base.outcomes))
  const lineChanged = draft.tagline.trim() !== base.tagline.trim()

  const { save } = useSaveable({
    label: 'Save course page',
    done: 'Course page saved.',
    dirty: canEditFacts && (detailsChanged || factsChanged || lineChanged),
    problem: !draft.title.trim()
      ? 'Give the course a title.'
      : (minutesError ?? (draft.outcomes.some(outcomeError) ? 'Each outcome needs 3 to 300 characters.' : outcomes.length > 12 ? `You have ${outcomes.length} outcomes. Keep the 12 that matter most.` : null)),
    discard,
    // Three checked functions; each part counts as saved as soon as it is, so a failure leaves only the rest.
    save: async () => {
      if (editable && detailsChanged) {
        // Only what changed, so that a change made elsewhere stays (issue 84). Labels left out of an older summary (above) count as one.
        await authoring.updateDetails(course.id, { title: draft.title !== base.title ? draft.title.trim() : undefined, summary: draft.summary !== course.summary ? draft.summary : undefined })
        markSaved({ title: draft.title, summary: draft.summary })
      }
      if (factsChanged) {
        await authoring.setFacts(course.id, { category: draft.category, level: draft.level, durationMinutes: minutes, outcomes })
        markSaved({ category: draft.category, level: draft.level, minutes: draft.minutes, outcomes: draft.outcomes })
      }
      if (isOwnerAdmin && lineChanged) {
        await authoring.setTagline(course.id, draft.tagline.trim())
        markSaved({ tagline: draft.tagline })
      }
    },
  })

  const words = course.modules.flatMap((m) => m.lessons).reduce((n, l) => n + (l.body.trim() ? l.body.trim().split(/\s+/).length : 0), 0)
  const reading = readingMinutes(words)
  const subjects = Object.keys(CATEGORY_STYLES)
  if (course.category && !subjects.includes(course.category)) subjects.push(course.category)

  // ---- Outcomes: one field each ------------------------------------------------------------------------------
  const rows = draft.outcomes.length > 0 ? draft.outcomes : canEditFacts ? [''] : []
  const [focusRow, setFocusRow] = useState<{ index: number } | null>(null)
  useEffect(() => {
    if (focusRow) document.getElementById(`outcome-${focusRow.index}`)?.focus()
  }, [focusRow])
  const setRows = (next: string[], focus?: number) => {
    edit({ outcomes: next })
    if (focus !== undefined) setFocusRow({ index: focus })
  }
  const swap = (from: number, to: number) => {
    const next = rows.slice()
    ;[next[from], next[to]] = [next[to], next[from]]
    setRows(next)
  }

  return (
    <form
      className={styles.contents}
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <section aria-labelledby="read-first" className={styles.panel}>
        <h2 id="read-first" className={styles.panelTitle}>
          What learners read first
        </h2>
        <p className={styles.panelText}>Shown on the course card and at the top of the course page.</p>
        {!editable && canEditFacts ? <Banner tone="info">The title and summary of a published course are changed with a correction, in Review and publish.</Banner> : null}
        <TextField id="course-title" label="Title" value={draft.title} disabled={!editable} maxLength={200} onChange={(e) => edit({ title: e.target.value })} />
        <TextField
          id="course-tagline"
          label="Short line"
          value={draft.tagline}
          maxLength={160}
          disabled={!canEditFacts || !isOwnerAdmin}
          hint={canEditFacts && !isOwnerAdmin ? 'Shown under the title. An admin writes it.' : `Shown under the title. ${draft.tagline.length} of 160 characters.`}
          onChange={(e) => edit({ tagline: e.target.value })}
        />
        <TextArea id="course-summary" label="Summary" optional rows={4} value={draft.summary} disabled={!editable} maxLength={2000} onChange={(e) => edit({ summary: e.target.value })} />
        <div className={styles.three}>
          <Select id="course-category" label="Subject" value={draft.category} disabled={!canEditFacts} onChange={(e) => edit({ category: e.target.value })} options={[{ value: '', label: 'Not set' }, ...subjects.map((name) => ({ value: name, label: name }))]} />
          <Select id="course-level" label="Level" value={draft.level} disabled={!canEditFacts} onChange={(e) => edit({ level: e.target.value })} options={[{ value: '', label: 'Not set' }, ...COURSE_LEVELS.map((name) => ({ value: name, label: name }))]} />
          <TextField id="course-minutes" label="Time in minutes" inputMode="numeric" value={draft.minutes} disabled={!canEditFacts} error={minutesError} onChange={(e) => edit({ minutes: e.target.value })} />
        </div>
        {reading > 0 ? <p className={styles.quiet}>The lesson text takes about {reading === 1 ? '1 minute' : `${reading} minutes`} to read. Add time for videos, activities and the quiz.</p> : null}
      </section>

      <section aria-labelledby="outcomes" className={styles.panel}>
        <h2 id="outcomes" className={styles.panelTitle}>
          What learners will be able to do
        </h2>
        <p className={styles.panelText}>{canEditFacts ? 'Start each one with a verb. 12 at most.' : rows.length === 0 ? 'Nothing written yet.' : 'Shown on the course page.'}</p>
        <ol className={styles.outcomes}>
          {rows.map((text, index) => (
            <li key={index}>
              <span className={styles.outcomeField}>
                <input
                  id={`outcome-${index}`}
                  type="text"
                  className={styles.input}
                  aria-label={`Outcome ${index + 1}`}
                  aria-invalid={outcomeError(text) ? true : undefined}
                  aria-describedby={outcomeError(text) ? `outcome-error-${index}` : undefined}
                  value={text}
                  disabled={!canEditFacts}
                  onChange={(e) => setRows(rows.map((o, i) => (i === index ? e.target.value : o)))}
                  onPaste={(e) => {
                    // A pasted list becomes one outcome for each line.
                    const lines = written(e.clipboardData.getData('text').split(/\r?\n/).map((line) => line.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, '')))
                    if (lines.length < 2) return
                    e.preventDefault()
                    setRows([...rows.slice(0, index), ...(text.trim() ? [text] : []), ...lines, ...rows.slice(index + 1)])
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
                    e.preventDefault()
                    if (!text.trim()) return
                    if (rows[index + 1]?.trim() === '') setFocusRow({ index: index + 1 })
                    else if (rows.length < 12) setRows([...rows.slice(0, index + 1), '', ...rows.slice(index + 1)], index + 1)
                  }}
                />
                {outcomeError(text) ? (
                  <span id={`outcome-error-${index}`} className={styles.needs}>
                    {outcomeError(text)}
                  </span>
                ) : null}
              </span>
              {canEditFacts ? (
                <ActionMenu
                  label={`Actions for outcome ${index + 1}`}
                  items={[
                    { label: 'Move up', disabled: index === 0, reason: 'It is the first one.', onSelect: () => swap(index, index - 1) },
                    { label: 'Move down', disabled: index === rows.length - 1, reason: 'It is the last one.', onSelect: () => swap(index, index + 1) },
                    { label: 'Remove', tone: 'danger', onSelect: () => setRows(rows.filter((_, i) => i !== index), Math.max(0, index - 1)) },
                  ]}
                />
              ) : null}
            </li>
          ))}
        </ol>
        {canEditFacts ? (
          <div>
            <Button variant="secondary" size="sm" iconStart="plus" disabled={rows.length >= 12} onClick={() => setRows([...rows, ''], rows.length)}>
              Add an outcome
            </Button>
          </div>
        ) : null}
      </section>
    </form>
  )
}

/** A10, 0030: files for the whole course, not for one lesson (a handbook, a syllabus). */
function CourseDocuments({ course, editable }: { course: AuthoringCourse; editable: boolean }) {
  const files = useResource(() => authoring.courseDocuments(course.id), `course-documents:${course.id}`)
  return (
    <section aria-labelledby={`course-documents-${course.id}`} className={styles.panel}>
      <h2 id={`course-documents-${course.id}`} tabIndex={-1} className={styles.panelTitle}>
        Course documents
      </h2>
      <p className={styles.panelText}>Files for the whole course. Files for one lesson are added in that lesson.</p>
      {files.state === 'loading' ? <LoadingBlock label="Loading course documents" rows={2} /> : null}
      {files.state === 'error' ? <ErrorBanner error={files.error} onRetry={files.reload} /> : null}
      {files.state === 'ready' ? (
        <FileList
          files={files.data.map((f) => ({ id: f.id, fileName: f.file_name, contentType: f.content_type, sizeBytes: f.size_bytes, downloadable: f.downloadable, storagePath: f.storage_path }))}
          editable={editable}
          readable
          addLabel="Add documents"
          kept="The course and its other files are kept."
          upload={(file, downloadable, onProgress) => authoring.uploadCourseDocument(course.id, file, downloadable, onProgress)}
          onChanged={files.reload}
        />
      ) : null}
    </section>
  )
}

/** 9.4 (A10): optional. A course without an image shows its artwork in AQS colours everywhere (task 8-2). */
function CoverImage({ course, editable, onChanged }: { course: AuthoringCourse; editable: boolean; onChanged: () => void }) {
  const { confirm, dialog } = useConfirm()
  const [saved, setSaved] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const run = useAction(async (work: () => Promise<unknown>, message: string) => {
    setSaved(null)
    await work()
    setSaved(message)
    onChanged()
  })
  // T8: a cover image lives in the public bucket only for public courses. After "Who can take this course"
  // changes, the saved image no longer fits, and publication would be refused until it is re-added or removed.
  const mismatch = course.thumbnailPath !== null && course.thumbnailPath.startsWith('course-thumbnails/') !== (course.visibility === 'public')
  return (
    <section aria-labelledby="cover-image-heading" className={styles.stackTight}>
      {dialog}
      <h2 id="cover-image-heading" tabIndex={-1} className={styles.asideTitle}>
        Cover image
      </h2>
      <p className={styles.quiet}>
        {!course.thumbnailPath ? 'Optional. Without one, the course shows this AQS artwork.' : publicThumbnailUrl(course.thumbnailPath) ? 'A cover image is set.' : 'A cover image is set. Only members see it.'}
      </p>
      {mismatch ? <Banner tone="warning">Who can take this course changed after the image was added. Add the image again, or remove it, before you propose the course.</Banner> : null}
      <ActionFeedback error={run.error} success={saved} />
      {editable ? (
        <>
          <div className={styles.row}>
            <Button variant="secondary" size="sm" needsConnection loading={run.busy} onClick={() => input.current?.click()}>
              {course.thumbnailPath ? 'Replace the image' : 'Add a cover image'}
            </Button>
            <input
              ref={input}
              id="thumbnail-file"
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void run.run(() => authoring.setThumbnail(course.id, file, Boolean(course.thumbnailPath)), 'Cover image added.')
              }}
            />
            {course.thumbnailPath ? (
              <Button
                needsConnection
                variant="text"
                size="sm"
                onClick={async () => {
                  if (await confirm(highImpact({ title: `Remove the cover image of “${course.title}”?`, happens: 'The course shows its artwork in AQS colours until a new image is added.', kept: 'The course and its content are kept.', canUndo: false, undo: "This can't be undone, but you can add an image again.", confirmLabel: 'Remove cover image' })))
                    void run.run(() => authoring.clearThumbnail(course.id), 'Cover image removed.')
                }}
              >
                Remove image
              </Button>
            ) : null}
          </div>
          <p className={styles.quiet}>PNG, JPEG or WebP, up to 5 MB.</p>
        </>
      ) : null}
    </section>
  )
}
