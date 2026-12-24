import type { ReactNode } from 'react'
import { Icon, type IconName } from '../Icon/Icon'
import styles from './EmptyState.module.css'
// Inlined into the app by Vite (small files), so they still show when the connection has dropped.
import offlineUrl from '../../../assets/illustrations/offline.svg'
import errorUrl from '../../../assets/illustrations/error.svg'

const INLINE: Partial<Record<IllustrationName, string>> = { offline: offlineUrl, error: errorUrl }

/*
 * The 15 approved spot illustrations (Figma page 03, exported 24 December 2026 to
 * public/images/illustrations/). Decorative: the title and text always say what the picture shows.
 */
export type IllustrationName =
  | 'empty'
  | 'no-courses'
  | 'no-results'
  | 'success'
  | 'course-complete'
  | 'certificate'
  | 'offline'
  | 'not-found'
  | 'access-denied'
  | 'error'
  | 'upload'
  | 'welcome'
  | 'invitation'
  | 'all-reviewed'
  | 'no-people'

type EmptyStateProps = {
  /** Optional. No decorative icon is shown unless one is passed. */
  icon?: IconName
  /** Optional spot illustration (160 × 120). When given, it is shown instead of the icon. */
  illustration?: IllustrationName
  title: string
  description?: ReactNode
  /** Usually one primary button, e.g. "Browse courses". */
  action?: ReactNode
  headingLevel?: 'h2' | 'h3'
}

export function EmptyState({ icon, illustration, title, description, action, headingLevel: Heading = 'h3' }: EmptyStateProps) {
  return (
    <div className={styles.empty}>
      {illustration ? (
        <SpotIllustration name={illustration} className={styles.illustration} />
      ) : icon ? (
        <span className={styles.icon}>
          <Icon name={icon} size={24} />
        </span>
      ) : null}
      <Heading className={styles.title}>{title}</Heading>
      {description ? <p className={styles.description}>{description}</p> : null}
      {action ? <div className={styles.action}>{action}</div> : null}
    </div>
  )
}

/** A spot illustration on its own, for pages that lay out their own message. Decorative. */
export function SpotIllustration({ name, className }: { name: IllustrationName; className?: string }) {
  return (
    <img
      className={className}
      src={INLINE[name] ?? `/images/illustrations/${name}.svg`}
      alt=""
      aria-hidden="true"
      width={160}
      height={120}
      decoding="async"
      data-illustration={name}
    />
  )
}
