import { useState } from 'react'
import { Badge, Button, EmptyState, Pagination, Select, Table, TextField, revokeInvitation, useConfirm, usePagination, type BadgeTone, type TableColumn } from '../../../../components/ui'
import { ListPanel } from '../../../components/ListPanel/ListPanel'
import { ActionFeedback } from '../../../components/States'
import { invitationActions, type Invitation, type InvitationEmailStatus } from '../../../data/orgAdmin'
import { formatDate } from '../../../learner-model'
import { useAction } from '../../../useResource'
import type { SentInvitation } from './InviteDialog'
import { linksToCopy, ROLE_LABEL } from './people-model'
import { SentInvitations } from './SentInvitations'
import styles from './People.module.css'

/*
 * Invitations (I2: seven days, one address, can be revoked). One status says where each one is, with what to do
 * about it under it; the ones nobody has accepted are shown first. Organization Admin invitations belong to AQS.
 */
const PAGE_SIZE = 20

export type ShownInvitation = Invitation & { shown: Invitation['status'] }

const EMAIL: Record<InvitationEmailStatus, { label: string; tone: BadgeTone; next?: string }> = {
  queued: { label: 'Email on its way', tone: 'neutral' },
  sending: { label: 'Email on its way', tone: 'neutral' },
  accepted: { label: 'Email sent', tone: 'info' },
  delivered: { label: 'Email delivered', tone: 'info' },
  bounced: { label: 'Email bounced', tone: 'danger', next: 'Check the address, then invite the right one.' },
  complained: { label: 'Marked as spam', tone: 'danger', next: 'Tell them about it another way.' },
  failed: { label: 'Email not sent', tone: 'danger', next: 'Send it again.' },
}

function statusOf(i: ShownInvitation): { label: string; tone: BadgeTone; next: string } {
  if (i.shown === 'accepted') return { label: 'Accepted', tone: 'success', next: i.acceptedAt ? formatDate(i.acceptedAt) : '' }
  if (i.shown === 'revoked') return { label: 'Revoked', tone: 'neutral', next: 'The link no longer works.' }
  if (i.shown === 'expired') return { label: 'Expired', tone: 'warning', next: 'Send it again to give seven more days.' }
  const email = i.emailStatus ? EMAIL[i.emailStatus] : { label: 'Waiting', tone: 'info' as const, next: undefined }
  return { label: email.label, tone: email.tone, next: email.next ?? `Works until ${formatDate(i.expiresAt)}` }
}

type Show = 'open' | 'accepted' | 'revoked' | 'all'

export function InvitationsView({ invitations, platform = false, sent, onSent, onChanged }: { invitations: ShownInvitation[]; /** On the platform's own page AQS may also resend and revoke Organization Admin invitations. */ platform?: boolean; sent: SentInvitation[]; onSent: (sent: SentInvitation[]) => void; onChanged: () => void }) {
  const [show, setShow] = useState<Show>('open')
  const [query, setQuery] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const { confirm, dialog } = useConfirm()
  const act = useAction(async (work: () => Promise<void>) => {
    // A new action replaces the earlier result: an old "on its way" would hide this one's.
    onSent(linksToCopy(sent))
    setMessage(null)
    await work()
    onChanged()
  })

  const inView = (i: ShownInvitation, view: Show) => view === 'all' || (view === 'open' ? i.shown === 'pending' || i.shown === 'expired' : i.shown === view)
  const countIn = (view: Show) => invitations.filter((i) => inView(i, view)).length
  const needle = query.trim().toLowerCase()
  const visible = invitations.filter((i) => inView(i, show) && (needle === '' || i.email.toLowerCase().includes(needle)))
  const paged = usePagination(visible, PAGE_SIZE, `${show}|${needle}`)

  const columns: Array<TableColumn<ShownInvitation>> = [
    { key: 'email', header: 'Invited', render: (i) => <span className={styles.address}>{i.email}</span> },
    { key: 'role', header: 'Role', render: (i) => ROLE_LABEL[i.role] },
    {
      key: 'status',
      header: 'Status',
      render: (i) => {
        const status = statusOf(i)
        return (
          <div className={styles.status}>
            <Badge tone={status.tone}>{status.label}</Badge>
            {status.next ? <span className={styles.quiet}>{status.next}</span> : null}
          </div>
        )
      },
    },
    { key: 'sent', header: 'Sent', render: (i) => <span className={styles.quiet}>{formatDate(i.createdAt)}</span> },
    {
      key: 'actions',
      header: 'Actions',
      hideHeader: true,
      align: 'right',
      render: (i) => {
        if (i.shown !== 'pending' && i.shown !== 'expired') return null
        if (i.role === 'org_admin' && !platform) return <span className={styles.quiet}>Managed by AQS</span>
        return (
          <div className={styles.rowActions}>
            <Button
              variant="secondary"
              size="sm"
              needsConnection
              disabled={act.busy}
              onClick={() => void act.run(async () => {
                const result = await invitationActions.resend(i.id)
                onSent([...linksToCopy(sent, i.email), { email: i.email, result }])
              })}
            >
              Send again<span className="visually-hidden"> to {i.email}</span>
            </Button>
            {i.shown === 'pending' ? (
              <Button
                variant="text"
                size="sm"
                needsConnection
                disabled={act.busy}
                onClick={async () => {
                  if (await confirm(revokeInvitation(i.email)))
                    void act.run(async () => {
                      await invitationActions.revoke(i.id)
                      onSent(linksToCopy(sent, i.email))
                      setMessage(`The invitation for ${i.email} was revoked.`)
                    })
                }}
              >
                Revoke<span className="visually-hidden"> the invitation for {i.email}</span>
              </Button>
            ) : null}
          </div>
        )
      },
    },
  ]

  return (
    <>
      {dialog}
      <SentInvitations sent={sent} />
      <ActionFeedback error={act.error} success={message} />
      <ListPanel
        label="Invitation list"
        toolbar={
          <>
            <TextField id="invitation-search" label="Search by email" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
            <Select
              id="invitation-status"
              label="Show"
              value={show}
              onChange={(e) => setShow(e.target.value as Show)}
              options={[
                { value: 'open', label: `Not accepted yet (${countIn('open')})` },
                { value: 'accepted', label: `Accepted (${countIn('accepted')})` },
                { value: 'revoked', label: `Revoked (${countIn('revoked')})` },
                { value: 'all', label: `All (${invitations.length})` },
              ]}
            />
          </>
        }
      >
        <Table
          caption="Invitations"
          columns={columns}
          rows={paged.items}
          getRowKey={(i) => i.id}
          emptyMessage={
            needle !== '' ? (
              <EmptyState illustration="invitation" title="No invitations match" description="Try another email address, or show all invitations." />
            ) : show === 'open' ? (
              <EmptyState illustration="invitation" title={invitations.length === 0 ? 'No invitations yet' : 'Nobody is still to answer'} description="Send one with the invite button at the top. Each link works for seven days, and only for the address it was sent to." />
            ) : (
              <EmptyState illustration="invitation" title="No invitations here" description="Choose another option in Show." />
            )
          }
        />
        <Pagination label="Invitations" noun="invitations" singular="invitation" page={paged.page} pageCount={paged.pageCount} start={paged.start} end={paged.end} total={paged.total} onPageChange={paged.setPage} />
      </ListPanel>
    </>
  )
}
