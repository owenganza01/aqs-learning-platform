import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useBlocker, type BlockerFunction } from 'react-router'
import { ConfirmDialog } from '../../components/ui'
import { isStartingDownload, setLeaveQuestion, UnsavedContext, type UnsavedRegistry } from '../unsaved-context'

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
  const dirty = useRef(new Set<string>())
  const answer = useRef<((leave: boolean) => void) | null>(null)
  const [asking, setAsking] = useState(false)

  const registry = useMemo<UnsavedRegistry>(
    () => ({
      report: (id, isDirty) => {
        if (isDirty) dirty.current.add(id)
        else dirty.current.delete(id)
      },
    }),
    [],
  )

  const blocker = useBlocker(
    useCallback<BlockerFunction>(
      ({ currentLocation: from, nextLocation: to }) => dirty.current.size > 0 && (from.pathname !== to.pathname || from.search !== to.search),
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
    if (leave) dirty.current.clear()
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
