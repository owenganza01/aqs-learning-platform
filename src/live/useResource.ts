import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toAppError, type AppError } from './api'

export type Resource<T> =
  | { state: 'loading'; data: undefined; error: undefined; reload: () => void }
  | { state: 'ready'; data: T; error: undefined; /** The last reload failed; `data` is from before it. */ reloadError?: AppError; reload: () => void }
  | { state: 'error'; data: undefined; error: AppError; reload: () => void }

/**
 * Load data for a page. `key` identifies the request: when it changes, the data is loaded
 * again and any answer to an older request is ignored. `reload()` loads the same key again,
 * keeping the current data on screen until the new answer arrives. With `keepOnReloadError`, a
 * reload that fails also keeps it and reports `reloadError`: use it where people type (WP-1).
 */
export function useResource<T>(load: () => Promise<T>, key: string, { keepOnReloadError = false }: { keepOnReloadError?: boolean } = {}): Resource<T> {
  const [snapshot, setSnapshot] = useState<{ key: string; data?: T; error?: AppError; reloadError?: AppError } | null>(null)
  const [nonce, setNonce] = useState(0)
  const loadRef = useRef(load)
  useLayoutEffect(() => {
    loadRef.current = load
  })

  useEffect(() => {
    let current = true
    loadRef.current().then(
      (data) => current && setSnapshot({ key, data }),
      (error) =>
        current &&
        setSnapshot((previous) =>
          keepOnReloadError && previous?.key === key && !previous.error
            ? { ...previous, reloadError: toAppError(error) }
            : { key, error: toAppError(error) },
        ),
    )
    return () => {
      current = false
    }
  }, [key, nonce, keepOnReloadError])

  const reload = useCallback(() => setNonce((n) => n + 1), [])

  if (!snapshot || snapshot.key !== key) return { state: 'loading', data: undefined, error: undefined, reload }
  if (snapshot.error) return { state: 'error', data: undefined, error: snapshot.error, reload }
  return { state: 'ready', data: snapshot.data as T, error: undefined, reloadError: snapshot.reloadError, reload }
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
