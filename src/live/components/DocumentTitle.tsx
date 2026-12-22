import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { SITE_NAME, titleFromHeading } from '../document-title'

/*
 * Phase 3 (Phase 2 W1, Phase 1 audit E5): every page gets its own browser-tab title, taken from the
 * page's main heading: "<heading> · AQS E-Learning". The landing page keeps "AQS E-Learning".
 * Pages load their data after they mount, so the title follows the heading as it appears or changes.
 * WCAG 2.4.2 (Page Titled).
 */
/** The heading's own words: a status badge inside it (for example "Published") is not part of the title. */
function headingWords(heading: Element | null): string | null {
  if (!heading) return null
  if (!heading.querySelector('[data-badge]')) return heading instanceof HTMLElement ? heading.innerText : heading.textContent
  const copy = heading.cloneNode(true) as Element
  copy.querySelectorAll('[data-badge]').forEach((badge) => badge.remove())
  return (copy.textContent ?? '').replace(/\s+/g, ' ')
}

export function DocumentTitle() {
  const { pathname } = useLocation()
  useEffect(() => {
    if (pathname === '/') {
      document.title = SITE_NAME
      return
    }
    // A short timer, not requestAnimationFrame: animation frames do not run in tabs that are not painted
    // (background or embedded tabs), and the title must still follow the page there (staging check, 21 Dec).
    let timer: ReturnType<typeof setTimeout> | undefined
    const update = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const heading = document.querySelector('main h1') ?? document.querySelector('h1')
        const next = titleFromHeading(headingWords(heading))
        if (document.title !== next) document.title = next
      }, 50)
    }
    update()
    const observer = new MutationObserver(update)
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      clearTimeout(timer)
    }
  }, [pathname])
  return null
}
