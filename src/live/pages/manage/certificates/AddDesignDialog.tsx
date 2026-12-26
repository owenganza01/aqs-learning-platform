import { useState } from 'react'
import { FormDialog, Select, TextField } from '../../../../components/ui'
import { closestPageSize, PAGE_SIZES, templateFileCheck } from '../../../certificate-model'
import { ActionFeedback } from '../../../components/States'
import { uploadTemplate } from '../../../data/certificates'
import { useUnsavedChanges } from '../../../unsaved-context'
import { useAction } from '../../../useResource'
import styles from './Certificates.module.css'

/** The shape of an image file (width and height), or null when the browser can't read it. */
async function shapeOf(file: File): Promise<{ width: number; height: number } | null> {
  try {
    const image = await createImageBitmap(file)
    const shape = { width: image.width, height: image.height }
    image.close()
    return shape.width > 0 && shape.height > 0 ? shape : null
  } catch {
    return null
  }
}

/** Adds the organization's own certificate design. The page size follows the file, so it is only asked for an image. */
export function AddDesignDialog({ orgId, onAdded, onClose }: { orgId: string; onAdded: (id: string) => void; onClose: () => void }) {
  const [name, setName] = useState('')
  const [pageSize, setPageSize] = useState<string>(PAGE_SIZES[0].value)
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const release = useUnsavedChanges(file !== null)
  const upload = useAction(async () => {
    if (!file) return
    const page = PAGE_SIZES.find((p) => p.value === pageSize) ?? PAGE_SIZES[0]
    const id = await uploadTemplate(orgId, name.trim() || file.name.replace(/\.[^.]+$/, ''), file, page)
    release()
    onAdded(id)
  })

  const choose = async (chosen: File | null) => {
    if (!chosen) return
    const check = templateFileCheck(chosen)
    if ('error' in check) {
      setFile(null)
      setFileError(check.error)
      return
    }
    setFileError(null)
    setFile(chosen)
    if (check.kind === 'pdf') return
    const shape = await shapeOf(chosen)
    if (shape) setPageSize(closestPageSize(shape.width, shape.height))
  }

  return (
    <FormDialog
      title="Add a certificate design"
      description="Use your own design, made in any program. Leave space on it for the learner’s name and the other details."
      submitLabel="Add design"
      busy={upload.busy}
      disabled={!file}
      onSubmit={() => void upload.run()}
      onCancel={onClose}
    >
      <div className={styles.field}>
        <label className={styles.drop} data-invalid={fileError ? true : undefined}>
          <strong>{file ? file.name : 'Choose your design'}</strong>
          <span className={styles.quiet}>{file ? 'Choose another file' : 'PDF, PNG or JPEG, up to 10 MB. For a PDF, the first page is used.'}</span>
          <input
            type="file"
            accept="application/pdf,image/png,image/jpeg"
            aria-label="Design file"
            className="visually-hidden"
            autoFocus
            disabled={upload.busy}
            aria-invalid={fileError ? true : undefined}
            aria-describedby="design-file-error"
            onChange={(event) => {
              void choose(event.target.files?.[0] ?? null)
              event.target.value = ''
            }}
          />
        </label>
        <p id="design-file-error" role="alert" className={styles.problem}>
          {fileError}
        </p>
      </div>
      <TextField id="design-name" label="Name" value={name} maxLength={120} optional hint="Only your admins see it. For example: Standard certificate 2026" onChange={(e) => setName(e.target.value)} />
      {file && file.type !== 'application/pdf' ? (
        <Select id="design-page-size" label="Page size" value={pageSize} onChange={(e) => setPageSize(e.target.value)} options={PAGE_SIZES.map((p) => ({ value: p.value, label: p.label }))} />
      ) : null}
      <ActionFeedback error={upload.error} />
    </FormDialog>
  )
}
