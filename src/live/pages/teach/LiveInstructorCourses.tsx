import { useState } from 'react'
import { useLocation } from 'react-router'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Button, ButtonLink, Card, CardHeader, EmptyState, Pagination, Table, Tabs, TextField, usePagination, type TableColumn } from '../../../components/ui'
import styles from '../../../pages/InstructorCoursesPage.module.css'
import members from '../../../pages/OrgAdminMembersPage.module.css'
import { Loaded } from '../../components/States'
import { CourseThumbRow } from '../../components/CourseThumb/CourseThumb'
import { LiveShell } from '../../components/LiveShell'
import { instructorShell } from '../../navigation'
import { useCurrentOrg } from '../../org-context'
import { useSession } from '../../session-context'
import { useResource } from '../../useResource'
import { CreateCourseForm } from './LiveInstructorDashboard'
import { courseStatus, loadTeachCourses, type TeachCourse } from './teach-data'
import { countOf } from '../../../lib/plural'

/**
 * Courses at /o/:orgSlug/teach/courses: the courses this person works on, and a new draft.
 * B.2: "Create course", the page's one primary action, opens the form (also when arriving from the
 * dashboard's Create course, /courses#new). A successful create still opens the new draft.
 */
export default function LiveInstructorCourses() {
  const org = useCurrentOrg()
  const { userId } = useSession()
  const courses = useResource(() => loadTeachCourses(org.id, userId ?? '', !org.roles.includes('org_admin')), `${org.id}:${userId}`, { keepAs: 'teach-courses' })
  const base = `/o/${org.slug}/teach`
  const location = useLocation()
  const [creating, setCreating] = useState(location.hash === '#new')

  const columns: Array<TableColumn<TeachCourse>> = [
    {
      key: 'course',
      header: 'Course',
      render: (c) => (
        <CourseThumbRow course={c}>
          <p className={styles.courseTitle}>{c.title}</p>
          <p className={styles.courseMeta}>
            {countOf(c.lessonCount, 'lesson')} · {c.visibility === 'public' ? 'Public' : 'Organization only'}
          </p>
        </CourseThumbRow>
      ),
    },
    { key: 'status', header: 'Status', render: (c) => <Badge tone={courseStatus(c).tone}>{courseStatus(c).label}</Badge> },
    { key: 'enrolled', header: 'Learners', align: 'right', render: (c) => c.enrolled },
    {
      key: 'action',
      header: <span className="visually-hidden">Action</span>,
      align: 'right',
      render: (c) => (
        <ButtonLink to={`${base}/courses/${c.id}`} variant="secondary" size="sm">
          Open<span className="visually-hidden"> {c.title}</span>
        </ButtonLink>
      ),
    },
  ]

  return (
    <LiveShell shell={instructorShell(org.slug, org.name)}>
      <PageHeader
        title="Courses"
        description="Draft, publish and maintain your courses."
        actions={
          creating ? undefined : (
            <Button iconStart="plus" onClick={() => setCreating(true)}>
              Create course
            </Button>
          )
        }
      />
      {creating ? (
        <Card as="section" padding="lg" aria-label="New course" className={styles.panel}>
          <CardHeader title="New course" subtitle="Start a draft. You become its course staff." headingLevel="h2" size="md" />
          <CreateCourseForm orgId={org.id} base={base} autoFocus onCancel={() => setCreating(false)} />
        </Card>
      ) : null}
      <Loaded resource={courses} label="Loading courses" loading="table">
        {(list) => <CourseList list={list} columns={columns} />}
      </Loaded>
    </LiveShell>
  )
}

type StatusFilter = 'current' | TeachCourse['status']
const PAGE_SIZE = 10

/** WP-6 (audit E3): find a course by title or status, a page at a time, as on the Members page. */
function CourseList({ list, columns }: { list: TeachCourse[]; columns: Array<TableColumn<TeachCourse>> }) {
  const [status, setStatus] = useState<StatusFilter>('current')
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const visible = studioOrder(list).filter((c) => (status === 'current' ? c.status !== 'archived' : c.status === status) && c.title.toLowerCase().includes(needle))
  const paged = usePagination(visible, PAGE_SIZE, `${status}|${needle}`)
  const count = (s: TeachCourse['status']) => list.filter((c) => c.status === s).length
  return (
    <>
      {list.length > 0 ? (
        <Tabs
          label="Filter courses by status"
          value={status}
          onChange={(id) => setStatus(id as StatusFilter)}
          items={[
            { id: 'current', label: 'Current', count: list.length - count('archived'), content: null },
            { id: 'published', label: 'Published', count: count('published'), content: null },
            { id: 'draft', label: 'Drafts', count: count('draft'), content: null },
            { id: 'archived', label: 'Archived', count: count('archived'), content: null },
          ]}
        />
      ) : null}
      <section className={styles.panel} aria-label="Your courses">
        {list.length > 0 ? (
          <div className={members.toolbar}>
            <TextField id="course-search" label="Search by title" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        ) : null}
        <div className={styles.tableWrap}>
          <Table
            caption="Your courses"
            columns={columns}
            rows={paged.items}
            getRowKey={(c) => c.id}
            emptyMessage={
              list.length === 0 ? (
                <EmptyState title="No courses yet" description="Use Create course to start your first draft." />
              ) : (
                <EmptyState title="No courses match" description="Try another title, or choose a different tab." />
              )
            }
          />
        </div>
        {paged.pageCount > 1 ? (
          <Pagination label="Courses" noun="courses" singular="course" page={paged.page} pageCount={paged.pageCount} start={paged.start} end={paged.end} total={paged.total} onPageChange={paged.setPage} />
        ) : null}
      </section>
    </>
  )
}

/** Phase 3 (audit E3): published courses first, then drafts, archived courses last; titles A–Z within each. */
const STUDIO_RANK: Record<TeachCourse['status'], number> = { published: 0, draft: 1, archived: 2 }
function studioOrder(list: TeachCourse[]): TeachCourse[] {
  return [...list].sort((a, b) => STUDIO_RANK[a.status] - STUDIO_RANK[b.status] || a.title.localeCompare(b.title))
}
