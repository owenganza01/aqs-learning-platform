import type { BadgeTone } from '../components/ui'

/** The words for an invitation's role and status, the same on every page that lists invitations. */
export const INVITATION_ROLE: Record<string, string> = { learner: 'Learner', instructor: 'Instructor', org_admin: 'Organization Admin' }

export const INVITATION_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  pending: { label: 'Pending', tone: 'info' },
  expired: { label: 'Expired', tone: 'neutral' },
  revoked: { label: 'Revoked', tone: 'danger' },
  accepted: { label: 'Accepted', tone: 'success' },
}

/** The database keeps an unanswered invitation as pending; past its expiry date it no longer works. */
export function shownInvitationStatus<S extends string>(status: S, expiresAt: string, now: number): S | 'expired' {
  return status === 'pending' && Date.parse(expiresAt) <= now ? 'expired' : status
}
