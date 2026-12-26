import { Badge, Button, EmptyState } from '../../../../components/ui'
import { formatDate } from '../../../learner-model'
import type { SentInvitation } from '../../manage/people/InviteDialog'
import { InvitationsView, type ShownInvitation } from '../../manage/people/InvitationsView'
import styles from './Organization.module.css'

/** Organization Admins without their names (Q-L11-2), the people the request proposed, and the invitations AQS may see (P15). */
export function AdminsView({
  admins,
  invitations,
  proposed,
  canInvite,
  onInvite,
  sent,
  onSent,
  onChanged,
}: {
  admins: Array<{ userId: string; since: string }>
  invitations: ShownInvitation[]
  proposed: { emails: string[]; reference: string } | null
  canInvite: boolean
  onInvite: (email: string) => void
  sent: SentInvitation[]
  onSent: (sent: SentInvitation[]) => void
  onChanged: () => void
}) {
  const invited = new Set(invitations.map((i) => i.email.toLowerCase()))
  return (
    <div className={styles.view}>
      <InvitationsView invitations={invitations} platform sent={sent} onSent={onSent} onChanged={onChanged} />
      <p className={styles.quiet}>You see invitations to Organization Admins that are waiting, and the ones you sent. The organization sees its own.</p>

      {proposed ? (
        <section className={styles.panel} aria-labelledby="proposed-heading">
          <h2 id="proposed-heading" className={styles.heading}>
            Named in the request
          </h2>
          <p className={styles.quiet}>Request {proposed.reference} asked for these people as admins. Approving it invited them.</p>
          <ul className={styles.rows}>
            {proposed.emails.map((email) => (
              <li key={email} className={styles.row}>
                <span>{email}</span>
                {invited.has(email.toLowerCase()) ? (
                  <Badge tone="info">Invitation exists</Badge>
                ) : (
                  <Button variant="secondary" size="sm" disabled={!canInvite} onClick={() => onInvite(email)}>
                    Invite<span className="visually-hidden"> {email} as Organization Admin</span>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className={styles.panel} aria-labelledby="admins-heading">
        <h2 id="admins-heading" className={styles.heading}>
          Organization Admins
        </h2>
        {admins.length === 0 ? (
          <EmptyState title="No Organization Admin yet" description="Someone becomes one by accepting an invitation with Google." />
        ) : (
          <ul className={styles.rows}>
            {admins.map((a, index) => (
              <li key={a.userId} className={styles.row}>
                <span>Organization Admin {index + 1}</span>
                <span className={styles.quiet}>Since {formatDate(a.since)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className={styles.quiet}>Names and email addresses aren’t shown here. Use the support lookup for a case.</p>
      </section>
    </div>
  )
}
