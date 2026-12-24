import { useState } from 'react'
import { Badge, Banner, Button, Card, CardHeader, highImpact, useConfirm } from '../../../components/ui'
import base from '../../../pages/InstructorCoursePage.module.css'
import { ActionFeedback, LoadingBlock } from '../../components/States'
import { DocumentUpload } from '../../components/DocumentUpload/DocumentUpload'
import { previewKind, typeLabel } from '../../components/DocumentUpload/document-files'
import { authoring, type AuthoringCourse } from '../../data/authoring'
import { formatBytes } from '../../learner-model'
import { useAction, useResource } from '../../useResource'
import styles from './CourseEditor.module.css'
import { openFile } from './open-file'

/*
 * A10 (second half): documents for the whole course, not one lesson (a handbook, a syllabus).
 * Reference for Franco, prepared by Claude on 1 December 2026; needs migration 0030 (reference on
 * be/a10-course-documents). No Figma frame exists: it reuses the lesson "Upload materials" section as it
 * is (same upload control, list, badges, preview, download, allow/stop downloads and remove), in a card
 * on the course editor's Details tab. The database decides who may add, see and open each file.
 */
export function CourseDocumentsPanel({ course, editable }: { course: AuthoringCourse; editable: boolean }) {
  const files = useResource(() => authoring.courseDocuments(course.id), `course-documents:${course.id}`)
  const [downloadable, setDownloadable] = useState(true)
  const [saved, setSaved] = useState<string | null>(null)
  const { confirm, dialog } = useConfirm()
  const run = useAction(async (work: () => Promise<unknown>, message: string) => {
    await work()
    setSaved(message)
    files.reload()
  })
  const opening = useAction((id: string, view: boolean) => openFile(id, view))

  return (
    <Card as="section" padding="md" aria-labelledby={`course-documents-${course.id}`}>
      {dialog}
      <CardHeader title="Course documents" subtitle="Files for the whole course, such as a handbook or a syllabus" headingLevel="h2" size="md" />
      <h3 id={`course-documents-${course.id}`} tabIndex={-1} className="visually-hidden">
        Course documents
      </h3>
      <ActionFeedback error={run.error} success={saved} />
      {editable ? (
        <DocumentUpload upload={(file, onProgress) => authoring.uploadCourseDocument(course.id, file, downloadable, onProgress)} onUploaded={files.reload}>
          <label className={styles.row}>
            <input type="checkbox" checked={downloadable} onChange={(e) => setDownloadable(e.target.checked)} />
            <span>Learners may download new files</span>
          </label>
        </DocumentUpload>
      ) : null}
      {opening.error ? <Banner tone="danger">{opening.error.message}</Banner> : null}
      {files.state === 'loading' ? (
        <LoadingBlock label="Loading course documents" rows={2} />
      ) : files.state === 'error' ? (
        <Banner tone="danger">{files.error.message}</Banner>
      ) : files.data.length > 0 ? (
        <ul className={base.fileList}>
          {files.data.map((file) => (
            <li key={file.id} className={base.file}>
              <span>{file.file_name}</span>
              <span className={base.fileMeta}>
                {typeLabel(file.content_type, file.file_name)} · {formatBytes(file.size_bytes)} ·{' '}
                {file.downloadable ? <Badge tone="success">Downloadable</Badge> : <Badge>Not downloadable</Badge>}
                {previewKind(file.content_type) ? (
                  <Button needsConnection variant="text" size="sm" onClick={() => void opening.run(file.id, true)}>
                    Preview<span className="visually-hidden"> {file.file_name}</span>
                  </Button>
                ) : null}
                <Button needsConnection variant="text" size="sm" onClick={() => void opening.run(file.id, false)}>
                  Download<span className="visually-hidden"> {file.file_name}</span>
                </Button>
                {editable ? (
                  <>
                    {' '}
                    <Button variant="text" size="sm" onClick={() => run.run(() => authoring.updateResource(file.id, file.file_name, !file.downloadable), 'File updated.')}>
                      {file.downloadable ? 'Stop downloads' : 'Allow downloads'}
                    </Button>
                    <Button
                      needsConnection
                      variant="text"
                      size="sm"
                      onClick={async () => {
                        if (await confirm(highImpact({ title: `Remove ${file.file_name}?`, happens: 'Learners will no longer see this file.', kept: 'The course and its other files are kept.', canUndo: false, undo: "This can't be undone, but you can upload the file again.", confirmLabel: 'Remove file' })))
                          void run.run(() => authoring.deleteResource(file.id, file.storage_path), 'File removed.')
                      }}
                    >
                      Remove<span className="visually-hidden"> {file.file_name}</span>
                    </Button>
                  </>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>No course documents.</p>
      )}
    </Card>
  )
}
