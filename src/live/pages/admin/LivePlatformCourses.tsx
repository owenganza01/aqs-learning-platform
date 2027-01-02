import { useState } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Banner, Button, Card, CardHeader, EmptyState, type TableColumn } from '../../../components/ui'
import styles from '../teach/Courses.module.css'
import sectionStyles from './Sections.module.css'
import { query } from '../../api'
import { Attention, type AttentionItem } from '../../components/Dashboard/Dashboard'
import homeTable from '../../components/Dashboard/HomeTable.module.css'
import { Loaded } from '../../components/States'
import { CourseThumbRow } from '../../components/CourseThumb/CourseThumb'
import { LiveShell } from '../../components/LiveShell'
import { UnsavedChanges } from '../../components/UnsavedChanges'
import { courseTasks, listOrgCourses, type CourseTask, type OrgCourse } from '../../data/authoring'
import { platformShell } from '../../navigation'
import { countOf } from '../../../lib/plural'
import { useResource, useTryAgain } from '../../useResource'
import { CourseList } from '../teach/CourseList'
import { CreateCourseForm } from '../teach/LiveInstructorDashboard'
import { courseStatus, withDeclines } from '../teach/teach-data'

/*
 * Courses at /admin/courses. Platform courses (P1): Platform Admins create and approve them,
 * never their own proposal. Organization courses waiting for approval open on their
 * decision (P22, Q-07-2: a Platform Admin sees the outline, never lesson text).
 */

type Pending = { id: string; title: string; org_id: string }

function attention(pending: Pending[], tasks: CourseTask[]): AttentionItem[] {
  const items: AttentionItem[] = pending.map((p) => ({
    key: p.id,
    icon: 'bookOpen',
    tone: 'notice',
    title: p.title,
    detail: "Organization course awaiting approval · usually decided by the organization's own admins",
    action: { label: 'Review course', to: `/admin/courses/${p.id}?tab=review`, about: p.title },
  }))
  for (const task of tasks.filter((t) => t.toApprove)) {
    items.push({
      key: task.courseId,
      icon: 'bookOpen',
      tone: 'notice',
      title: task.title,
      detail: "Platform course awaiting approval · decided by a Platform Admin who didn't propose it",
      action: { label: 'Review course', to: `/admin/courses/${task.courseId}?tab=review`, about: task.title },
    })
  }
  for (const task of tasks.filter((t) => t.correctionsToDecide > 0)) {
    items.push({
      key: `corrections-${task.courseId}`,
      icon: 'fileText',
      tone: 'notice',
      title: task.title,
      detail: `Platform course · ${countOf(task.correctionsToDecide, 'correction')} waiting for approval`,
      action: { label: 'Review corrections', to: `/admin/courses/${task.courseId}?tab=review#corrections`, about: `of ${task.title}` },
    })
  }
  return items
}

export default function LivePlatformCourses() {
  const [creating, setCreating] = useState(false)
  const data = useResource(async () => {
    const [platform, pending, { tasks, failed }] = await Promise.all([
      listOrgCourses(null),
      query<Pending[]>((db) =>
        db.from('courses').select('id, title, org_id').eq('owner_type', 'organization').eq('status', 'draft').not('publication_requested_at', 'is', null),
      ),
      courseTasks(null),
    ])
    return { platform: withDeclines(platform, tasks), waiting: attention(pending, tasks), tasksFailed: failed }
  }, 'platform-courses', { keepAs: 'platform-courses' })
  const tryAgain = useTryAgain(data.state === 'ready' && !data.data.tasksFailed, data.reload)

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
        {({ platform, waiting, tasksFailed }) => (
          <>
            {tasksFailed ? (
              <div className={sectionStyles.notice}>
                <Banner
                  tone="warning"
                  action={
                    <Button variant="secondary" size="sm" onClick={tryAgain}>
                      Try again
                    </Button>
                  }
                >
                  We couldn't check for waiting platform courses and corrections just now.
                </Banner>
              </div>
            ) : null}
            <Attention items={waiting} />
            <div className={waiting.length > 0 ? styles.afterAttention : undefined}>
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
