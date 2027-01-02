import { useState } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Banner, Button, Card, CardHeader, EmptyState, Select, Table, TextField, revokeInvitation, useConfirm, type TableColumn } from '../../../components/ui'
import styles from './Users.module.css'
import { countOf } from '../../../lib/plural'
import homeTable from '../../components/Dashboard/HomeTable.module.css'
import { ActionFeedback } from '../../components/States'
import { LiveShell } from '../../components/LiveShell'
import { invitationActions } from '../../data/orgAdmin'
import { platformActions, platformReport } from '../../data/platform'
import { formatDate } from '../../learner-model'
import { platformShell } from '../../navigation'
import { useAction, useResource } from '../../useResource'
import { INVITATION_ROLE, INVITATION_STATUS, shownInvitationStatus } from '../../invitation-labels'

/*
 * Support lookup at /admin/users ("Users and roles" in the design; Assignment 3.5). In production this page is limited to L11 (P19): a
 * Platform Admin has no routine list of people. Organization Admins appear on each
 * organization's page (L11 P1); for a support case, the audited lookup below finds
 * invitations by email, organization or invitation ID. It needs a case reference and a
 * reason, and every completed lookup is recorded (L11 P2, P15).
 */

type Found = Awaited<ReturnType<typeof platformActions.findInvitations>>[number]

export default function LivePlatformUsers() {
  const [caseRef, setCaseRef] = useState('')
  const [reason, setReason] = useState('')
  const [email, setEmail] = useState('')
  const [orgId, setOrgId] = useState('')
  const [invitationId, setInvitationId] = useState('')
  const [found, setFound] = useState<{ rows: Found[]; at: number } | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const lookup = useAction(() =>
    platformActions.findInvitations(caseRef.trim(), reason.trim(), { orgId: orgId || undefined, email: email.trim() || undefined, invitationId: invitationId.trim() || undefined }),
  )
  const revoke = useAction((id: string) => invitationActions.revoke(id))
  const { confirm, dialog } = useConfirm()
  // Only for the names: without it the lookup works as before.
  const report = useResource(() => platformReport(), 'report-full', { keepAs: 'platform-report' })
  const organizations = (report.data ?? []).flatMap((r) => (r.orgId ? [{ value: r.orgId, label: r.orgName ?? '' }] : []))

  const organizationOf = (r: Found) => {
    const name = organizations.find((o) => o.value === r.org_id)?.label
    if (name) return <Link to={`/admin/organizations/${r.org_id}`}>{name}</Link>
    return report.state === 'loading' ? null : 'Organization name not available'
  }

  const columns: Array<TableColumn<Found>> = [
    {
      key: 'email',
      header: 'Email',
      render: (r) => (
        <div className={styles.invited}>
          <span className={homeTable.title}>{r.email}</span>
          <p className={homeTable.meta}>{organizationOf(r)}</p>
        </div>
      ),
    },
    { key: 'role', header: 'Role', render: (r) => INVITATION_ROLE[r.role] ?? r.role },
    { key: 'status', header: 'Status', render: (r) => {
        const shown = INVITATION_STATUS[shownInvitationStatus(r.status, r.expires_at, found?.at ?? 0)]
        return <Badge tone={shown?.tone}>{shown?.label ?? r.status}</Badge>
      } },
    { key: 'sent', header: 'Sent', render: (r) => formatDate(r.created_at) },
    { key: 'expires', header: 'Expires', render: (r) => formatDate(r.expires_at) },
    {
      key: 'actions',
      header: <span className="visually-hidden">Actions</span>,
      render: (r) =>
        r.status === 'pending' ? (
          <Button needsConnection
            variant="text"
            size="sm"
            onClick={async () => {
              if (!(await confirm(revokeInvitation(r.email)))) return
              if ((await revoke.run(r.id)).ok) {
                setMessage(`The invitation for ${r.email} was revoked.`)
                setFound((f) => (f ? { ...f, rows: f.rows.map((x) => (x.id === r.id ? { ...x, status: 'revoked' } : x)) } : f))
              }
            }}
          >
            Revoke<span className="visually-hidden"> {r.email}</span>
          </Button>
        ) : null,
    },
  ]

  return (
    <LiveShell shell={platformShell()}>
      {dialog}
      <PageHeader title="Support lookup" description="Support lookups for a specific case. There is no routine list of people." />
      <Banner tone="info">Every completed lookup is recorded with your case reference and reason.</Banner>
      <Card as="section" padding="lg" aria-label="Support lookup" className={styles.panel}>
        <CardHeader title="Find invitations" subtitle="Exact matches only. Give a case reference, a reason and at least one search field." headingLevel="h2" size="md" />
        <form
          style={{ display: 'grid', gap: 'var(--space-12)', maxWidth: 560 }}
          onSubmit={async (event) => {
            event.preventDefault()
            setMessage(null)
            // Results of an earlier search never stay beside a new one, or beside its error.
            setFound(null)
            revoke.clearError()
            const result = await lookup.run()
            if (result.ok) setFound({ rows: result.value, at: Date.now() })
          }}
        >
          <TextField id="case-ref" label="Case reference" required value={caseRef} onChange={(e) => setCaseRef(e.target.value)} />
          <TextField id="case-reason" label="Reason" required value={reason} onChange={(e) => setReason(e.target.value)} />
          <TextField id="case-email" label="Email address" type="email" optional value={email} onChange={(e) => setEmail(e.target.value)} />
          <Select id="case-organization" label="Organization" optional value={orgId} onChange={(e) => setOrgId(e.target.value)} options={[{ value: '', label: 'Any organization' }, ...organizations]} />
          <TextField id="case-invitation" label="Invitation ID" optional value={invitationId} onChange={(e) => setInvitationId(e.target.value)} />
          <ActionFeedback error={lookup.error ?? revoke.error} success={message} />
          <div className={styles.lookup}>
            <Button type="submit" loading={lookup.busy} disabled={!caseRef.trim() || !reason.trim() || (!email.trim() && !orgId && !invitationId.trim())}>
              Look up
            </Button>
            {/* The results come below a tall form, so the button says that they are there. A revoke speaks for itself. */}
            <p className={styles.count} role="status">
              {!found || message ? '' : found.rows.length === 0 ? 'No invitations match.' : `${countOf(found.rows.length, 'invitation')} found. See ${found.rows.length === 1 ? 'it' : 'them'} below.`}
            </p>
          </div>
        </form>
      </Card>
      {found ? (
        <section className={styles.panel} aria-label="Lookup results">
          <div className={styles.tableWrap}>
            <Table density="compact" caption="Lookup results" columns={columns} rows={found.rows} getRowKey={(r) => r.id} emptyMessage={<EmptyState title="No invitations match" description="Check what you entered. An email address must be complete." />} />
          </div>
        </section>
      ) : null}
    </LiveShell>
  )
}
