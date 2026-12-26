import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Button } from '../Button/Button'
import styles from '../ConfirmDialog/ConfirmDialog.module.css'
import { trapTab } from '../ConfirmDialog/focus-trap'

/**
 * A short form over the page (up to about five fields; longer work belongs on the page). The same <dialog>
 * behaviour as ConfirmDialog: the page behind it cannot be reached, Escape cancels, and focus returns to the
 * control that opened it. Give the field to start in `autoFocus`.
 */
export function FormDialog({
  title,
  description,
  submitLabel,
  tone = 'default',
  busy = false,
  disabled = false,
  onSubmit,
  onCancel,
  children,
}: {
  title: string
  /** What the action does, before the fields. */
  description?: ReactNode
  submitLabel: string
  /** `danger` for an action that can't be undone. */
  tone?: 'default' | 'danger'
  busy?: boolean
  disabled?: boolean
  onSubmit: () => void
  onCancel: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  useEffect(() => {
    const dialog = ref.current
    const before = document.activeElement as HTMLElement | null
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      dialog?.close()
      // The browser gives focus back only when the dialog closes before it leaves the page.
      if (before?.isConnected && (document.activeElement === document.body || document.activeElement === null)) before.focus()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onKeyDown={trapTab}
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
    >
      <form
        className={styles.body}
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy && !disabled) onSubmit()
        }}
      >
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        {description ? (
          <div id={descriptionId} className={styles.message}>
            {description}
          </div>
        ) : null}
        {children}
        <div className={styles.actions}>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" variant={tone === 'danger' ? 'danger' : 'primary'} loading={busy} disabled={disabled}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </dialog>
  )
}
