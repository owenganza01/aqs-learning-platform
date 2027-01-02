import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useBlocker, useLocation, type BlockerFunction, type Location } from 'react-router'
import { ConfirmDialog } from '../../components/ui'
import { isStartingDownload, setLeaveQuestion, UnsavedContext, type SaveUnsaved, type UnsavedRegistry } from '../unsaved-context'

/** True when going from one address to the other discards a form that stays while `keptAcross` changes. */
function discards(from: Location, to: Location, keptAcross: string | undefined) {
  if (from.pathname !== to.pathname) return true
  if (keptAcross === '*') return false
  if (!keptAcross) return from.search !== to.search
  const [a, b] = [from, to].map((location) => {
    const params = new URLSearchParams(location.search)
    params.delete(keptAcross)
    params.sort()
    return params.toString()
  })
  return a !== b
}

/** How to save all of these forms, each area once; nothing when one of them can't be saved from here. */
const saversOf = (forms: Array<{ save?: SaveUnsaved }>) => (forms.every((f) => f.save) ? [...new Set(forms.flatMap((f) => f.save ?? []))] : [])

/**
 * Asks before unsaved text is discarded: another lesson or tab (both are in the address), a link,
 * Back, signing out, and closing or refreshing the page (the browser's own question). When everything that
 * would be lost can be saved from here, "Save and continue" is offered first; a save that fails stays on the page.
 */
export function UnsavedChanges({
  children,
  title = 'Leave without saving?',
  message = "You have changes that aren't saved. If you leave now, they're lost.",
  leaveLabel = 'Leave without saving',
  stayLabel = 'Keep editing',
}: {
  children: ReactNode
  title?: string
  message?: string
  leaveLabel?: string
  stayLabel?: string
}) {
  const dirty = useRef(new Map<string, { keptAcross?: string; save?: SaveUnsaved }>())
  const answer = useRef<((leave: boolean) => void) | null>(null)
  const [asking, setAsking] = useState(false)
  const [savers, setSavers] = useState<SaveUnsaved[]>([])
  const [saving, setSaving] = useState(false)
  const here = useLocation()

  const registry = useMemo<UnsavedRegistry>(
    () => ({
      report: (id, isDirty, keptAcross, save) => {
        if (isDirty) dirty.current.set(id, { keptAcross, save })
        else dirty.current.delete(id)
      },
    }),
    [],
  )

  const blocker = useBlocker(
    useCallback<BlockerFunction>(
      ({ currentLocation: from, nextLocation: to }) => {
        const lost = [...dirty.current.values()].filter((form) => discards(from, to, form.keptAcross))
        if (lost.length > 0) setSavers(saversOf(lost))
        return lost.length > 0
      },
      [],
    ),
  )

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty.current.size === 0 || isStartingDownload()) return
      event.preventDefault()
      event.returnValue = '' // still needed by older browsers
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    setLeaveQuestion(() => {
      if (dirty.current.size === 0) return Promise.resolve(true)
      answer.current?.(false)
      setSavers(saversOf([...dirty.current.values()]))
      setAsking(true)
      return new Promise((resolve) => {
        answer.current = resolve
      })
    })
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      setLeaveQuestion(null)
      answer.current?.(false)
      answer.current = null
    }
  }, [])

  const settle = (leave: boolean) => {
    if (leave) {
      // What stays on screen is still unsaved.
      const to = blocker.state === 'blocked' && !answer.current ? blocker.location : null
      for (const [id, { keptAcross }] of [...dirty.current]) if (!to || discards(here, to, keptAcross)) dirty.current.delete(id)
    }
    answer.current?.(leave)
    answer.current = null
    setAsking(false)
    if (blocker.state !== 'blocked') return
    if (leave) blocker.proceed()
    else blocker.reset()
  }

  const saveAndLeave = async () => {
    setSaving(true)
    let saved = true
    for (const save of savers) saved = (await save()) && saved
    setSaving(false)
    settle(saved)
  }

  return (
    <UnsavedContext value={registry}>
      {children}
      <ConfirmDialog
        open={asking || blocker.state === 'blocked'}
        title={title}
        message={message}
        confirmLabel={leaveLabel}
        cancelLabel={stayLabel}
        instead={savers.length > 0 ? { label: 'Save and continue', busy: saving, onSelect: () => void saveAndLeave() } : undefined}
        onConfirm={() => settle(true)}
        onCancel={() => settle(false)}
      />
    </UnsavedContext>
  )
}
