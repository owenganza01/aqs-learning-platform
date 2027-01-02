import { useState } from 'react'
import { Badge, Button, Card, EmptyState, Table, TextField, type TableColumn } from '../../../components/ui'
import styles from './LearnerProfile.module.css'
import { query } from '../../api'
import { myOrganizationNames } from '../../data/learning'
import { forgetKept } from '../../kept-data'
import { ActionFeedback } from '../../components/States'
import { PageHeader } from '../../../components/layout/PageHeader'
import { LiveShell } from '../../components/LiveShell'
import { learnerShell } from '../../navigation'
import { useSession, type Membership, type OrgRole } from '../../session-context'
import { useAction, useResource } from '../../useResource'

/*
 * Profile at /profile (profile draft). The display name is the one field a person may change
 * (0002 grants UPDATE on full_name only); the email comes from Google and is read-only.
 * UAT-D02: a blank name is refused here and, since 0045, by the database ('AQS: enter a display name').
 */

const NAME_REQUIRED = 'Enter a display name.'

const ROLE_LABEL: Record<OrgRole, string> = { org_admin: 'Organization Admin', instructor: 'Instructor', learner: 'Learner' }

/** An active membership whose organization can't be read: the organization itself is closed (P11). */
type RowStatus = Membership['status'] | 'unavailable'

type Row = { key: string; organization: string; roles: string; status: RowStatus }

const STATUS_LABEL: Record<RowStatus, string> = { active: 'Active', suspended: 'Suspended', removed: 'Removed', unavailable: 'Not available' }

const EXPLAINED: Array<[RowStatus, string]> = [
  ['suspended', 'Suspended: your access is paused.'],
  ['removed', 'Removed: your access has ended.'],
  ['unavailable', 'Not available: the organization is closed for the moment.'],
]

const columns: Array<TableColumn<Row>> = [
  { key: 'organization', header: 'Organization', render: (row) => <span className={styles.strong}>{row.organization}</span> },
  { key: 'role', header: 'Role', render: (row) => row.roles },
  {
    key: 'status',
    header: 'Status',
    render: (row) => <Badge tone={row.status === 'active' ? 'success' : undefined}>{STATUS_LABEL[row.status]}</Badge>,
  },
]

export default function LiveProfile() {
  const { me } = useSession()
  const person = me.state === 'ready' ? me.data : null
  const [name, setName] = useState(person?.fullName ?? '')
  const [saved, setSaved] = useState(false)
  const [nameError, setNameError] = useState<string | null>(null)
  const save = useAction(async (value: string) => {
    await query((db) => db.from('profiles').update({ full_name: value.trim() }).eq('id', person?.id ?? ''))
    forgetKept()
  })
  const unnamed = person?.memberships.some((m) => !m.org) ?? false
  // Without an answer the rows say that the name is not available.
  const names = useResource(() => (unnamed ? myOrganizationNames().catch(() => null) : Promise.resolve(null)), `${person?.id}:${unnamed}`)
  if (!person) return null

  const rows: Row[] = person.memberships.map((m) => ({
    key: m.membershipId,
    organization: m.org?.name ?? (names.state === 'loading' ? '' : (names.data?.get(m.orgId) ?? 'Organization name not available')),
    roles: m.roles.map((r) => ROLE_LABEL[r]).join(', '),
    status: m.status === 'active' && !m.org ? 'unavailable' : m.status,
  }))
  const explained = EXPLAINED.filter(([status]) => rows.some((r) => r.status === status))

  return (
    <LiveShell shell={learnerShell()}>
      <PageHeader title="Profile" description="Your account and your organizations." />

      <div className={styles.grid}>
        <Card padding="lg" className={styles.card}>
          <h2 className={styles.heading}>{person.fullName || person.email}</h2>
          <p>Signed in as {person.email}</p>
          <form
            onSubmit={async (event) => {
              event.preventDefault()
              setSaved(false)
              if (name.trim() === '') {
                setNameError(NAME_REQUIRED)
                document.getElementById('profile-name')?.focus()
                return
              }
              setNameError(null)
              if ((await save.run(name)).ok) {
                setSaved(true)
                me.reload()
              }
            }}
            style={{ display: 'grid', gap: 'var(--space-12)', marginTop: 'var(--space-16)' }}
          >
            <TextField
              id="profile-name"
              label="Display name"
              hint="Certificates you already have keep the name printed on them."
              value={name}
              maxLength={200}
              error={nameError ?? undefined}
              onChange={(e) => {
                setName(e.target.value)
                if (nameError && e.target.value.trim() !== '') setNameError(null)
              }}
            />
            <ActionFeedback error={save.error} success={saved ? 'Your name was saved.' : null} />
            <div>
              <Button type="submit" variant="secondary" loading={save.busy} disabled={name.trim() === person.fullName}>
                Save name
              </Button>
            </div>
          </form>
          <p className={styles.muted}>Your email comes from the account you signed in with and can't be changed here.</p>
        </Card>

        <Card padding="lg" className={styles.card}>
          <h2 className={styles.heading}>Organizations</h2>
          <div className={styles.tableWrap}>
            <Table
              caption="Your organizations"
              columns={columns}
              rows={rows}
              getRowKey={(row) => row.key}
              emptyMessage={
                <EmptyState title="You aren't a member of an organization yet" description="Ask your organization administrator to invite you." />
              }
            />
          </div>
          {explained.map(([status, text]) => (
            <p key={status} className={styles.muted}>
              {text}
            </p>
          ))}
          {explained.length > 0 ? <p className={styles.muted}>Your records are kept. Ask the organization's administrator if you have questions.</p> : null}
        </Card>
      </div>
    </LiveShell>
  )
}
