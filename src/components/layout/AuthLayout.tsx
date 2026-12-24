import type { ReactNode } from 'react'
import { Wordmark } from './Wordmark'
import styles from './AuthLayout.module.css'

/*
 * The artwork on the ink side (Visual Excellence Direction A, "Orbit", 24 December 2026): the AQS
 * progress ring with the clay dot and eight course subject marks around it. It is a CSS background,
 * and the whole side is hidden below 900px, so phones do not download it. Decorative.
 */
export function AuthOrbit() {
  return <div className={styles.orbit} aria-hidden="true" data-auth-orbit />
}

type AuthLayoutProps = {
  /** Card content: heading, sign-in button, small print. */
  children: ReactNode
  /** The artwork on the ink side; the AQS orbit when not given. */
  illustration?: ReactNode
  mainId?: string
}

export function AuthLayout({ children, illustration, mainId = 'main-content' }: AuthLayoutProps) {
  return (
    <div className={styles.page}>
      <main id={mainId} className={styles.formSide}>
        <div className={styles.card}>
          <div className={styles.brandMark}>
            <Wordmark />
          </div>
          {children}
        </div>
      </main>
      <aside className={styles.brandSide} aria-label="About AQS E-Learning">
        <p className={styles.eyebrow}>Learning that fits your life</p>
        <p className={styles.headline}>Learn at your pace, anywhere.</p>
        <div className={styles.illustration}>{illustration ?? <AuthOrbit />}</div>
      </aside>
    </div>
  )
}
