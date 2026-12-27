import { lazy, useEffect, useState, type ComponentType } from 'react'
import { matchPath } from 'react-router'
import { withStyles } from '../lib/failed-styles'

/*
 * WP-3: the code of a signed-in page is fetched while the person's profile loads, not after it.
 * page() is lazy() plus the paths that show the page. When two paths fit an address, the page
 * declared first wins, so declare a fixed path (organizations/new) before one with a parameter.
 *
 * React keeps a Suspense placeholder on screen for 300 ms once it has shown it, even when the code
 * arrives a moment later. So the guards wait for the code as well as the profile (usePageCode), and
 * code that has arrived is handed to lazy() without a promise: the placeholder never appears.
 */
const pages: Array<{ paths: string[]; load: () => Promise<unknown> }> = []

// `any` as in React's own lazy(): the props are inferred from the page.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function page<T extends ComponentType<any>>(paths: string[], load: () => Promise<{ default: T }>) {
  let loaded: { default: T } | undefined
  const fetchCode = () => withStyles(load).then((code) => (loaded = code))
  pages.push({ paths, load: fetchCode })
  return lazy(() => (loaded ? alreadyHere(loaded) : fetchCode()))
}

/** A page outside the signed-in workspace, whose code is fetched when it is opened. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() => withStyles(load))
}

/** A promise-like value that answers during then(), which lazy() accepts and reads at once. */
function alreadyHere<C>(code: C): Promise<C> {
  return { then: (done: (code: C) => void) => done(code) } as unknown as Promise<C>
}

const pageAt = (pathname: string) => pages.findIndex((p) => p.paths.some((path) => matchPath(path, pathname)))

/** Names the page at an address: the same for two addresses the same page shows (two courses, for example). */
export function pageKey(pathname: string): string {
  const index = pageAt(pathname)
  return index < 0 ? pathname : String(index)
}

export function preloadPage(pathname: string): Promise<unknown> {
  const match = pages[pageAt(pathname)]
  // A failure is reported when the page itself is shown (PageErrorBoundary).
  return match ? match.load().catch(() => {}) : Promise.resolve()
}

/** Fetches the code of the page at this address; true once it is here (or failed), and from then on. */
export function usePageCode(pathname: string | null): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (ready || pathname === null) return
    let current = true
    void preloadPage(pathname).then(() => current && setReady(true))
    return () => {
      current = false
    }
  }, [ready, pathname])
  return ready
}
