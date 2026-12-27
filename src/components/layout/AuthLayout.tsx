import type { ReactNode } from 'react'
import { cx } from '../../lib/cx'
import { Icon } from '../ui'
import { Wordmark } from './Wordmark'
import styles from './AuthLayout.module.css'

/*
 * The artwork on the ink side (Visual Excellence Direction A, "Orbit", 24 December 2026): the AQS
 * progress ring with the clay dot and eight course subject marks around it. It is a CSS background,
 * and it is not shown below 900px, so phones do not download it. Decorative.
 */
export function AuthOrbit() {
  return <div className={styles.orbit} aria-hidden="true" data-auth-orbit />
}

/** What the ink side says: what this page leads to, as points or as numbered steps. */
export type AuthAside = { title: string; points: readonly string[]; ordered?: boolean }

const DEFAULT_ASIDE: AuthAside = {
  title: 'Learn at your pace, anywhere.',
  points: ['Continue any course where you stopped', 'See what is due and what is done', 'Find every certificate you have earned'],
}

type AuthLayoutProps = {
  /** The page's task: heading and form. */
  children: ReactNode
  /** The way to the other page ("New here? Create an account"), beside the logo. */
  top?: ReactNode
  /** Legal links, at the foot of the page. */
  footer?: ReactNode
  aside?: AuthAside
  /** Show the ink side's words on phones too, below the form: for pages where they explain the task. */
  asideOnPhones?: boolean
  /** The artwork on the ink side; the AQS orbit when not given. */
  illustration?: ReactNode
  mainId?: string
}

/** Signing in, signing up, passwords and invitations (Figma page 12, N1 to N6). */
export function AuthLayout({
  children,
  top,
  footer,
  aside = DEFAULT_ASIDE,
  asideOnPhones = false,
  illustration,
  mainId = 'main-content',
}: AuthLayoutProps) {
  const List = aside.ordered ? 'ol' : 'ul'
  return (
    <div className={styles.page}>
      <main id={mainId} className={styles.formSide}>
        <div className={styles.bar}>
          <Wordmark />
          {top ? <p className={styles.top}>{top}</p> : null}
        </div>
        <div className={styles.column}>{children}</div>
        {footer ? <div className={styles.foot}>{footer}</div> : null}
      </main>
      <aside className={cx(styles.brandSide, asideOnPhones && styles.onPhones)} aria-label="About AQS E-Learning">
        <h2 className={styles.headline}>{aside.title}</h2>
        <List className={cx(styles.points, aside.ordered && styles.steps)}>
          {aside.points.map((point) => (
            <li key={point}>
              {aside.ordered ? null : <Icon name="check" size={18} strokeWidth={2.5} />}
              {point}
            </li>
          ))}
        </List>
        <div className={styles.illustration}>{illustration ?? <AuthOrbit />}</div>
      </aside>
    </div>
  )
}
