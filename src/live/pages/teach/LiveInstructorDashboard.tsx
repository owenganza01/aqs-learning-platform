import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Button, ButtonLink, EmptyState, ProgressBar, Table, TextField, type TableColumn } from '../../../components/ui'
import { CourseThumbRow } from '../../components/CourseThumb/CourseThumb'
import { DashboardSection, Figures, type Figure } from '../../components/Dashboard/Dashboard'
import table from '../../components/Dashboard/HomeTable.module.css'
import { ActionFeedback, Loaded } from '../../components/States'
import { LiveShell } from '../../components/LiveShell'
import { authoring, slugify } from '../../data/authoring'
import { percent } from '../../summary-charts'
import { instructorShell } from '../../navigation'
import { useCurrentOrg } from '../../org-context'
import { useSession } from '../../session-context'
import { useAction, useResource } from '../../useResource'
import { courseStatus, loadTeachCourses, type TeachCourse } from './teach-data'
import teach from './CourseEditor.module.css'
import { countOf } from '../../../lib/plural'

/*
 * Teaching home at /o/:orgSlug/teach (redesign, 25 December 2026): the figures, then every course in one table with
 * its completion and quiz pass rate, like the other home pages. Figures come from course_learning_summary (0023; the
 * database returns only courses this person may see). If it can't be loaded the page says so; the courses stay.
 */
function columns(base: string): Array<TableColumn<TeachCourse>> {
  return [
    {
      key: 'course',
      header: 'Course',
      render: (c) => (
        <CourseThumbRow course={c} small>
          <Link to={`${base}/courses/${c.id}`} className={table.title}>
            {c.title}
          </Link>
          <p className={table.meta}>{countOf(c.lessonCount, 'lesson')}</p>
        </CourseThumbRow>
      ),
    },
    { key: 'status', header: 'Status', render: (c) => <Badge tone={courseStatus(c).tone}>{courseStatus(c).label}</Badge> },
    { key: 'learners', header: 'Learners', align: 'right', render: (c) => c.enrolled },
    {
      key: 'completed',
      header: 'Completed',
      render: (c) => {
        const share = percent(c.completed, c.enrolled)
        return share === null ? (
          <span className={table.quiet}>No learners yet</span>
        ) : (
          <span className={table.progress}>
            <ProgressBar value={share} label={`${c.title}: learners who completed it`} hideLabel />
            <span className={table.progressValue}>{share}%</span>
          </span>
        )
      },
    },
    {
      key: 'quiz',
      header: 'Quiz pass rate',
      align: 'right',
      render: (c) => {
        const share = c.figures ? percent(c.figures.quizPassed, c.figures.quizAttempted) : null
        return share === null ? <span className={table.quiet}>—</span> : `${share}%`
      },
    },
    {
      key: 'overdue',
      header: 'Overdue',
      render: (c) =>
        c.figures && c.figures.overdue > 0 ? (
          <Link to={`${base}/learners?course=${c.id}`} className={table.badgeLink}>
            <Badge tone="danger">{c.figures.overdue} overdue</Badge>
          </Link>
        ) : (
          <span className={table.quiet}>{c.figures || c.status === 'draft' ? 'None' : '—'}</span>
        ),
    },
  ]
}

export default function LiveInstructorDashboard() {
  const org = useCurrentOrg()
  const { userId } = useSession()
  const courses = useResource(() => loadTeachCourses(org.id, userId ?? '', !org.roles.includes('org_admin')), `${org.id}:${userId}`, { keepAs: 'teach-courses' })
  const base = `/o/${org.slug}/teach`

  return (
    <LiveShell shell={instructorShell(org.slug, org.name)}>
      <PageHeader
        title="Your courses"
        description={`Build, publish and follow your courses in ${org.name}.`}
        actions={
          <ButtonLink to={`${base}/courses#new`} iconStart="plus">
            Create course
          </ButtonLink>
        }
      />
      <Loaded resource={courses} label="Loading your courses" loading="dashboard">
        {(list) => {
          if (list.length === 0) return <EmptyState title="No courses yet" description="Use Create course to start your first draft." />
          const drafts = list.filter((c) => c.status === 'draft').length
          const enrolled = list.reduce((n, c) => n + c.enrolled, 0)
          const figures: Figure[] = [{ label: 'Courses', value: list.length, note: drafts > 0 ? `${drafts} in draft` : 'None in draft' }]
          if (drafts < list.length) figures.push({ label: 'Published', value: list.filter((c) => c.status === 'published').length, note: 'Open to learners' })
          if (enrolled > 0) figures.push({ label: 'Enrollments', value: enrolled, note: 'Across your courses' })
          const unavailable = list.some((c) => c.status !== 'draft') && list.every((c) => c.figures === null)
          return (
            <>
              <Figures label="Your figures" items={figures} />
              <DashboardSection
                id="teaching-heading"
                title="Course progress"
                action={
                  <ButtonLink to={`${base}/learners`} variant="text" size="sm">
                    Learners
                  </ButtonLink>
                }
              >
                <div className={table.courses}>
                  {unavailable ? <p className={table.notice}>Quiz and overdue figures are not available right now.</p> : null}
                  <Table caption="Your courses" columns={columns(base)} rows={list} getRowKey={(c) => c.id} />
                </div>
              </DashboardSection>
            </>
          )
        }}
      </Loaded>
    </LiveShell>
  )
}

/** Create-course form shared by the dashboard's course list page. */
export function CreateCourseForm({
  orgId,
  base,
  autoFocus = false,
  onCancel,
}: {
  orgId: string | null
  base: string
  /** B.2: the form opened from "Create course" takes focus on its first field. */
  autoFocus?: boolean
  /** B.2: closes the form again (Teaching Studio courses page). */
  onCancel?: () => void
}) {
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState('')
  const create = useAction(() => authoring.createCourse(orgId, title.trim(), slug || slugify(title)))
  return (
    <form
      id="new"
      onSubmit={async (event) => {
        event.preventDefault()
        const result = await create.run()
        if (result.ok) navigate(`${base}/courses/${result.value}`)
      }}
      className={teach.createForm}
      aria-label="Create a course"
    >
      <TextField id="course-title" label="Course title" autoFocus={autoFocus} value={title} required minLength={2} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
      <TextField
        id="course-slug"
        label="Web address"
        hint="Lowercase letters, numbers and hyphens."
        value={slug || slugify(title)}
        pattern="[a-z0-9]+(-[a-z0-9]+)*"
        onChange={(e) => setSlug(e.target.value)}
      />
      <ActionFeedback error={create.error} />
      <div className={teach.formActions}>
        <Button type="submit" loading={create.busy}>
          Create draft course
        </Button>
        {onCancel ? (
          <Button variant="neutral" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  )
}
