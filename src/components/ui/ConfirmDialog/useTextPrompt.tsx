import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button } from '../Button/Button'
import { TextField } from '../FormField/FormField'
import styles from './ConfirmDialog.module.css'
import { trapTab } from './focus-trap'

export interface TextPromptOptions {
  title: string
  label: string
  confirmLabel: string
  initial?: string
  maxLength?: number
}

/**
 * Ask for one line of text: `const name = await ask({...})`, or null when cancelled. Render `dialog`
 * once in the component. Replaces window.prompt. Same <dialog> behaviour as ConfirmDialog; focus
 * starts in the field, Enter submits, and an empty answer cannot be submitted.
 */
export function useTextPrompt(): { ask: (options: TextPromptOptions) => Promise<string | null>; dialog: ReactNode } {
  const [options, setOptions] = useState<TextPromptOptions | null>(null)
  const [value, setValue] = useState('')
  const ref = useRef<HTMLDialogElement>(null)
  const resolver = useRef<((value: string | null) => void) | null>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (options && !dialog.open) dialog.showModal()
    if (!options && dialog.open) dialog.close()
  }, [options])

  const settle = (result: string | null) => {
    resolver.current?.(result)
    resolver.current = null
    setOptions(null)
  }

  const ask = (next: TextPromptOptions) => {
    resolver.current?.(null)
    setValue(next.initial ?? '')
    setOptions(next)
    return new Promise<string | null>((resolve) => {
      resolver.current = resolve
    })
  }

  const dialog = (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={titleId}
      onKeyDown={trapTab}
      onCancel={(event) => {
        event.preventDefault()
        settle(null)
      }}
    >
      {options ? (
        <form
          className={styles.body}
          onSubmit={(event) => {
            event.preventDefault()
            if (value.trim()) settle(value.trim())
          }}
        >
          <h2 id={titleId} className={styles.title}>
            {options.title}
          </h2>
          <TextField label={options.label} value={value} maxLength={options.maxLength} autoFocus onFocus={(e) => e.target.select()} onChange={(e) => setValue(e.target.value)} />
          <div className={styles.actions}>
            <Button variant="secondary" onClick={() => settle(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!value.trim()}>
              {options.confirmLabel}
            </Button>
          </div>
        </form>
      ) : null}
    </dialog>
  )
  return { ask, dialog }
}
