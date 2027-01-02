import {
  listCatalog,
  listCoursesWithOutline,
  myCompletedLessons,
  myEnrolledCourseTitles,
  myEnrollments,
  type CourseSummary,
  type Enrollment,
  type OutlineModule,
} from '../../data/learning'
import { myUsedUpQuizzes } from '../../data/quizzes'
import { progressOf, type Progress } from '../../learner-model'

/** `closed`: the course was archived before the learner finished it, so it can be read but not completed (L13). */
export type LearningStatus = 'in-progress' | 'not-started' | 'completed' | 'closed'

export interface EnrolledCourse {
  course: CourseSummary
  outline: OutlineModule[]
  enrollment: Enrollment
  progress: Progress
  status: LearningStatus
}

/** D38 #10: an enrolment whose course can't be opened right now (organization suspended, P11). */
export interface UnavailableCourse {
  courseId: string
  title: string
  enrollment: Enrollment
}

export interface LearnerOverview {
  enrolled: EnrolledCourse[]
  /** Own enrolments whose course is hidden right now; shown by title only (D38 #10). */
  unavailable: UnavailableCourse[]
  /** Published courses the person may open and is not enrolled in. */
  others: CourseSummary[]
  lessonsCompleted: number
}

/**
 * Everything the learner dashboard and My courses need, asked for at the same time. Only an enrolled course that is
 * not in the catalog (archived, or hidden) needs a second request.
 */
export async function loadLearnerOverview(userId: string): Promise<LearnerOverview> {
  const [enrollments, catalog, done, usedUp] = await Promise.all([myEnrollments(userId), listCatalog(), myCompletedLessons(userId), myUsedUpQuizzes(userId)])
  const byId = new Map(catalog.map((c) => [c.id, c]))
  for (const course of await listCoursesWithOutline(enrollments.map((e) => e.courseId).filter((id) => !byId.has(id)))) byId.set(course.id, course)
  const enrolled: EnrolledCourse[] = []
  const hidden: Enrollment[] = []
  for (const enrollment of enrollments) {
    const course = byId.get(enrollment.courseId)
    if (!course) {
      hidden.push(enrollment) // not visible right now (e.g. organization suspended, P11)
      continue
    }
    const open = enrollment.status === 'active' && course.status !== 'archived'
    const progress = progressOf(course.outline, done.get(course.id) ?? new Set(), open ? usedUp : undefined)
    const status: LearningStatus =
      enrollment.status === 'completed' ? 'completed' : course.status === 'archived' ? 'closed' : progress.done === 0 ? 'not-started' : 'in-progress'
    enrolled.push({ course, outline: course.outline, enrollment, progress, status })
  }
  const enrolledIds = new Set(enrollments.map((e) => e.courseId))
  const titles = hidden.length > 0 ? await myEnrolledCourseTitles() : new Map<string, { title: string }>()
  const unavailable = hidden.flatMap((enrollment) => {
    const known = titles.get(enrollment.courseId)
    return known ? [{ courseId: enrollment.courseId, title: known.title, enrollment }] : []
  })
  return {
    enrolled,
    unavailable,
    others: catalog.filter((c) => !enrolledIds.has(c.id)),
    lessonsCompleted: [...done].reduce((n, [courseId, set]) => n + (enrolledIds.has(courseId) ? set.size : 0), 0),
  }
}
