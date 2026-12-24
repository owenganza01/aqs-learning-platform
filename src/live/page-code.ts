import { lazy, type ComponentType } from 'react'
import { matchPath } from 'react-router'

/*
 * WP-3: the code of a signed-in page is fetched while the person's profile loads, not after it.
 * page() is lazy() plus the paths that show the page. When two paths fit an address, the page
 * declared first wins, so declare a fixed path (organizations/new) before one with a parameter.
 */
const pages: Array<{ paths: string[]; load: () => Promise<unknown> }> = []

// `any` as in React's own lazy(): the props are inferred from the page.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function page<T extends ComponentType<any>>(paths: string[], load: () => Promise<{ default: T }>) {
  pages.push({ paths, load })
  return lazy(load)
}

export function preloadPage(pathname: string) {
  const match = pages.find((p) => p.paths.some((path) => matchPath(path, pathname)))
  // A failure is reported when the page itself is shown (PageErrorBoundary).
  match?.load().catch(() => {})
}
