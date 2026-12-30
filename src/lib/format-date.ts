/*
 * One date format for every page (WP1 task 1-5; gap analysis C7). Before this, some pages used the
 * browser's default format, which gives "10/25/2026" on a US-English device and "25/10/2026" on others.
 * Dates are now always written as "25 Oct 2026", and date-times as "25 Oct 2026, 14:05" (24-hour clock),
 * whatever the device language. The time zone is the viewer's own, as before,
 * except for a completion date, which is the certificate's, an enrollment date shown beside one, and a due date,
 * which is the day that was chosen.
 */

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const UTC_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/** "25 Oct 2026"; "—" when there is no date. */
export function formatDate(value: string | number | Date | null | undefined): string {
  const date = toDate(value)
  return date ? DATE.format(date) : '—'
}

/**
 * The day a course was completed, as its certificate and the public checker write it: always UTC. In the
 * viewer's own zone the pages could name another day than the certificate.
 */
export function formatCompletionDate(value: string | number | Date | null | undefined): string {
  const date = toDate(value)
  return date ? UTC_DATE.format(date) : '—'
}

/**
 * The day someone enrolled: the reader's own, until the course is completed. Beside a completion date it follows
 * the certificate's calendar too, or a course joined and finished just after midnight would read "Enrolled 3 Nov,
 * completed 2 Nov".
 */
export function formatEnrollmentDate(enrolledAt: string, completedAt: string | null): string {
  return completedAt ? formatCompletionDate(enrolledAt) : formatDate(enrolledAt)
}

/**
 * A due date is a day, not a moment: the person who chooses it and everyone who reads it see the same one, wherever
 * they are. It is saved as the last minute of that day in UTC and shown in UTC. Dates saved before 30 December 2026
 * ended the day on the clock of the person who assigned the course; east of UTC, as in Rwanda, they show the same day.
 */
export function dueAtEndOf(day: string): string | null {
  return day ? `${day}T23:59:00.000Z` : null
}

export function formatDueDate(value: string | number | Date | null | undefined): string {
  const date = toDate(value)
  return date ? UTC_DATE.format(date) : '—'
}

/** "25 Oct 2026, 14:05"; "—" when there is no date. */
export function formatDateTime(value: string | number | Date | null | undefined): string {
  const date = toDate(value)
  return date ? `${DATE.format(date)}, ${TIME.format(date)}` : '—'
}

/**
 * Overdue = a due date in the past and the course not completed (D7). The same rule the instructor's
 * learner list and the learner's course list already used; shared so every page agrees.
 */
export function isOverdue(dueAt: string | null | undefined, completed: boolean, now: number = Date.now()): boolean {
  const due = toDate(dueAt)
  return !completed && due !== null && due.getTime() < now
}
