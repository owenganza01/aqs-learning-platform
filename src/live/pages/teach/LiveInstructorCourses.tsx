import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Button, Card, CardHeader, EmptyState, type TableColumn } from '../../../components/ui'
import styles from './Courses.module.css'
import homeTable from '../../components/Dashboard/HomeTable.module.css'
import { Loaded } from '../../components/States'
import { CourseThumbRow } from '../../components/CourseThumb/CourseThumb'
import { LiveShell } from '../../components/LiveShell'
import { UnsavedChanges } from '../../components/UnsavedChanges'
import { instructorShell } from '../../navigation'
import { useCurrentOrg } from '../../org-context'
import { useSession } from '../../session-context'
import { useResource } from '../../useResource'
import { CourseList } from './CourseList'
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
          <Link to={`${base}/courses/${c.id}`} className={homeTable.title}>
            {c.title}
          </Link>
          <p className={styles.courseMeta}>
            {countOf(c.lessonCount, 'lesson')} · {c.visibility === 'public' ? 'Public' : 'Organization only'}
          </p>
        </CourseThumbRow>
      ),
    },
    { key: 'status', header: 'Status', render: (c) => <Badge tone={courseStatus(c).tone}>{courseStatus(c).label}</Badge> },
    { key: 'enrolled', header: 'Learners', align: 'right', render: (c) => c.enrolled },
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
      <UnsavedChanges>
        {creating ? (
          <Card as="section" padding="lg" aria-label="New course" className={styles.newCourse}>
            <CardHeader title="New course" subtitle="Start a draft. You become its course staff." headingLevel="h2" size="md" />
            <CreateCourseForm orgId={org.id} base={base} autoFocus onCancel={() => setCreating(false)} />
          </Card>
        ) : null}
      </UnsavedChanges>
      <Loaded resource={courses} label="Loading courses" loading="table">
        {(list) => (
          <CourseList
            list={list}
            columns={columns}
            label="Your courses"
            empty={<EmptyState title="No courses yet" description="Use Create course to start your first draft." />}
          />
        )}
      </Loaded>
    </LiveShell>
  )
}
