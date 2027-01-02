import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../lib/auth-context'
import { toAppError, type AppError } from './api'
import { dropKept, keep, keptGeneration, readKept } from './kept-data'

export type Resource<T> =
  | { state: 'loading'; data: undefined; error: undefined; reload: () => void }
  | { state: 'ready'; data: T; error: undefined; /** The last reload failed; `data` is from before it. */ reloadError?: AppError; reload: () => void }
  | { state: 'error'; data: undefined; error: AppError; reload: () => void }

/**
 * Load data for a page. `key` identifies the request: when it changes, the data is loaded
 * again and any answer to an older request is ignored. `reload()` loads the same key again,
 * keeping the current data on screen until the new answer arrives. With `keepOnReloadError`, a
 * reload that fails also keeps it and reports `reloadError`: use it where people type (WP-1).
 * `keepAs` names data worth showing again when the person returns (WP-3, kept-data.ts): it appears
 * at once and is always refreshed. Use it for lists and dashboards, not where people edit or act
 * on rows. Two pages may share a name only if they load the same thing for the same key.
 */
export function useResource<T>(
  load: () => Promise<T>,
  key: string,
  { keepOnReloadError = false, keepAs }: { keepOnReloadError?: boolean; keepAs?: string } = {},
): Resource<T> {
  const person = useAuth().session?.user.id ?? null
  const keptKey = keepAs && person ? `${keepAs}|${key}` : null
  // Read once per key, so a change made elsewhere never blanks a page that is already showing it.
  const before = useMemo(() => (keptKey && person ? readKept(person, keptKey) : null), [keptKey, person])
  const [snapshot, setSnapshot] = useState<{ key: string; data?: T; error?: AppError; reloadError?: AppError } | null>(null)
  const [nonce, setNonce] = useState(0)
  const loadRef = useRef(load)
  useLayoutEffect(() => {
    loadRef.current = load
  })

  useEffect(() => {
    let current = true
    const started = keptGeneration()
    loadRef.current().then(
      (data) => {
        if (!current) return
        if (keptKey && person) keep(person, keptKey, data, started)
        setSnapshot({ key, data })
      },
      (error) => {
        if (!current) return
        if (keptKey) dropKept(keptKey)
        setSnapshot((previous) =>
          keepOnReloadError && previous?.key === key && !previous.error
            ? { ...previous, reloadError: toAppError(error) }
            : { key, error: toAppError(error) },
        )
      },
    )
    return () => {
      current = false
    }
  }, [key, nonce, keepOnReloadError, keptKey, person])

  const reload = useCallback(() => setNonce((n) => n + 1), [])

  if (!snapshot || snapshot.key !== key) {
    if (before) return { state: 'ready', data: before.data as T, error: undefined, reload }
    return { state: 'loading', data: undefined, error: undefined, reload }
  }
  if (snapshot.error) return { state: 'error', data: undefined, error: snapshot.error, reload }
  return { state: 'ready', data: snapshot.data as T, error: undefined, reloadError: snapshot.reloadError, reload }
}

/**
 * "Try again" in a notice that goes away once it works: the button goes with it, so the focus moves to the page.
 * If it fails again, the button stays and keeps the focus.
 */
export function useTryAgain(works: boolean, reload: () => void) {
  const pressed = useRef(false)
  useEffect(() => {
    if (!works || !pressed.current) return
    pressed.current = false
    if (document.activeElement === document.body || document.activeElement === null) document.getElementById('main-content')?.focus({ preventScroll: true })
  }, [works])
  return () => {
    pressed.current = true
    reload()
  }
}

/** Run an action (a write) with busy and error state for a button or form. */
export function useAction<A extends unknown[], R>(action: (...args: A) => Promise<R>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<AppError | null>(null)
  const run = useCallback(
    async (...args: A): Promise<{ ok: true; value: R } | { ok: false; value?: undefined }> => {
      setBusy(true)
      setError(null)
      try {
        return { ok: true, value: await action(...args) }
      } catch (caught) {
        setError(toAppError(caught))
        return { ok: false }
      } finally {
        setBusy(false)
      }
    },
    [action],
  )
  return { run, busy, error, clearError: () => setError(null) }
}
