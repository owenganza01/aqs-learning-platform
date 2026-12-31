import type { IconName } from '../../../components/ui'
import type { AuthoringCourse } from '../../data/authoring'
import type { LessonType } from '../../data/learning'

/** Words and signs that several areas of the course workspace share. */
export const LESSON_ICON: Record<LessonType, IconName> = { reading: 'reading', video: 'video', quiz: 'quiz' }

/** In place of a lesson whose content the reader may not open. */
export const LESSON_WITHHELD = 'Only the organization’s own admins and course staff can open this lesson.'

/** Who can take a course: its visibility and enrollment policy as one plain sentence (AccessArea.tsx). */
export function accessText({ visibility, enrollmentPolicy }: Pick<AuthoringCourse, 'visibility' | 'enrollmentPolicy'>): string {
  if (visibility === 'organization') return 'Members only, assigned by an admin'
  return enrollmentPolicy === 'open' ? 'Everyone can find it and join' : 'Everyone can find it, an admin assigns it'
}
