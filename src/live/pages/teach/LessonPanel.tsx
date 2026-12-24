import { useState } from 'react'
import { Badge, Banner, Button, ButtonLink, Card, CardHeader, TextArea, TextField, highImpact, useConfirm } from '../../../components/ui'
import base from '../../../pages/InstructorCoursePage.module.css'
import { FocusOnOpen } from '../../components/FocusOnOpen'
import { ActionFeedback } from '../../components/States'
import { authoring, type AuthoringCourse, type AuthoringLesson } from '../../data/authoring'
import type { CaptionStatus } from '../../data/video'
import { formatBytes, LESSON_TYPE_LABEL } from '../../learner-model'
import { DocumentUpload } from '../../components/DocumentUpload/DocumentUpload'
import { previewKind, typeLabel } from '../../components/DocumentUpload/document-files'
import { openFile } from './open-file'
import { useUnsavedChanges } from '../../unsaved-context'
import { useDraft } from '../../useDraft'
import { useAction, type Resource } from '../../useResource'
import styles from './CourseEditor.module.css'
import { VideoSection } from './VideoSection'

/*
 * Lesson editor (the approved builder's right-hand card). Lesson text is plain text: blank
 * lines make paragraphs and web addresses become links. The design's "Required to complete"
 * switch is not shown: every lesson is required (L6). Uploads go to the exact path the
 * database issues and only while the course is an editable draft (0010). The video section
 * (VideoSection.tsx) follows D39: AQS review and YouTube for public courses, stored video with
 * confirmed captions for organisation-only courses.
 */

