/** Where a learner is in a course, one word each (I3: only assigned enrollments have a due date). */
export type LearnerState = 'overdue' | 'not_started' | 'in_progress' | 'completed'

export function learnerState({ completed, overdue, started }: { completed: boolean; overdue: boolean; started: boolean }): LearnerState {
  if (completed) return 'completed'
  if (overdue) return 'overdue'
  return started ? 'in_progress' : 'not_started'
}
