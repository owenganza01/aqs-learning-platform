import { useEffect, useId, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigationType } from 'react-router'
import { PublicLayout } from '../components/layout/PublicLayout'
import { ButtonLink, Icon } from '../components/ui'
import { useAuth } from '../lib/auth-context'
import { cx } from '../lib/cx'
import { countOf } from '../lib/plural'
import { publicHeaderNav } from '../lib/public-navigation'
import { courseFacts } from '../live/course-presentation'
import { featuredCourses, publicThumbnailUrl, type CourseSummary } from '../live/data/learning'
import { LIVE_MODE } from '../live/mode'
import {
  claimCleared,
  REQUEST_WORKSPACE_AVAILABLE,
  type PublicClaimId,
} from '../content/public-site'
import { HeroNetwork } from './landing/HeroNetwork'
import styles from './LandingPage.module.css'
import { CourseArtwork } from '../live/components/CourseArtwork/CourseArtwork'
import type { CourseGlyph } from '../live/components/CourseArtwork/course-cover'
import { ProductPreview } from './landing/ProductPreview'

/*
 * Public landing page (redesign, 25 December 2026; Figma page 12, screen D; decision D46). It replaces Concept C's
 * serif headline, two doors and course mosaic with one headline, two buttons and a view of the product.
 *
 * Owner rules that still apply:
 * - Primary buttons are action blue on light surfaces and white on the ink hero (D41).
 * - The connected-dots network stays behind the hero, animated, and still for reduced motion (D41).
 * - Only statements cleared in content/public-site.ts are shown (no unverified security, privacy or
 *   capability claims). The "Private organization workspaces" block is therefore not rendered yet.
 * - No About AQS block; the organizations part is light, not a navy band (client requests, 11 November 2026).
 */

const HERO_COPY = {
  heading: 'Workplace training, all in one place.',
  lead: 'Give your organization its own workspace to train staff, or take open courses yourself. One account does both.',
}

/** What each kind of visitor gets. A line with a claim is shown only once that statement is cleared. */
type Benefit = { text: string; claim?: PublicClaimId }
const FOR_ORGANIZATIONS: Benefit[] = [
  { text: 'AQS sets up the workspace with you' },
  { text: 'Invite instructors and staff by link', claim: 'C4' },
  { text: 'Publish your own courses, each approved by a second person', claim: 'C2' },
  { text: 'See who has finished and who is overdue', claim: 'C5' },
]
const FOR_LEARNERS: Benefit[] = [
  { text: 'Video and reading lessons', claim: 'C7' },
  { text: 'Short knowledge checks' },
  { text: 'Pick up where you left off' },
]

/** The subjects of the AQS courses: the categories in the course summaries, in plain words. */
const SUBJECTS: Array<{ name: string; category: string; glyph: CourseGlyph }> = [
  { name: 'Health and safety', category: 'Occupational Health & Safety', glyph: 'safety' },
  { name: 'Digital responsibility', category: 'Compliance & Digital Responsibility', glyph: 'cybersecurity' },
  { name: 'Environment and resilience', category: 'Environment, Risk & Resilience', glyph: 'environment' },
  { name: 'Leadership and people', category: 'Leadership & Human Resources', glyph: 'leadership' },
  { name: 'Quality and operations', category: 'Quality & Operational Excellence', glyph: 'quality' },
  { name: 'Business skills', category: 'Business & Professional Development', glyph: 'project' },
]

/** Organization onboarding as decided for the platform (D4: AQS creates each organization). */
const SETUP_STEPS = [
  'Tell us about your organization',
  'AQS reviews your request and sets up your workspace',
  'Your admins invite instructors and staff',
  'Publish courses and assign them',
]

/** "Private organization workspaces" statements (C1, C3). The block appears only when both are cleared. */
const PRIVACY_STATEMENTS: Array<{ claim: PublicClaimId; title: string; text: string }> = [
  {
    claim: 'C1',
    title: 'Kept in its own workspace',
    text: "Each organization's courses, learners and results are kept in its own workspace, and access is checked on the server for every request.",
  },
  { claim: 'C3', title: 'Sign in with Google', text: 'Sign in with your Google account.' },
]

const cleared = <T extends { claim?: PublicClaimId }>(items: T[]) => items.filter((item) => !item.claim || claimCleared(item.claim))

