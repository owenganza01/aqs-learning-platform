import { Link } from 'react-router'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Banner, Button, ButtonLink, EmptyState, ProgressBar, Table, type TableColumn } from '../../../components/ui'
import { formatDate } from '../../../lib/format-date'
import { countOf } from '../../../lib/plural'
import { Attention, DashboardSection, Figures, type AttentionItem, type Figure } from '../../components/Dashboard/Dashboard'
import styles from '../../components/Dashboard/HomeTable.module.css'
import { CourseThumbRow } from '../../components/CourseThumb/CourseThumb'
import { Loaded } from '../../components/States'
import { LiveShell } from '../../components/LiveShell'
import { courseTasks, listOrgCourses, type CourseTask, type OrgCourse } from '../../data/authoring'
import { listInvitations, listMembers, type Invitation } from '../../data/orgAdmin'
import { orgLearningSummary, type OrgCourseSummary } from '../../data/summaries'
import { orgAdminShell } from '../../navigation'
import { useCurrentOrg } from '../../org-context'
import { percent } from '../../summary-charts'
import { useResource, useTryAgain } from '../../useResource'
import { courseStatus, withDeclines } from '../teach/teach-data'
import sectionStyles from '../admin/Sections.module.css'

/*
 * Home of an organization's workspace at /o/:orgSlug/manage (redesign, 25 December 2026; Figma page 12, screen B):
 * what needs a decision, how training is going, then every course with its progress. Figures are current counts of the
 * organization's own records (org_learning_summary, 0023: active members only, public learners excluded).
 * If the summary can't be loaded the page says so once; everything else still works.
 */
const TWO_DAYS = 2 * 24 * 60 * 60 * 1000

interface CourseRow {
  course: OrgCourse
  summary: OrgCourseSummary | null
}

function attention(base: string, courses: CourseRow[], tasks: CourseTask[], pending: Invitation[], roles: { instructors: number; learners: number }, now: number): AttentionItem[] {
  const items: AttentionItem[] = []
  const late = courses.filter((c) => (c.summary?.overdue ?? 0) > 0).sort((a, b) => b.summary!.overdue - a.summary!.overdue)
  if (late.length > 0) {
    const total = late.reduce((n, c) => n + c.summary!.overdue, 0)
    items.push({
      key: 'overdue',
      icon: 'clock',
      tone: 'danger',
      title: `${countOf(total, 'course assignment')} ${total === 1 ? 'is' : 'are'} overdue`,
      detail: late.length === 1 ? late[0].course.title : `Most are in ${late[0].course.title}`,
      action: { label: 'See who', to: `${base}/teach/learners?course=${late[0].course.id}`, about: 'is overdue' },
    })
  }
  for (const { course } of courses.filter((c) => c.course.status === 'draft' && c.course.publicationRequestedAt)) {
    items.push({
      key: `approve-${course.id}`,
      icon: 'bookOpen',
      tone: 'notice',
      title: 'A course is waiting for approval',
      detail: `${course.title} · proposed ${formatDate(course.publicationRequestedAt)}`,
      action: { label: 'Review course', to: `${base}/teach/courses/${course.id}?tab=review`, about: course.title },
    })
  }
  for (const task of tasks.filter((t) => t.captionsToCheck > 0)) {
    items.push({
      key: `captions-${task.courseId}`,
      icon: 'video',
      tone: 'notice',
      title: `${countOf(task.captionsToCheck, 'video')} with captions to check`,
      detail: task.title,
      action: { label: 'Check captions', to: `${base}/teach/courses/${task.courseId}?tab=review`, about: `of ${task.title}` },
    })
  }
  for (const task of tasks.filter((t) => t.correctionsToDecide > 0)) {
    items.push({
      key: `corrections-${task.courseId}`,
      icon: 'fileText',
      tone: 'notice',
      title: `${countOf(task.correctionsToDecide, 'correction')} waiting for approval`,
      detail: task.title,
      action: { label: 'Review corrections', to: `${base}/teach/courses/${task.courseId}?tab=review#corrections`, about: `of ${task.title}` },
    })
  }
  const expiring = pending.filter((i) => Date.parse(i.expiresAt) - now < TWO_DAYS)
  if (expiring.length > 0) {
    items.push({
      key: 'expiring',
      icon: 'mail',
      tone: 'notice',
      title: `${countOf(expiring.length, 'invitation')} ${expiring.length === 1 ? 'expires' : 'expire'} within two days`,
      action: { label: 'View invitations', to: `${base}/manage/members?tab=invitations` },
    })
  }
  // Task 8-1: a new organization is told what to do next instead of being shown zeros.
  if (roles.instructors === 0 && courses.length === 0) {
    items.push({ key: 'no-instructors', icon: 'users', tone: 'notice', title: 'No instructors yet', detail: 'Invite one, or create the first course yourself.', action: { label: 'Invite an instructor', to: `${base}/manage/members?invite=instructor` } })
  }
  if (roles.learners === 0) {
    items.push({ key: 'no-learners', icon: 'users', tone: 'notice', title: 'No learners yet', detail: 'Invite your staff so they can start learning.', action: { label: 'Invite learners', to: `${base}/manage/members?invite=learner` } })
  }
  return items
}

