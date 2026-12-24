import { useEffect } from 'react'

/** Moves focus to the element with this ID once, when the form or panel around it opens (WP-4). */
export function FocusOnOpen({ target, onDone }: { target: string; onDone?: () => void }) {
  useEffect(() => {
    document.getElementById(target)?.focus()
    onDone?.()
    // Once, on opening: later changes of the callback must not move focus again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target])
  return null
}
