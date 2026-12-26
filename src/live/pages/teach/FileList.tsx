import { useState } from 'react'
import { ActionMenu, Badge, Banner, Icon, highImpact, useConfirm, type MenuAction } from '../../../components/ui'
import { ActionFeedback } from '../../components/States'
import { DocumentUpload, type UploadOne } from '../../components/DocumentUpload/DocumentUpload'
import { previewKind, typeLabel } from '../../components/DocumentUpload/document-files'
import { authoring } from '../../data/authoring'
import { formatBytes } from '../../learner-model'
import { useAction } from '../../useResource'
import { openFile } from './open-file'
import styles from './Workspace.module.css'

export type CourseFile = { id: string; fileName: string; contentType: string; sizeBytes: number; downloadable: boolean; storagePath: string }

/**
 * The files of a lesson or of the whole course (Figma page 12, J1 and J4): one card for each file with one
 * menu, and one button to add more. Files can also be dropped on the list. The database decides who may add,
 * see and open each file; opening one never reloads the course (A10).
 */
export function FileList({
  files,
  editable,
  readable,
  addLabel,
  kept,
  upload,
  onChanged,
}: {
  files: CourseFile[]
  editable: boolean
  /** May open the files, not only see that they exist. */
  readable: boolean
  addLabel: string
  /** What a removal leaves as it is: "The lesson and its other files are kept." */
  kept: string
  upload: (file: File, downloadable: boolean, onProgress: (fraction: number) => void) => ReturnType<UploadOne>
  onChanged: () => void
}) {
  const [downloadable, setDownloadable] = useState(true)
  const [saved, setSaved] = useState<string | null>(null)
  const { confirm, dialog } = useConfirm()
  const run = useAction(async (work: () => Promise<unknown>, message: string) => {
    setSaved(null)
    await work()
    setSaved(message)
    onChanged()
  })
  const opening = useAction((id: string, view: boolean) => openFile(id, view))

  const actions = (file: CourseFile): MenuAction[] => [
    ...(previewKind(file.contentType) ? [{ label: 'Open', onSelect: () => void opening.run(file.id, true) }] : []),
    { label: 'Download', onSelect: () => void opening.run(file.id, false) },
    ...(editable
      ? [
          {
            label: file.downloadable ? 'Stop learners downloading it' : 'Let learners download it',
            onSelect: () => void run.run(() => authoring.updateResource(file.id, file.fileName, !file.downloadable), 'File updated.'),
          },
          {
            label: 'Remove file…',
            tone: 'danger' as const,
            onSelect: async () => {
              if (await confirm(highImpact({ title: `Remove ${file.fileName}?`, happens: 'Learners will no longer see this file.', kept, canUndo: false, undo: "This can't be undone, but you can upload the file again.", confirmLabel: 'Remove file' })))
                void run.run(() => authoring.deleteResource(file.id, file.storagePath), 'File removed.')
            },
          },
        ]
      : []),
  ]

  return (
    <div className={styles.stackTight}>
      {dialog}
      {files.length > 0 ? (
        <ul className={styles.files}>
          {files.map((file) => (
            <li key={file.id} className={styles.file}>
              <Icon name="fileText" size={18} />
              <span className={styles.fileText}>
                <span className={styles.fileName}>{file.fileName}</span>
                <span className={styles.quiet}>
                  {typeLabel(file.contentType, file.fileName)}, {formatBytes(file.sizeBytes)}
                </span>
                {file.downloadable ? null : (
                  <span>
                    <Badge>Learners can’t download it</Badge>
                  </span>
                )}
              </span>
              {readable ? <ActionMenu label={`Actions for ${file.fileName}`} items={actions(file)} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.quiet}>No files.</p>
      )}
      {opening.error ? <Banner tone="danger">{opening.error.message}</Banner> : null}
      <ActionFeedback error={run.error} success={saved} />
      {editable ? (
        <DocumentUpload compact buttonLabel={addLabel} upload={(file, onProgress) => upload(file, downloadable, onProgress)} onUploaded={onChanged}>
          <label className={styles.check}>
            <input type="checkbox" checked={downloadable} onChange={(e) => setDownloadable(e.target.checked)} />
            <span>Learners may download these files</span>
          </label>
        </DocumentUpload>
      ) : null}
    </div>
  )
}