export default function LiveOrgAdminDashboard() {
  const org = useCurrentOrg()
  const data = useResource(async () => {
    const [members, invitations, courses, summary, { tasks, failed }] = await Promise.all([
      listMembers(org.id),
      listInvitations(org.id),
      listOrgCourses(org.id),
      orgLearningSummary(org.id).catch(() => null),
      courseTasks(org.id),
    ])
    return { members, invitations, courses: withDeclines(courses, tasks), tasks, tasksFailed: failed, summary, loadedAt: Date.now() }
  }, org.id, { keepAs: 'org-dashboard' })
  const tryAgain = useTryAgain(data.state === 'ready' && !data.data.tasksFailed, data.reload)
  const base = `/o/${org.slug}`

  const columns: Array<TableColumn<CourseRow>> = [
    {
      key: 'course',
      header: 'Course',
      render: ({ course }) => (
        <CourseThumbRow course={course} small>
          <Link to={`${base}/teach/courses/${course.id}`} className={styles.title}>
            {course.title}
          </Link>
          <p className={styles.meta}>{countOf(course.lessonCount, 'lesson')}</p>
        </CourseThumbRow>
      ),
    },
    { key: 'status', header: 'Status', render: ({ course }) => <Badge tone={courseStatus(course).tone}>{courseStatus(course).label}</Badge> },
    { key: 'learners', header: 'Learners', align: 'right', render: ({ summary }) => summary?.learners ?? '—' },
    {
      key: 'completed',
      header: 'Completed',
      render: ({ course, summary }) => {
        const share = summary ? percent(summary.completed, summary.learners) : null
        return share === null ? (
          <span className={styles.quiet}>No learners yet</span>
        ) : (
          <span className={styles.progress}>
            <ProgressBar value={share} label={`${course.title}: learners who completed it`} hideLabel />
            <span className={styles.progressValue}>{share}%</span>
          </span>
        )
      },
    },
    {
      key: 'overdue',
      header: 'Overdue',
      render: ({ course, summary }) =>
        summary && summary.overdue > 0 ? (
          <Link to={`${base}/teach/learners?course=${course.id}`} className={styles.badgeLink}>
            <Badge tone="danger">{summary.overdue} overdue</Badge>
          </Link>
        ) : (
          <span className={styles.quiet}>None</span>
        ),
    },
  ]

  return (
    <LiveShell shell={orgAdminShell(org.slug, org.name)}>
      <PageHeader
        title={`${org.name} overview`}
        description="How training is going, and what needs a decision."
        actions={<ButtonLink to={`${base}/manage/members?invite`} iconStart="plus">Invite people</ButtonLink>}
      />
      {org.status === 'draft' ? (
        <Banner tone="info">This organization is being set up. Learners can join once a Platform Admin activates it.</Banner>
      ) : null}
      <Loaded resource={data} label="Loading your organization" loading="dashboard">
        {({ members, invitations, courses, tasks, tasksFailed, summary, loadedAt }) => {
          const pending = invitations.filter((i) => i.status === 'pending' && Date.parse(i.expiresAt) > loadedAt)
          const count = (role: string) => members.filter((m) => m.roles.includes(role as never)).length
          const byCourse = new Map((summary ?? []).map((s) => [s.courseId, s]))
          // Published first, then drafts, then archived; within each, the most learners first.
          const order = { published: 0, draft: 1, archived: 2 } as const
          const rows: CourseRow[] = courses
            .map((course) => ({ course, summary: byCourse.get(course.id) ?? null }))
            .sort((a, b) => order[a.course.status] - order[b.course.status] || (b.summary?.learners ?? 0) - (a.summary?.learners ?? 0))
          const enrolled = (summary ?? []).reduce((n, s) => n + s.learners, 0)
          const completed = (summary ?? []).reduce((n, s) => n + s.completed, 0)
          const published = courses.filter((c) => c.status === 'published').length
          const share = percent(completed, enrolled)
          const figures: Figure[] = [
            { label: 'Members', value: members.length, note: `${countOf(count('learner'), 'learner')}, ${countOf(count('instructor'), 'instructor')}` },
          ]
          if (share !== null) figures.push({ label: 'Courses completed', value: `${share}%`, note: `${completed} of ${countOf(enrolled, 'enrollment')}` })
          if (published > 0) figures.push({ label: 'Published courses', value: published })
          if (pending.length > 0) figures.push({ label: 'Pending invitations', value: pending.length, note: 'Not accepted yet' })
          return (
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
                    We couldn't check for waiting corrections and captions just now.
                  </Banner>
                </div>
              ) : null}
              <Attention items={attention(base, rows, tasks, pending, { instructors: count('instructor'), learners: count('learner') }, loadedAt)} />
              <Figures label="Organization figures" items={figures} />
              <DashboardSection
                id="course-progress-heading"
                title="Course progress"
                action={
                  <span className={styles.actions}>
                    <ButtonLink to={`${base}/teach/learners?tab=results`} variant="text" size="sm">
                      Quiz results
                    </ButtonLink>
                    <ButtonLink to={`${base}/teach/courses`} variant="text" size="sm">
                      All courses
                    </ButtonLink>
                  </span>
                }
              >
                <div className={styles.courses}>
                  {rows.length > 0 ? <p className={styles.notice}>{summary ? 'This table counts your current members only.' : 'Course figures are not available right now.'}</p> : null}
                  <Table
                    caption="Course progress"
                    columns={columns}
                    rows={rows.slice(0, 8)}
                    getRowKey={(r) => r.course.id}
                    emptyMessage={
                      <EmptyState
                        title="No courses yet"
                        description="Create the first course, or ask an instructor to."
                        action={<ButtonLink to={`${base}/teach/courses`}>Go to courses</ButtonLink>}
                      />
                    }
                  />
                </div>
              </DashboardSection>
            </>
          )
        }}
      </Loaded>
    </LiveShell>
  )
}
