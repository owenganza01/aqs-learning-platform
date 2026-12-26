import type { OrgMember, SuspendedMember } from '../../../data/orgAdmin'
import type { OrgRole } from '../../../session-context'
import type { SentInvitation } from './InviteDialog'

export const ROLE_LABEL: Record<OrgRole, string> = { learner: 'Learner', instructor: 'Instructor', org_admin: 'Organization Admin' }

/**
 * The results still worth showing after the next action: links nobody has copied for certain, because each is shown
 * only once. `email`: this address's earlier link stopped working (a new one was made, or it was revoked).
 */
export function linksToCopy(sent: SentInvitation[], email?: string): SentInvitation[] {
  return sent.filter((s) => !s.result.emailSent && s.email !== email)
}

export type PeopleData = {
  members: OrgMember[]
  /** Suspended, removed and deactivated memberships, counted by the database. */
  inactive: number
  /** Null until the database has the list (0044): the page then works without it. */
  suspended: SuspendedMember[] | null
}
