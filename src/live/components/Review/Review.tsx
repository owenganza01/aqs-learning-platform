import { useId, type ReactNode } from 'react'
import { cx } from '../../../lib/cx'
import styles from './Review.module.css'

/*
 * A page where one person decides about something someone sent (Figma page 12, K8 and K10): what was sent on the
 * left, the decision beside it. The decision stays in view while the reader scrolls; on narrow screens it follows
 * what was sent, in reading order.
 */
export function ReviewLayout({ children, panel }: { children: ReactNode; panel: ReactNode }) {
  return (
    <div className={styles.layout}>
      <div className={styles.evidence}>{children}</div>
      <div className={styles.side}>{panel}</div>
    </div>
  )
}

export function ReviewCard({ title, note, children, className }: { title: string; note?: string; children: ReactNode; className?: string }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={cx(styles.card, className)}>
      <h2 id={id} className={styles.title}>
        {title}
      </h2>
      {note ? <p className={styles.quiet}>{note}</p> : null}
      {children}
    </section>
  )
}

/** The button that decides. In a panel taller than the window it stays at the panel's edge, in view. */
export function ReviewSubmit({ children }: { children: ReactNode }) {
  return <div className={styles.submit}>{children}</div>
}

/** Names and values, one row each. */
export function Facts({ children }: { children: ReactNode }) {
  return <dl className={styles.facts}>{children}</dl>
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
