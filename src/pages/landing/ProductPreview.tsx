import { Icon, type IconName } from '../../components/ui'
import { cx } from '../../lib/cx'
import { CourseArtwork } from '../../live/components/CourseArtwork/CourseArtwork'
import styles from './ProductPreview.module.css'

/*
 * A learner's home page, drawn in the hero of the landing page (Figma page 12, screen D) and marked as an example. It
 * is a picture made of page elements, so it stays sharp and light; nothing in it can be pressed, and assistive
 * technology gets the caption only. Course names are AQS's own; the progress is made up and names nobody.
 */
// Certificates are not announced on this page yet, so the example menu leaves them out.
const MENU: Array<{ label: string; icon: IconName }> = [
  { label: 'Home', icon: 'layoutDashboard' },
  { label: 'My courses', icon: 'bookOpen' },
  { label: 'Find courses', icon: 'graduationCap' },
]
const COURSES = [
  { title: 'Workplace Health and Safety Fundamentals', category: 'Occupational Health & Safety', done: 14 },
  { title: 'Cybersecurity Awareness for Employees', category: 'Compliance & Digital Responsibility', done: 6 },
  { title: 'Quality Management and Continuous Improvement', category: 'Quality & Operational Excellence', done: 3 },
]
const LESSONS = 24

export function ProductPreview() {
  return (
    <figure className={styles.preview} data-product-preview>
      <figcaption className="visually-hidden">An example of a learner&apos;s home page on AQS E-Learning.</figcaption>
      <div className={styles.window} aria-hidden="true">
        <div className={styles.menu}>
          {MENU.map((item, index) => (
            <span key={item.label} className={cx(styles.menuItem, index === 0 && styles.menuCurrent)}>
              <Icon name={item.icon} size={16} />
              {item.label}
            </span>
          ))}
        </div>
        <div className={styles.page}>
          <div className={styles.header}>
            <span className={styles.heading}>Continue learning</span>
            <span className={styles.example}>Example</span>
          </div>
          <div className={styles.list}>
            {COURSES.map((course, index) => (
              <div key={course.title} className={styles.row}>
                <span className={styles.mark}>
                  <CourseArtwork title={course.title} summary={`Category: ${course.category} · Level: - · About 1 hour.`} variant="compact" />
                </span>
                <span className={styles.title}>{course.title}</span>
                <span className={styles.track}>
                  <span className={styles.fill} style={{ width: `${(course.done / LESSONS) * 100}%` }} />
                </span>
                <span className={styles.count}>
                  {course.done} of {LESSONS}
                </span>
                <span className={cx(styles.action, index === 0 && styles.actionPrimary)}>Continue</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </figure>
  )
}
