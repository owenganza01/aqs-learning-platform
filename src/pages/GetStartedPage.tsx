import { useId } from 'react'
import { Link } from 'react-router'
import { PublicLayout } from '../components/layout/PublicLayout'
import { Icon } from '../components/ui'
import { cx } from '../lib/cx'
import { publicHeaderNav } from '../lib/public-navigation'
import styles from './GetStartedPage.module.css'

/*
 * Get Started at /get-started (WP2, tasks 2-1 and 2-5): a chooser, not a registration form. Three
 * journeys (owner decision Q8, 8 November 2026): learn on my own, my organisation wants AQS, I was
 * invited. Nothing here creates an account, an organisation or an invitation, and nothing reveals
 * whether an organisation or a person exists. Sign-in stays Google only (D26); invitation tokens
 * stay on their own route (/invite/:token); D33 is explained, not changed.
 * Redesign phase 2 (approved Figma, page 04 "/get-started"): each card says who it is for and what happens
 * next, with an icon; the whole card is one link with hover, focus and pressed states. Equal weight: no card
 * is primary.
 */

const PATHS = [
  {
    id: 'learn',
    who: 'For individuals',
    icon: 'globe',
    title: 'Learn on my own',
    text: 'Take public courses at your own pace. Browsing is open to everyone; you create a free account when you enroll.',
    action: 'Find a course',
    to: '/catalog',
  },
  {
    id: 'organization',
    who: 'For organizations',
    icon: 'building',
    title: 'Set up training for my organization',
    text: 'Request a private workspace where your staff take the courses you assign. AQS reviews every request before setting one up.',
    action: 'Request a workspace',
    to: '/request-workspace',
  },
  {
    id: 'invited',
    who: 'For invited staff',
    icon: 'mail',
    title: "Join my organization's workspace",
    text: 'Your organization invited you or already uses AQS. Sign in with the Google account for the email address the invitation was sent to.',
    action: 'Sign in',
    to: '/sign-in',
  },
] as const

export default function GetStartedPage() {
  const headingId = useId()
  return (
    <PublicLayout navItems={publicHeaderNav()}>
      <section className={styles.page} aria-labelledby={headingId}>
        <div className={styles.container}>
          <p className={cx('eyebrow', styles.eyebrow)}>Get started</p>
          <h1 className={cx('text-h2', styles.heading)} id={headingId}>
            How would you like to use <span className={styles.name}>AQS E-Learning</span>?
          </h1>
          <p className={cx('text-lead', styles.lead)}>Choose the option that fits you. You can always come back to this page.</p>
          <ul className={styles.paths}>
            {PATHS.map((path) => (
              /* The whole card is the link's target (its ::after covers the card); the link's name stays the action. */
              <li key={path.id} className={styles.pathItem}>
                <section className={styles.path} aria-labelledby={`path-${path.id}`}>
                  <span className={styles.iconTile} aria-hidden="true">
                    <Icon name={path.icon} size={28} />
                  </span>
                  <div className={styles.pathBody}>
                    <p className={styles.who}>{path.who}</p>
                    <h2 className={styles.pathTitle} id={`path-${path.id}`}>
                      {path.title}
                    </h2>
                    <p className={styles.pathText}>{path.text}</p>
                    <p className={styles.action}>
                      <Link to={path.to} className={styles.actionLink}>
                        {path.action}
                        <Icon name="arrowRight" size={18} />
                      </Link>
                    </p>
                  </div>
                </section>
              </li>
            ))}
          </ul>
          <p className={styles.signIn}>
            Already have an account? <Link to="/sign-in">Sign in</Link>
          </p>
        </div>
      </section>
    </PublicLayout>
  )
}
