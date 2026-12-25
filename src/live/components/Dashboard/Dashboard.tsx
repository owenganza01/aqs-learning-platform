import type { ReactNode } from 'react'
import { ButtonLink, Icon, type IconName } from '../../../components/ui'
import { workspaceInitials } from '../../../lib/navigation'
import { cx } from '../../../lib/cx'
import styles from './Dashboard.module.css'

/*
 * The parts every home page is made of (redesign, 25 December 2026; Figma page 12): what needs a decision, a strip
 * of figures, then one table. They replace a different set of cards and charts on each home page.
 */

export interface AttentionItem {
  key: string
  icon: IconName
  /** "danger" for something already late or broken; "notice" for something waiting. */
  tone: 'danger' | 'notice'
  title: string
  detail?: string
  action: { label: string; to: string; about?: string }
}

/** What is waiting for this person: late or broken things first. Shows nothing when nothing is waiting. */
export function Attention({ items: unordered }: { items: AttentionItem[] }) {
  if (unordered.length === 0) return null
  const items = [...unordered.filter((i) => i.tone === 'danger'), ...unordered.filter((i) => i.tone !== 'danger')]
  return (
    <section className={styles.section} aria-labelledby="attention-heading">
      <h2 className={styles.heading} id="attention-heading">
        Needs your attention
      </h2>
      <ul className={styles.attention}>
        {items.map((item, index) => (
          <li key={item.key} className={styles.attentionItem}>
            <span className={cx(styles.attentionIcon, item.tone === 'danger' && styles.danger)} aria-hidden="true">
              <Icon name={item.icon} size={18} />
            </span>
            <div className={styles.attentionText}>
              <p className={styles.attentionTitle}>{item.title}</p>
              {item.detail ? <p className={styles.attentionDetail}>{item.detail}</p> : null}
            </div>
            <ButtonLink to={item.action.to} size="sm" variant={index === 0 ? 'primary' : 'secondary'} className={styles.attentionAction}>
              {item.action.label}
              {item.action.about ? <span className="visually-hidden"> {item.action.about}</span> : null}
            </ButtonLink>
          </li>
        ))}
      </ul>
    </section>
  )
}

export interface Figure {
  label: string
  value: string | number
  note?: string
}

/** One strip of figures. A figure with nothing to count is left out by the page (tasks 8-1 and A.4). */
export function Figures({ label, items }: { label: string; items: Figure[] }) {
  if (items.length === 0) return null
  return (
    <dl className={cx(styles.figures, styles.section)} aria-label={label}>
      {items.map((item) => (
        <div key={item.label} className={styles.figure}>
          <dt className={styles.figureLabel}>{item.label}</dt>
          <dd className={styles.figureValue}>{item.value}</dd>
          {item.note ? <dd className={styles.figureNote}>{item.note}</dd> : null}
        </div>
      ))}
    </dl>
  )
}

export function SectionHeading({ id, title, action }: { id: string; title: string; action?: ReactNode }) {
  return (
    <div className={styles.sectionHeader}>
      <h2 className={styles.heading} id={id}>
        {title}
      </h2>
      {action}
    </div>
  )
}

/** A titled part of a home page, with its table or list in a bordered panel. */
export function DashboardSection({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.section} aria-labelledby={id}>
      <SectionHeading id={id} title={title} action={action} />
      <div className={styles.panel}>{children}</div>
    </section>
  )
}

/** An organization's initials beside its name, as in the workspace switcher. */
export function OrgName({ name, children }: { name: string; children?: ReactNode }) {
  return (
    <span className={styles.org}>
      <span className={styles.orgTile} aria-hidden="true">
        {workspaceInitials(name)}
      </span>
      <span className={styles.orgText}>{children ?? name}</span>
    </span>
  )
}
