import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Banner, Button } from '../../../components/ui'
import { cx } from '../../../lib/cx'
import { toAppError } from '../../api'
import { SaveContext, type SaveEntry, type SaveRegistry } from './save-context'
import styles from './SaveBar.module.css'

type Shown = { label: string; dirty: boolean; problem: string | null }

/**
 * Holds the forms of one area and shows their save bar under them, at the bottom of the screen while there is
 * something to save. Ctrl+S (Cmd+S) saves too. When one form fails, the others are still saved, what was typed
 * stays, and the bar says why.
 */
export function SaveArea({
  children,
  onSaved,
  onUnsaved,
  about,
  className,
  barClassName,
}: {
  children: ReactNode
  /** Reads the page's data again after a save. */
  onSaved: () => void
  /** Told whether the area holds text that is not saved. */
  onUnsaved?: (unsaved: boolean) => void
  /** Whatever else the person can change beside the text, such as the outline's order. When it changes, "Lesson saved." would seem to be about that, so it goes. */
  about?: string
  className?: string
  barClassName?: string
}) {
  const entries = useRef(new Map<string, { current: SaveEntry }>())
  const [shown, setShown] = useState<Record<string, Shown>>({})
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [shownAbout, setShownAbout] = useState(about)
  if (about !== shownAbout) {
    setShownAbout(about)
    setMessage(null)
  }
  const saving = useRef(false)
  const after = useRef(onSaved)
  useEffect(() => {
    after.current = onSaved
  })

  const save = useCallback(async () => {
    if (saving.current) return false
    const dirty = [...entries.current.values()].filter((e) => e.current.dirty)
    if (dirty.length === 0) return true
    saving.current = true
    setBusy(true)
    setErrors([])
    setMessage(null)
    const done: string[] = []
    const failed: string[] = []
    for (const entry of dirty) {
      const { problem, reveal, save: work, done: text } = entry.current
      if (problem) {
        if (failed.length === 0) reveal?.()
        failed.push(problem)
        continue
      }
      try {
        await work()
        done.push(text)
      } catch (caught) {
        if (failed.length === 0) reveal?.()
        failed.push(toAppError(caught).message)
      }
    }
    saving.current = false
    setBusy(false)
    setErrors(failed)
    setMessage(done.length > 0 ? done.join(' ') : null)
    if (done.length > 0) after.current()
    return failed.length === 0
  }, [])

  const registry = useMemo<SaveRegistry>(
    () => ({
      register: (id, entry) => {
        entries.current.set(id, entry)
        return () => {
          entries.current.delete(id)
          setShown((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id)))
        }
      },
      report: (id, state) => {
        setShown((all) => ({ ...all, [id]: state }))
        // A confirmation or an error is about the text as it was: the next edit ends it.
        if (state.dirty && !saving.current) {
          setMessage(null)
          setErrors([])
        }
      },
      save,
    }),
    [save],
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 's' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      void save()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [save])

  const waiting = Object.values(shown).filter((s) => s.dirty)
  const unsaved = waiting.length > 0
  useEffect(() => onUnsaved?.(unsaved), [onUnsaved, unsaved])
  // Save and Discard leave with the last change, and a question during a save can't give the focus back to the busy
  // button; keyboard focus then goes to the bar's message, not nowhere.
  const text = useRef<HTMLParagraphElement>(null)
  const pressed = useRef(false)
  const finished = waiting.length === 0 && !busy
  useEffect(() => {
    if (!pressed.current || busy) return
    if (finished) pressed.current = false
    if (document.activeElement === document.body || document.activeElement === null) text.current?.focus()
  }, [finished, busy])
  const visible = waiting.length > 0 || busy || errors.length > 0 || message !== null

  return (
    <SaveContext value={registry}>
      <div className={className}>{children}</div>
      <div className={cx(styles.bar, barClassName)} data-visible={visible || undefined} role="group" aria-label="Save changes">
        {errors.length > 0 ? (
          <div className={styles.errors}>
            <Banner tone="danger">{errors.join(' ')}</Banner>
          </div>
        ) : null}
        <p ref={text} tabIndex={-1} className={styles.text} role="status" aria-atomic="true">
          {waiting.length === 0 || busy ? (message ?? '') : message ? `${message} The rest is not saved yet.` : 'Unsaved changes'}
        </p>
        {waiting.length > 0 || busy ? (
          <div className={styles.actions}>
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => {
                pressed.current = true
                for (const entry of entries.current.values()) if (entry.current.dirty) entry.current.discard()
                setErrors([])
                setMessage('Changes discarded.')
              }}
            >
              Discard
            </Button>
            <Button
              size="sm"
              loading={busy}
              onClick={() => {
                pressed.current = true
                void save()
              }}
            >
              {waiting.length > 1 ? `Save ${waiting.length} changes` : (waiting[0]?.label ?? 'Save')}
            </Button>
          </div>
        ) : null}
      </div>
    </SaveContext>
  )
}
