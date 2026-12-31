import { useEffect, useMemo } from 'react'
import { Outlet, useLocation, useNavigationType } from 'react-router'
import { useAuth } from '../../lib/auth-context'
import { FramedShell } from '../components/LiveShell'
import { preloadPage } from '../page-code'
import { useSession } from '../session-context'
import { FrameContext } from './frame-context'
import { isWide, shellFor } from './shell-for'

/*
 * Redesign (25 December 2026): the one frame (menu, header, account) around every signed-in workspace page. It is
 * mounted once, above the routes, and takes its menu from the address, so moving between pages or areas changes
 * the content only. Before, each page built its own copy, which was torn down and rebuilt on every click.
 */
export function WorkspaceFrame() {
  const { session } = useAuth()
  const { me } = useSession()
  const { pathname } = useLocation()
  const person = session && me.state === 'ready' ? me.data : null
  const shell = useMemo(() => (person ? shellFor(person, pathname) : null), [person, pathname])
  usePageStartsAtTop(pathname)
  usePreloadOnIntent()
  usePreloadMenu(shell?.navItems.map((item) => item.to))

  if (!shell) return <Outlet />
  return (
    <FrameContext value={true}>
      <FramedShell shell={shell} wide={isWide(pathname)}>
        <Outlet />
      </FramedShell>
    </FrameContext>
  )
}

/** A link opens the next page at its top. Back and Forward keep the browser's own scroll position. */
function usePageStartsAtTop(pathname: string) {
  const type = useNavigationType()
  useEffect(() => {
    if (type !== 'POP' && !window.location.hash) window.scrollTo(0, 0)
    // Once for each page: a change of the address on the same page (a filter) must not scroll it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])
}

/** Fetches a page's code as soon as someone points at, touches or tabs to a link to it. */
function usePreloadOnIntent() {
  useEffect(() => {
    const onIntent = (event: Event) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
      if (link && link.origin === window.location.origin) void preloadPage(link.pathname)
    }
    const events = ['pointerover', 'focusin', 'touchstart'] as const
    for (const name of events) document.addEventListener(name, onIntent, { passive: true })
    return () => {
      for (const name of events) document.removeEventListener(name, onIntent)
    }
  }, [])
}

/** While the browser is idle, fetches the code of the pages in the current menu, one at a time. */
function usePreloadMenu(paths: string[] | undefined) {
  const key = paths?.join(' ') ?? ''
  useEffect(() => {
    if (!key) return
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
    if (connection?.saveData) return
    let current = true
    const timer = window.setTimeout(async () => {
      for (const path of key.split(' ')) {
        if (!current) return
        await preloadPage(path)
      }
    }, 1500)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [key])
}
