import { query } from '../../api'
import { courseTasks, listOrgCourses, type AuthoringCourse, type CourseTask, type OrgCourse } from '../../data/authoring'
import { courseLearningSummary, type CourseSummary } from '../../data/summaries'

export interface TeachCourse extends OrgCourse {
  enrolled: number
  completed: number
  /** Overdue and quiz figures, from the same request; null when the summary could not be loaded. */
  figures: CourseSummary | null
}

type Counts = Pick<TeachCourse, 'enrolled' | 'completed' | 'figures'>

/** The courses this person works on, without enrolment figures. */
export async function myTeachCourses(orgId: string, userId: string, onlyMine: boolean): Promise<OrgCourse[]> {
  return (await listOrgCourses(orgId)).filter((c) => !onlyMine || c.staffIds.includes(userId))
}

/**
 * The organization's courses with enrolment figures (G2).
 * A7 (23 November 2026): the figures come from course_learning_summary (0023), counted in the
 * database with the same rule as the learner records (staff: every learner; an Org Admin who is
 * not staff: active members only), so the course cards match the dashboard charts. Counting rows
 * in the browser stopped at the API's 1,000-row limit and under-reported larger organisations.
 * The row count is kept only as a fallback for a database without 0023.
 */
export async function loadTeachCourses(orgId: string, userId: string, onlyMine: boolean): Promise<TeachCourse[]> {
  const asked = courseTasks(orgId)
  const courses = await myTeachCourses(orgId, userId, onlyMine)
  // Drafts have no learners: enrolment and assignment need a published course (0008).
  const [counts, { tasks }] = await Promise.all([enrolmentCounts(courses.filter((c) => c.status !== 'draft').map((c) => c.id)), asked])
  return withDeclines(courses, tasks).map((c) => {
    const { enrolled, completed, figures } = counts.get(c.id) ?? { enrolled: 0, completed: 0, figures: null }
    // An archived course can no longer be finished, so nothing in it is overdue.
    return { ...c, enrolled, completed, figures: figures && c.status === 'archived' ? { ...figures, overdue: 0 } : figures }
  })
}

/** Issue 74: marks the drafts that were declined and not proposed again. */
export function withDeclines(courses: OrgCourse[], tasks: CourseTask[]): OrgCourse[] {
  const declined = new Map(tasks.map((t) => [t.courseId, t.declinedAt]))
  return courses.map((c) => ({ ...c, declinedAt: declined.get(c.id) ?? null }))
}

async function enrolmentCounts(ids: string[]): Promise<Map<string, Counts>> {
  if (ids.length === 0) return new Map()
  try {
    const rows = await courseLearningSummary(ids)
    return new Map(rows.map((r) => [r.courseId, { enrolled: r.learners, completed: r.completed, figures: r }]))
  } catch {
    const rows = await query<Array<{ course_id: string; status: string }>>((db) =>
      db.from('enrollments').select('course_id, status').in('course_id', ids),
    )
    return new Map(
      ids.map((id) => {
        const mine = rows.filter((e) => e.course_id === id)
        return [id, { enrolled: mine.length, completed: mine.filter((e) => e.status === 'completed').length, figures: null }]
      }),
    )
  }
}

/**
 * Q-07-10: organization courses are archived only by an Organization Admin of the owning organization. A
 * Platform Admin qualifies only if they independently hold that role there. Platform courses are archived by
 * Platform Admins. The same people may read the lessons and change a published course's facts and access.
 * `orgId`: the organization of the page, null on the platform pages.
 */
export function isOwnerAdmin(course: Pick<AuthoringCourse, 'ownerType' | 'orgId'>, { orgId, isOrgAdmin, isPlatformAdmin }: { orgId: string | null; isOrgAdmin: boolean; isPlatformAdmin: boolean }): boolean {
  return course.ownerType === 'platform' ? isPlatformAdmin : isOrgAdmin && orgId !== null && orgId === course.orgId
}

export type StatusInfo = { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' }

export function courseStatus(course: Pick<OrgCourse, 'status' | 'publicationRequestedAt' | 'declinedAt'>): StatusInfo {
  if (course.status === 'published') return { label: 'Published', tone: 'info' }
  if (course.status === 'archived') return { label: 'Archived', tone: 'neutral' }
  if (course.publicationRequestedAt) return { label: 'Awaiting approval', tone: 'warning' }
  if (course.declinedAt) return { label: 'Not approved', tone: 'warning' }
  return { label: 'Draft', tone: 'neutral' }
}
