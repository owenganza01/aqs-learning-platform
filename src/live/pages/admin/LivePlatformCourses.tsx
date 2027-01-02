import { useState } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Button, Card, CardHeader, EmptyState, type TableColumn } from '../../../components/ui'
import styles from '../teach/Courses.module.css'
import { query } from '../../api'
import { Attention } from '../../components/Dashboard/Dashboard'
import homeTable from '../../components/Dashboard/HomeTable.module.css'
import { Loaded } from '../../components/States'
import { CourseThumbRow } from '../../components/CourseThumb/CourseThumb'
import { LiveShell } from '../../components/LiveShell'
import { UnsavedChanges } from '../../components/UnsavedChanges'
import { courseTasks, listOrgCourses, type OrgCourse } from '../../data/authoring'
import { platformShell } from '../../navigation'
import { useResource } from '../../useResource'
import { CourseList } from '../teach/CourseList'
import { CreateCourseForm } from '../teach/LiveInstructorDashboard'
import { courseStatus, withDeclines } from '../teach/teach-data'

/*
 * Courses at /admin/courses. Platform courses (P1): Platform Admins create and approve them,
 * never their own proposal. Organization courses waiting for approval open on their
 * decision (P22, Q-07-2: a Platform Admin sees the outline, never lesson text).
 */

type Pending = { id: string; title: string; org_id: string }

export default function LivePlatformCourses() {
  const [creating, setCreating] = useState(false)
  const data = useResource(async () => {
    const [platform, pending, { tasks }] = await Promise.all([
      listOrgCourses(null),
      query<Pending[]>((db) =>
        db.from('courses').select('id, title, org_id').eq('owner_type', 'organization').eq('status', 'draft').not('publication_requested_at', 'is', null),
      ),
      courseTasks(null),
    ])
    return { platform: withDeclines(platform, tasks), pending }
  }, 'platform-courses', { keepAs: 'platform-courses' })

  const columns: Array<TableColumn<OrgCourse>> = [
    {
      key: 'title',
      header: 'Course',
      render: (c) => (
        <CourseThumbRow course={c}>
          <Link to={`/admin/courses/${c.id}`} className={homeTable.title}>
            {c.title}
          </Link>
        </CourseThumbRow>
      ),
    },
    { key: 'lessons', header: 'Lessons', align: 'right', render: (c) => c.lessonCount },
    { key: 'status', header: 'Status', render: (c) => <Badge tone={courseStatus(c).tone}>{courseStatus(c).label}</Badge> },
  ]

  return (
    <LiveShell shell={platformShell()}>
      <PageHeader
        title="Courses"
        description="Courses AQS offers to every organization, and organization courses waiting for a decision."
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
          <Card padding="lg" as="section" aria-label="New platform course" className={styles.newCourse}>
            <CardHeader title="New platform course" subtitle="Another Platform Admin approves its publication." headingLevel="h2" size="md" />
            <CreateCourseForm orgId={null} base="/admin" autoFocus onCancel={() => setCreating(false)} />
          </Card>
        ) : null}
      </UnsavedChanges>
      <Loaded resource={data} label="Loading courses" loading="table">
        {({ platform, pending }) => (
          <>
            <Attention
              items={pending.map((p) => ({
                key: p.id,
                icon: 'bookOpen',
                tone: 'notice',
                title: p.title,
                detail: "Organization course awaiting approval · usually decided by the organization's own admins",
                action: { label: 'Review course', to: `/admin/courses/${p.id}?tab=review`, about: p.title },
              }))}
            />
            <div className={pending.length > 0 ? styles.afterAttention : undefined}>
              <CourseList
                list={platform}
                columns={columns}
                label="Platform courses"
                empty={<EmptyState title="No platform courses yet" description="Use Create course to start the first course for every organization." />}
              />
            </div>
          </>
        )}
      </Loaded>
    </LiveShell>
  )
}
