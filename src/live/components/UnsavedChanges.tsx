import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useBlocker, useLocation, type BlockerFunction, type Location } from 'react-router'
import { ConfirmDialog } from '../../components/ui'
import { isStartingDownload, setLeaveQuestion, UnsavedContext, type UnsavedRegistry } from '../unsaved-context'

/** True when going from one address to the other discards a form that stays while `keptAcross` changes. */
function discards(from: Location, to: Location, keptAcross: string | undefined) {
  if (from.pathname !== to.pathname) return true
  if (!keptAcross) return from.search !== to.search
  const [a, b] = [from, to].map((location) => {
    const params = new URLSearchParams(location.search)
    params.delete(keptAcross)
    params.sort()
    return params.toString()
  })
  return a !== b
}

/**
 * Asks before unsaved text is discarded: another lesson or tab (both are in the address), a link,
 * Back, signing out, and closing or refreshing the page (the browser's own question).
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
  const dirty = useRef(new Map<string, string | undefined>())
  const answer = useRef<((leave: boolean) => void) | null>(null)
  const [asking, setAsking] = useState(false)
  const here = useLocation()

  const registry = useMemo<UnsavedRegistry>(
    () => ({
      report: (id, isDirty, keptAcross) => {
        if (isDirty) dirty.current.set(id, keptAcross)
        else dirty.current.delete(id)
      },
    }),
    [],
  )

  const blocker = useBlocker(
    useCallback<BlockerFunction>(
      ({ currentLocation: from, nextLocation: to }) => [...dirty.current.values()].some((keptAcross) => discards(from, to, keptAcross)),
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
      for (const [id, keptAcross] of [...dirty.current]) if (!to || discards(here, to, keptAcross)) dirty.current.delete(id)
    }
    answer.current?.(leave)
    answer.current = null
    setAsking(false)
    if (blocker.state !== 'blocked') return
    if (leave) blocker.proceed()
    else blocker.reset()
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
        onConfirm={() => settle(true)}
        onCancel={() => settle(false)}
      />
    </UnsavedContext>
  )
}
