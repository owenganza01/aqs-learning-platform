import { useId, useState } from 'react'
import { Banner, Button, Icon } from '../../../components/ui'
import { cx } from '../../../lib/cx'
import { countOf } from '../../../lib/plural'
import { AppError } from '../../api'
import styles from '../shared/Lesson.module.css'
import { mediaUrl, type LessonContent } from '../../data/learning'
import { formatBytes } from '../../learner-model'

/*
 * The learner's list of downloadable files: lesson files on the lesson page (unchanged), and (A10)
 * course documents on the course page with the title "Course documents". Files that are not
 * downloadable are not listed, as on the lesson page (L7a); the database refuses them anyway.
 */
export function Attachments({ resources, title = 'Documents and attachments', narrow = false }: { resources: LessonContent['resources']; title?: string; /** In a side column: one file per row under a small heading. */ narrow?: boolean }) {
  const [error, setError] = useState<string | null>(null)
  // CM3-4: rendered on the page and in the mobile sheet, so the heading ID must be unique.
  const headingId = useId()
  const downloadable = resources.filter((r) => r.downloadable)
  if (downloadable.length === 0) return null
  return (
    <section className={cx(styles.section, narrow && styles.sectionNarrow)} aria-labelledby={headingId}>
      <h2 className={narrow ? styles.titleNarrow : 'text-section'} id={headingId}>
        {title} <span className={styles.count}>{countOf(downloadable.length, 'file')}</span>
      </h2>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <ul className={styles.attachments}>
        {downloadable.map((file) => (
          <li key={file.id} className={styles.attachment}>
            <span className={styles.attachmentText}>
              <span className={styles.attachmentName}>{file.fileName}</span>
              <span className={styles.attachmentMeta}>
                {file.contentType.split('/')[1]?.toUpperCase()} · {formatBytes(file.sizeBytes)}
              </span>
            </span>
            <Button needsConnection
              variant="text"
              className={styles.download}
              onClick={async () => {
                setError(null)
                try {
                  const signed = await mediaUrl('resource', file.id)
                  window.location.assign(signed.url)
                } catch (e) {
                  // 'rule': the server checked the file and it is not what its name says; trying again won't help.
                  setError(e instanceof AppError && e.kind === 'rule' ? e.message : 'The file could not be downloaded. Please try again.')
                }
              }}
            >
              <Icon name="download" size={18} label={`Download ${file.fileName}`} />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
