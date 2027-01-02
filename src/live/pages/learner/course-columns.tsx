import { Link } from 'react-router'
import { Badge, ButtonLink, ProgressBar, type TableColumn } from '../../../components/ui'
import { formatDueDate, isOverdue } from '../../../lib/format-date'
import { countOf } from '../../../lib/plural'
import { CourseThumbRow } from '../../components/CourseThumb/CourseThumb'
import table from '../../components/Dashboard/HomeTable.module.css'
import { lessonHref } from '../../learner-model'
import type { EnrolledCourse, LearningStatus } from './learner-overview'

/** A learner's courses as table rows, the same on Home and My courses. */
export const ACTION_LABEL: Record<LearningStatus, string> = { 'in-progress': 'Continue', 'not-started': 'Start', completed: 'Review', closed: 'View' }

export const COURSE_COLUMNS: Array<TableColumn<EnrolledCourse>> = [
  {
    key: 'course',
    header: 'Course',
    render: ({ course, progress }) => (
      <CourseThumbRow course={course} small>
        <Link to={`/courses/${course.id}`} className={table.title}>
          {course.title}
        </Link>
        <p className={table.meta}>
          {countOf(progress.total, 'lesson')}
          {course.status === 'archived' ? ' · Archived (read only)' : ''}
          {progress.blocked ? ' · No quiz attempts left' : ''}
        </p>
      </CourseThumbRow>
    ),
  },
  {
    key: 'progress',
    header: 'Progress',
    render: ({ course, progress, status }) =>
      status === 'completed' ? (
        <Badge tone="success">Completed</Badge>
      ) : status === 'closed' ? (
        <span className={table.quiet}>Closed</span>
      ) : status === 'not-started' ? (
        <span className={table.quiet}>Not started</span>
      ) : (
        <span className={table.progress}>
          <ProgressBar value={progress.percent} label={`${course.title} progress`} hideLabel />
          <span className={table.progressValue}>
            {progress.done} of {progress.total}
          </span>
        </span>
      ),
  },
  {
    key: 'due',
    header: 'Due',
    render: ({ enrollment, status }) =>
      !enrollment.dueAt ? (
        <span className={table.quiet}>No due date</span>
      ) : isOverdue(enrollment.dueAt, status === 'completed' || status === 'closed') ? (
        <Badge tone="danger">Overdue · {formatDueDate(enrollment.dueAt)}</Badge>
      ) : (
        formatDueDate(enrollment.dueAt)
      ),
  },
  {
    key: 'action',
    header: 'Action',
    hideHeader: true,
    align: 'right',
    render: ({ course, progress, status }) => {
      const lesson = progress.blocked ?? progress.next?.lesson
      return (
        <ButtonLink variant="secondary" size="sm" to={lesson && status !== 'completed' ? lessonHref(course.id, lesson) : `/learn/courses/${course.id}/complete`}>
          {progress.blocked ? 'See result' : ACTION_LABEL[status]}
          <span className="visually-hidden"> {course.title}</span>
        </ButtonLink>
      )
    },
  },
]
