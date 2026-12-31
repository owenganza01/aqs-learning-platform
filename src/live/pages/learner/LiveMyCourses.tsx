import { useState } from 'react'
import { Banner, ButtonLink, Card, EmptyState, Select, Table, Tabs, type TabItem } from '../../../components/ui'
import { PageHeader } from '../../../components/layout/PageHeader'
import styles from './MyCourses.module.css'
import { LiveShell } from '../../components/LiveShell'
import { Loaded } from '../../components/States'
import { formatDueDate } from '../../learner-model'
import { learnerShell } from '../../navigation'
import { useSession } from '../../session-context'
import { useResource } from '../../useResource'
import { COURSE_COLUMNS } from './course-columns'
import { loadLearnerOverview, type EnrolledCourse, type UnavailableCourse } from './learner-overview'
import { isOverdue } from '../../../lib/format-date'
import { useListAddress } from '../../useListAddress'

/*
 * My courses at /my-courses: every enrolment with its progress (P8) and next lesson.
 * I2: filter by status (the learner dashboard's pill tabs, plus Overdue) and sort by due date,
 * title or progress. Overdue = a due date in the past and not completed (D7).
 */

type Filter = 'all' | 'in-progress' | 'not-started' | 'completed' | 'overdue'
type Sort = 'due' | 'title' | 'progress'

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'not-started', label: 'Not started' },
  { id: 'completed', label: 'Completed' },
  { id: 'overdue', label: 'Overdue' },
]

const SORTS: Array<{ value: Sort; label: string }> = [
  { value: 'due', label: 'Due date (soonest first)' },
  { value: 'title', label: 'Title (A to Z)' },
  { value: 'progress', label: 'Progress (least first)' },
]

function itemOverdue(item: EnrolledCourse, now: number): boolean {
  return isOverdue(item.enrollment.dueAt, item.status === 'completed' || item.status === 'closed', now)
}

function matches(item: EnrolledCourse, filter: Filter, now: number): boolean {
  if (filter === 'all') return true
  if (filter === 'overdue') return itemOverdue(item, now)
  return item.status === filter
}

function sorted(items: EnrolledCourse[], sort: Sort): EnrolledCourse[] {
  const byTitle = (a: EnrolledCourse, b: EnrolledCourse) => a.course.title.localeCompare(b.course.title)
  return items.slice().sort((a, b) => {
    if (sort === 'title') return byTitle(a, b)
    if (sort === 'progress') return a.progress.percent - b.progress.percent || byTitle(a, b)
    // Due date: dated courses first (soonest first), then undated ones by title.
    const da = a.enrollment.dueAt ? new Date(a.enrollment.dueAt).getTime() : Infinity
    const db = b.enrollment.dueAt ? new Date(b.enrollment.dueAt).getTime() : Infinity
    return da - db || byTitle(a, b)
  })
}

function CourseList({ items }: { items: EnrolledCourse[] }) {
  return (
    <div className={styles.table}>
      <Table caption="My courses" columns={COURSE_COLUMNS} rows={items} getRowKey={(c) => c.course.id} />
    </div>
  )
}

/** D38 #10: courses whose organization is suspended right now, by title only (P11). */
function Unavailable({ items }: { items: UnavailableCourse[] }) {
  if (items.length === 0) return null
  return (
    <section aria-labelledby="unavailable-heading" className={styles.unavailable}>
      <h2 id="unavailable-heading" className={styles.courseTitle}>
        Not available right now
      </h2>
      <Banner tone="info">
        The organization offering these courses is not available at the moment. Your enrollment and progress are kept and will be
        there when it returns.
      </Banner>
      <ul className={styles.list} aria-label="Courses not available right now">
        {items.map((item) => (
          <li key={item.courseId}>
            <Card as="article" className={styles.card}>
              <h3 className={styles.courseTitle}>{item.title}</h3>
              <p className={styles.meta}>
                {item.enrollment.status === 'completed' ? 'Completed' : 'Enrolled'}
                {item.enrollment.dueAt ? ` · Due ${formatDueDate(item.enrollment.dueAt)}` : ''}
              </p>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function LiveMyCourses() {
  const { userId } = useSession()
  const overview = useResource(() => loadLearnerOverview(userId ?? ''), `overview:${userId}`, { keepAs: 'learner-overview' })
  const { params, change } = useListAddress()
  const filter = FILTERS.find((f) => f.id === params.get('show'))?.id ?? 'all'
  const sort = SORTS.find((s) => s.value === params.get('sort'))?.value ?? 'due'
  const [now] = useState(() => Date.now())

  return (
    <LiveShell shell={learnerShell()}>
      <PageHeader title="My courses" description="Your courses and where you left off in each one." />
      <Loaded resource={overview} label="Loading your courses" loading="cards">
        {({ enrolled, unavailable }) => {
          if (enrolled.length === 0) {
            return unavailable.length > 0 ? (
              <Unavailable items={unavailable} />
            ) : (
              <EmptyState
                headingLevel="h2"
                title="Start your first course"
                description="Courses your organization assigns to you appear here. You can also join an open course."
                action={<ButtonLink to="/catalog">Browse courses</ButtonLink>}
              />
            )
          }
          const items: TabItem[] = FILTERS.map((f) => {
            const matching = sorted(
              enrolled.filter((c) => matches(c, f.id, now)),
              sort,
            )
            return {
              id: f.id,
              label: f.label,
              count: matching.length,
              content:
                matching.length === 0 ? (
                  <EmptyState headingLevel="h2" title="Nothing here" description="No courses match this filter." />
                ) : (
                  <CourseList items={matching} />
                ),
            }
          })
          return (
            <div className={styles.view}>
              <div className={styles.sort}>
                <Select label="Sort by" value={sort} options={SORTS} onChange={(event) => change({ sort: event.target.value === 'due' ? '' : event.target.value })} />
              </div>
              <Tabs
                label="Filter my courses by status"
                variant="pill"
                items={items}
                value={filter}
                onChange={(id) => change({ show: id === 'all' ? '' : id })}
              />
            </div>
          )
        }}
      </Loaded>
    </LiveShell>
  )
}