export function LessonPanel({
  course,
  lesson,
  captions,
  editable,
  quizPath,
  justAdded,
  onOpened,
  onChanged,
}: {
  course: AuthoringCourse
  lesson: AuthoringLesson
  captions: Resource<CaptionStatus[]>
  editable: boolean
  quizPath: string
  /** WP-4: opened because it was just added, so focus goes to its text (a quiz: to the quiz builder link). */
  justAdded: boolean
  onOpened: () => void
  onChanged: () => void
}) {
  const { draft, base: savedText, dirty, edit, markSaved } = useDraft({ title: lesson.title, body: lesson.body })
  const release = useUnsavedChanges(editable && dirty)
  const [downloadable, setDownloadable] = useState(true)
  const [saved, setSaved] = useState<string | null>(null)
  // CM3-1 (G16): one accessible confirmation instead of window.confirm.
  const { confirm, dialog } = useConfirm()
  const run = useAction(async (work: () => Promise<unknown>, message: string) => {
    await work()
    setSaved(message)
    onChanged()
  })
  // A10: preview and download are reads; they never reload the course.
  const opening = useAction((id: string, view: boolean) => openFile(id, view))
  const change = (changes: Partial<typeof draft>) => {
    setSaved(null)
    edit(changes)
  }

  return (
    <Card as="section" padding="md" aria-label="Lesson editor" className={base.editor}>
      {dialog}
      {justAdded ? <FocusOnOpen target={lesson.type === 'quiz' ? `quiz-${lesson.id}` : `body-${lesson.id}`} onDone={onOpened} /> : null}
      <CardHeader title="Lesson editor" subtitle={`${LESSON_TYPE_LABEL[lesson.type]} lesson`} headingLevel="h2" size="md" />
      <ActionFeedback error={run.error} success={saved} />

      <form
        className={base.fields}
        onSubmit={async (event) => {
          event.preventDefault()
          setSaved(null)
          await run.run(async () => {
            if (draft.title !== savedText.title) {
              await authoring.renameLesson(lesson.id, draft.title.trim())
              markSaved({ title: draft.title })
            }
            if (lesson.type !== 'quiz' && draft.body !== savedText.body) {
              await authoring.setBody(lesson.id, draft.body)
              markSaved({ body: draft.body })
            }
          }, 'Lesson saved.')
        }}
      >
        <TextField id={`title-${lesson.id}`} label="Lesson title" value={draft.title} disabled={!editable} maxLength={200} onChange={(e) => change({ title: e.target.value })} />
        {lesson.type !== 'quiz' ? (
          <TextArea
            id={`body-${lesson.id}`}
            label={lesson.type === 'video' ? 'Description' : 'Lesson text'}
            hint="Plain text. Leave a blank line between paragraphs."
            rows={lesson.type === 'video' ? 4 : 12}
            value={draft.body}
            disabled={!editable}
            maxLength={200000}
            onChange={(e) => change({ body: e.target.value })}
          />
        ) : null}
        {editable ? (
          <div className={styles.row}>
            <Button type="submit" variant="secondary" loading={run.busy} disabled={!dirty}>
              Save lesson
            </Button>
            <Button needsConnection
              variant="text"
              onClick={async () => {
                const ok = await confirm(
                  highImpact({
                    title: `Delete the lesson “${lesson.title}”?`,
                    happens: 'It is removed from the course with its content, files and quiz.',
                    kept: 'The rest of the course is kept.',
                    canUndo: false,
                    confirmLabel: 'Delete lesson',
                  }),
                )
                if (ok) {
                  void run.run(async () => {
                    await authoring.deleteLesson(lesson.id)
                    release()
                  }, 'Lesson deleted.')
                }
              }}
            >
              Delete lesson
            </Button>
          </div>
        ) : null}
      </form>

      {lesson.type === 'quiz' ? (
        <section className={base.quizSection} aria-label="Quiz">
          <h3 className={base.quizHeading}>Quiz</h3>
          <p className={styles.muted}>{lesson.quizId ? 'Questions, answers and settings.' : 'No questions yet.'}</p>
          <ButtonLink id={`quiz-${lesson.id}`} to={quizPath} variant="secondary" size="sm">
            Open quiz builder<span className="visually-hidden"> for {lesson.title}</span>
          </ButtonLink>
        </section>
      ) : null}

      {lesson.type === 'video' ? <VideoSection course={course} lesson={lesson} captions={captions} editable={editable} onChanged={onChanged} /> : null}

      {lesson.type !== 'quiz' ? (
        <section className={base.materials} aria-labelledby={`materials-${lesson.id}`}>
          <h3 id={`materials-${lesson.id}`} tabIndex={-1} className={base.sectionTitle}>
            Upload materials
          </h3>
          {editable ? (
            <DocumentUpload upload={(file, onProgress) => authoring.addResource(lesson.id, file, downloadable, onProgress)} onUploaded={onChanged}>
              <label className={styles.row}>
                <input type="checkbox" checked={downloadable} onChange={(e) => setDownloadable(e.target.checked)} />
                <span>Learners may download new files</span>
              </label>
            </DocumentUpload>
          ) : null}
          {opening.error ? <Banner tone="danger">{opening.error.message}</Banner> : null}
          {lesson.resources.length > 0 ? (
            <ul className={base.fileList}>
              {lesson.resources.map((file) => (
                <li key={file.id} className={base.file}>
                  <span>{file.fileName}</span>
                  <span className={base.fileMeta}>
                    {typeLabel(file.contentType, file.fileName)} · {formatBytes(file.sizeBytes)} ·{' '}
                    {file.downloadable ? <Badge tone="success">Downloadable</Badge> : <Badge>Not downloadable</Badge>}
                    {previewKind(file.contentType) ? (
                      <Button needsConnection variant="text" size="sm" onClick={() => void opening.run(file.id, true)}>
                        Preview<span className="visually-hidden"> {file.fileName}</span>
                      </Button>
                    ) : null}
                    <Button needsConnection variant="text" size="sm" onClick={() => void opening.run(file.id, false)}>
                      Download<span className="visually-hidden"> {file.fileName}</span>
                    </Button>
                    {editable ? (
                      <>
                        {' '}
                        <Button
                          variant="text"
                          size="sm"
                          onClick={() => run.run(() => authoring.updateResource(file.id, file.fileName, !file.downloadable), 'File updated.')}
                        >
                          {file.downloadable ? 'Stop downloads' : 'Allow downloads'}
                        </Button>
                        <Button needsConnection
                          variant="text"
                          size="sm"
                          onClick={async () => {
                            if (await confirm(highImpact({ title: `Remove ${file.fileName}?`, happens: 'Learners will no longer see this file.', kept: 'The lesson and its other files are kept.', canUndo: false, undo: "This can't be undone, but you can upload the file again.", confirmLabel: 'Remove file' })))
                              void run.run(() => authoring.deleteResource(file.id, file.storagePath), 'File removed.')
                          }}
                        >
                          Remove<span className="visually-hidden"> {file.fileName}</span>
                        </Button>
                      </>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.muted}>No files.</p>
          )}
        </section>
      ) : null}

      {lesson.type === 'reading' && course.visibility === 'public' ? (
        <section className={base.materials} aria-label="Preview">
          <h3 className={base.sectionTitle}>Public preview</h3>
          <p className={styles.muted}>
            {lesson.isPreview
              ? 'Approved: anyone can read this lesson on the course page.'
              : lesson.previewRequested
                ? 'Requested. The course approver approves previews together with publication.'
                : 'Let visitors read this lesson before enrolling. Needs the approver’s approval.'}
          </p>
          {editable ? (
            lesson.previewRequested || lesson.isPreview ? (
              <Button variant="text" size="sm" onClick={() => run.run(() => authoring.removePreview(lesson.id), 'Preview removed.')}>
                Remove preview
              </Button>
            ) : (
              <Button variant="neutral" size="sm" onClick={() => run.run(() => authoring.requestPreview(lesson.id), 'Preview requested.')}>
                Request preview
              </Button>
            )
          ) : null}
        </section>
      ) : null}

      {!editable && course.status === 'published' ? (
        <Banner tone="info">This course is published. Fix typos, formatting or broken links with a correction (below).</Banner>
      ) : null}
    </Card>
  )
}
