import { use, useLayoutEffect } from 'react'
import { Link } from 'react-router'
import { PageTrailContext, type Crumb } from './page-trail'
import styles from './PageTrail.module.css'

/**
 * The breadcrumb of a page that sits more than one step below its menu entry (course builder, quiz
 * builder, a request…). One placement for every page: the header on desktop, above the page title on
 * smaller screens. The last crumb is the page itself.
 */
export function PageTrail({ trail }: { trail: Crumb[] }) {
  const slot = use(PageTrailContext)
  const setTrail = slot?.setTrail
  const key = JSON.stringify(trail)
  useLayoutEffect(() => {
    if (!setTrail) return
    setTrail(JSON.parse(key) as Crumb[])
    return () => setTrail(null)
  }, [setTrail, key])
  if (slot?.inHeader) return null
  return (
    <nav aria-label="Breadcrumb" className={styles.trail}>
      <ol>
        {trail.map((crumb, index) => (
          <li key={`${index}-${crumb.label}`} aria-current={index === trail.length - 1 ? 'page' : undefined}>
            {crumb.to ? <Link to={crumb.to}>{crumb.label}</Link> : crumb.label}
          </li>
        ))}
      </ol>
    </nav>
  )
}