/** The course's own line, or its summary without the labels once typed at its start (0046). */
const courseLine = (course: CourseSummary) => course.tagline || courseFacts(course).about
const courseMeta = (course: CourseSummary) => {
  const { level, duration } = courseFacts(course)
  return [level, duration, countOf(course.lessonCount, 'lesson')].filter(Boolean).join(' · ')
}

export function LandingPage() {
  const location = useLocation()
  // Real published public courses (live mode only; the design preview has no course data).
  const [featured, setFeatured] = useState<CourseSummary[]>([])
  useEffect(() => {
    if (!LIVE_MODE) return
    let current = true
    featuredCourses().then(
      (rows) => current && setFeatured(rows),
      () => current && setFeatured([]),
    )
    return () => {
      current = false
    }
  }, [])

  const navigationType = useNavigationType()

  // React Router does not scroll to #anchors by itself, so do it here and move
  // keyboard focus to the section so the next Tab continues from there.
  // Without a hash, a link to this page (not Back or Forward) opens it at the top instead of at
  // the previous page's scroll position. The header's Home link scrolls smoothly when the visitor
  // is already here, and moves focus to the main content so the next Tab starts from the top.
  useEffect(() => {
    if (location.hash) {
      const target = document.getElementById(location.hash.slice(1))
      if (!target) return
      target.scrollIntoView({ block: 'start' })
      target.focus({ preventScroll: true })
      return
    }
    if (navigationType === 'POP') return
    const homeTop = (location.state as { homeTop?: boolean } | null)?.homeTop === true
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: 0, behavior: homeTop && !reduceMotion ? 'smooth' : 'auto' })
    if (homeTop) document.getElementById('main-content')?.focus({ preventScroll: true })
  }, [location.key, location.hash, location.state, navigationType])

  const heroHeadingId = useId()
  const signedIn = Boolean(useAuth().session)
  const privacyStatements = cleared(PRIVACY_STATEMENTS)
  const showPrivacyBlock = privacyStatements.length === PRIVACY_STATEMENTS.length

  const shownCourses = featured.slice(0, 3)

  return (
    <PublicLayout navItems={publicHeaderNav()}>
      {/* ---------------------------------------------------------------- Hero */}
      <section className={cx(styles.hero, 'on-dark')} aria-labelledby={heroHeadingId}>
        <HeroNetwork />
        <div className={cx(styles.container, styles.heroInner, signedIn && styles.heroAlone)}>
          <h1 className={styles.heroHeading} id={heroHeadingId}>
            {HERO_COPY.heading}
          </h1>
          <p className={styles.heroLead}>{HERO_COPY.lead}</p>
          <div className={styles.heroActions}>
            {signedIn ? <ButtonLink to="/home">Go to my workspace</ButtonLink> : <ButtonLink to="/#organizations">Set up training</ButtonLink>}
            <ButtonLink to="/catalog" variant="secondary">
              Find a course
            </ButtonLink>
          </div>
          {/* Someone signed in would take the example for their own progress (rehearsal, 27 December 2026). */}
          {signedIn ? null : (
            <>
              <p className={styles.invited}>
                Invited by your organization? <Link to="/sign-in">Sign in</Link> with the email address the invitation was sent to.
              </p>
              <ProductPreview />
            </>
          )}
        </div>
      </section>

      {/* ------------------------------------------------------ Two ways to use AQS */}
      <section className={styles.section} aria-labelledby="ways-heading">
        <div className={styles.container}>
          <h2 className={styles.sectionHeading} id="ways-heading">
            Two ways to use AQS
          </h2>
          <div className={styles.ways}>
            <Way title="For organizations" text="Train your staff in your organization's own workspace." items={cleared(FOR_ORGANIZATIONS)}>
              <ButtonLink to="/#organizations">Set up training</ButtonLink>
            </Way>
            <Way title="For learners" text="Learn at your own pace, with one account." items={cleared(FOR_LEARNERS)}>
              <ButtonLink to="/catalog" variant="secondary">
                Find a course
              </ButtonLink>
            </Way>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------- Courses */}
      <section className={cx(styles.section, styles.sectionFollowing)} id="courses" tabIndex={-1} aria-labelledby="courses-heading">
        <div className={styles.container}>
          <h2 className={styles.sectionHeading} id="courses-heading">
            Subjects that matter at work
          </h2>
          <p className={styles.sectionLead}>AQS courses for organizations, from health and safety to leadership.</p>
          <ul className={styles.subjects} aria-label="Subjects">
            {SUBJECTS.map((subject) => (
              <li key={subject.name} className={styles.subject}>
                <span className={styles.subjectMark} aria-hidden="true">
                  <CourseArtwork title="" category={subject.category} glyph={subject.glyph} variant="compact" />
                </span>
                {subject.name}
              </li>
            ))}
          </ul>
          {shownCourses.length > 0 ? (
            <>
              <h3 className={styles.openHeading}>Open to everyone</h3>
              <ul className={styles.courseGrid} aria-label="Featured courses">
                {shownCourses.map((course) => (
                  <li key={course.id}>
                    <article className={styles.courseCard}>
                      <div className={styles.thumbnail}>
                        {publicThumbnailUrl(course.thumbnailPath) ? (
                          <img src={publicThumbnailUrl(course.thumbnailPath) ?? undefined} alt="" className={styles.thumbnailImage} />
                        ) : (
                          <CourseArtwork title={course.title} summary={course.summary} category={course.category} />
                        )}
                      </div>
                      <div className={styles.courseBody}>
                        <h4 className={styles.courseTitle}>{course.title}</h4>
                        {courseLine(course) ? <p className={styles.courseDescription}>{courseLine(course)}</p> : null}
                        <p className={styles.courseMeta}>{courseMeta(course)}</p>
                        <ButtonLink to={`/courses/${course.id}`} variant="secondary" size="sm">
                          View course<span className="visually-hidden"> {course.title}</span>
                        </ButtonLink>
                      </div>
                    </article>
                  </li>
                ))}
              </ul>
              <p className={styles.moreLink}>
                <ButtonLink to="/catalog" variant="text" iconEnd="arrowRight">
                  See all courses
                </ButtonLink>
              </p>
            </>
          ) : (
            // Says who can take these courses, without promising a date for open ones.
            <p className={styles.coursesNote}>
              These courses are for members of an organization. If your organization uses AQS, <Link to="/sign-in">sign in</Link> to
              see yours.
            </p>
          )}
        </div>
      </section>

      {/* ---------------------------------------------------- For organizations */}
      <section className={cx(styles.section, styles.organizations)} id="organizations" tabIndex={-1} aria-labelledby="organizations-heading">
        <div className={styles.container}>
          <h2 className={styles.sectionHeading} id="organizations-heading">
            Set up in four steps
          </h2>
          <ol className={styles.steps}>
            {SETUP_STEPS.map((step, index) => (
              <li key={step} className={styles.step}>
                <span className={styles.stepNumber} aria-hidden="true">
                  {index + 1}
                </span>
                <p>{step}</p>
              </li>
            ))}
          </ol>
          {REQUEST_WORKSPACE_AVAILABLE ? (
            <div className={styles.organizationsAction}>
              <ButtonLink to="/request-workspace">Request a workspace</ButtonLink>
              <p>AQS reviews every request. Nothing is set up until we have checked it with you.</p>
            </div>
          ) : null}
        </div>
      </section>

      {/* -------------------------------------- Private organization workspaces */}
      {showPrivacyBlock ? (
        <section className={cx(styles.section, styles.sectionMuted)} aria-labelledby="privacy-heading">
          <div className={cx(styles.container, styles.split)}>
            <div>
              <h2 className={styles.sectionHeading} id="privacy-heading">
                Built to keep each organization&apos;s training separate.
              </h2>
            </div>
            <ul className={styles.statements}>
              {privacyStatements.map((statement) => (
                <li key={statement.title} className={styles.statement}>
                  <h3 className={styles.itemTitle}>{statement.title}</h3>
                  <p>{statement.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

    </PublicLayout>
  )
}

function Way({ title, text, items, children }: { title: string; text: string; items: Benefit[]; children: ReactNode }) {
  return (
    <article className={styles.way}>
      <h3 className={styles.wayTitle}>{title}</h3>
      <p className={styles.wayText}>{text}</p>
      <ul className={styles.wayList}>
        {items.map((item) => (
          <li key={item.text}>
            <Icon name="check" size={18} />
            {item.text}
          </li>
        ))}
      </ul>
      {children}
    </article>
  )
}
