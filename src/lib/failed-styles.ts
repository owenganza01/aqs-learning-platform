/*
 * In a build, a page's styles are files of their own. When one fails to download (a connection that drops for a
 * moment), the build's loader never asks for that file again: opened a second time, the page shows without its styles
 * until the tab is reloaded. So failed files are remembered here, and a page waits until they have arrived.
 */
const missing = new Set<string>()
const arriving = new Map<string, Promise<void>>()

/** Remember every stylesheet that fails. Called once, when the app starts. */
export function watchForFailedStyles(): void {
  document.addEventListener(
    'error',
    (event) => {
      if (!(event.target instanceof HTMLLinkElement) || event.target.rel !== 'stylesheet') return
      missing.add(event.target.href)
      event.target.remove()
    },
    true, // these errors do not bubble
  )
}

function download(href: string): Promise<void> {
  const again = new Promise<void>((resolve, reject) => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.crossOrigin = '' // as in the build's own links
    link.href = href
    link.onload = () => {
      missing.delete(href)
      resolve()
    }
    link.onerror = () => reject(new Error('A style file did not load.'))
    document.head.append(link)
  }).finally(() => arriving.delete(href))
  arriving.set(href, again)
  return again
}

const missingStyles = () => Promise.all([...missing].map((href) => arriving.get(href) ?? download(href)))

const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))

const twiceMore = <T>(work: () => Promise<T>): Promise<T> => work().catch(work).catch(() => pause(1000).then(work))

/** Loads a page's code, trying again at once and then a second later, and lets the page show only with all its styles. */
export async function withStyles<C>(load: () => Promise<C>): Promise<C> {
  const code = await twiceMore(load)
  await twiceMore(missingStyles)
  return code
}
