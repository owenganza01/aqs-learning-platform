import type { ReactNode } from 'react'
import styles from './ListPanel.module.css'

/** One list in a bordered panel: its search and filters on top, then the table and its pages. */
export function ListPanel({ label, toolbar, children }: { label: string; toolbar?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={label} className={styles.panel}>
      {toolbar ? <div className={styles.toolbar}>{toolbar}</div> : null}
      {children}
    </section>
  )
}
