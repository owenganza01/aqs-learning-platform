import { Link } from 'react-router'
import { useId, type ReactNode } from 'react'
import { Avatar, Icon } from '../ui'
import type { CurrentUser } from './types'
import styles from './FocusLayout.module.css'

type FocusLayoutProps = {
  back: { label: string; to: string }
  /** Small blue label above the title, e.g. the course category. */
  eyebrow?: string
  title: string
  /** Heading level of the title. Use h2 when the page already has its own h1 (e.g. the completion page). */
  titleLevel?: 'h1' | 'h2'
  /** Overall progress shown on the right ("Your progress 42%"). Without a value it only says that something is done. */
  progress?: { label: string; value?: number }
  user: CurrentUser
  /** Sticky action bar at the bottom (e.g. "Mark as done", "Next lesson"). */
  footer?: ReactNode
  children: ReactNode
  mainId?: string
}

export function FocusLayout({
  back,
  eyebrow,
  title,
  titleLevel = 'h1',
  progress,
  user,
  footer,
  children,
  mainId = 'main-content',
}: FocusLayoutProps) {
  const TitleTag = titleLevel
  return (
    <div className={styles.page}>
      <a className="skip-link" href={`#${mainId}`}>
        Skip to content
      </a>
      <header className={styles.header}>
        <Link to={back.to} className={styles.back}>
          <Icon name="arrowLeft" size={20} label={`Back to ${back.label}`} />
          {/* A.7: the visible text names the destination, the same words as the accessible name. */}
          <span className={styles.backLabel} aria-hidden="true">
            Back to {back.label}
          </span>
        </Link>
        <div className={styles.titleBlock}>
          {eyebrow ? <p className={styles.eyebrow}>{eyebrow}</p> : null}
          <TitleTag className={styles.title}>{title}</TitleTag>
        </div>
        <div className={styles.end}>
          {progress ? <ProgressRing label={progress.label} value={progress.value} /> : null}
          <span className={styles.divider} aria-hidden="true" />
          <span className={styles.avatar}>
            <Avatar name={user.name} />
          </span>
        </div>
      </header>

      <main id={mainId} className={styles.main} tabIndex={-1}>
        {children}
      </main>

      {footer ? <div className={styles.footer} role="region" aria-label="Page actions">{footer}</div> : null}
    </div>
  )
}

/**
 * Redesign phase 2 (Figma "Progress arc"): a small ring that fills clockwise from the top, with
 * "Your progress · 42%" beside it. Same progressbar semantics as ProgressBar.
 */
function ProgressRing({ label, value }: { label: string; value?: number }): ReactNode {
  const id = useId()
  const measured = value !== undefined
  const clamped = Math.min(100, Math.max(0, Math.round(value ?? 100)))
  const r = 9
  const length = 2 * Math.PI * r
  return (
    <div className={styles.progress} data-complete={clamped === 100 ? 'true' : undefined}>
      <span {...(measured ? { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': clamped, 'aria-labelledby': id } : {})} className={styles.ring}>
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r={r} className={styles.ringTrack} />
          {clamped > 0 ? (
            <circle cx="12" cy="12" r={r} className={styles.ringValue} strokeDasharray={`${(length * clamped) / 100} ${length}`} transform="rotate(-90 12 12)" />
          ) : null}
        </svg>
      </span>
      <span className={styles.progressText}>
        <span id={id}>{label}</span>
        {measured ? <span aria-hidden="true"> · {clamped}%</span> : null}
      </span>
    </div>
  )
}
