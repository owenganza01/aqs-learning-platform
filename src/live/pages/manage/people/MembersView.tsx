import { useState } from 'react'
import { ActionMenu, Avatar, Badge, Button, EmptyState, Pagination, Select, Table, TextField, highImpact, useConfirm, usePagination, type MenuAction, type TableColumn } from '../../../../components/ui'
import { useConnection } from '../../../../components/ui/Button/connection'
import { ListPanel } from '../../../components/ListPanel/ListPanel'
import { ActionFeedback } from '../../../components/States'
import { memberActions, type OrgMember, type SuspendedMember } from '../../../data/orgAdmin'
import { formatDate } from '../../../learner-model'
import { useSession, type OrgRole } from '../../../session-context'
import { useAction } from '../../../useResource'
import { ROLE_LABEL, type PeopleData } from './people-model'
import { RoleDialog, type ChangeableRole } from './RoleDialog'
import styles from './People.module.css'

/*
 * Members (P7). An Organization Admin changes the Learner and Instructor roles, suspends, lifts a suspension (0044)
 * and removes. Admins' own memberships are changed only by AQS, and nobody changes their own (0003): those rows have
 * no actions. Suspended people are a different list, because they have no access.
 */
const PAGE_SIZE = 20
type Row = { userId: string; fullName: string; email: string; roles: OrgRole[]; since: string; member: OrgMember | null; suspended: SuspendedMember | null }

const nameOf = (m: { fullName: string; email: string }) => m.fullName || m.email

export function MembersView({ org, data, onChanged }: { org: { id: string; name: string }; data: PeopleData; onChanged: () => void }) {
  const { userId } = useSession()
  const online = useConnection()
  const [show, setShow] = useState<'active' | 'suspended'>('active')
  const [role, setRole] = useState<OrgRole | ''>('')
  const [query, setQuery] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [changing, setChanging] = useState<OrgMember | null>(null)
  const { confirm, dialog } = useConfirm()
  const act = useAction(async (work: () => Promise<unknown>, done: string) => {
    setMessage(null)
    try {
      await work()
    } finally {
      // Two role changes are two calls: when the second fails, the list shows what the first one did.
      onChanged()
    }
    setMessage(done)
  })

  const { members, suspended } = data
  const rows: Row[] =
    show === 'suspended'
      ? (suspended ?? []).map((m) => ({ ...m, since: m.suspendedSince, member: null, suspended: m }))
      : members.map((m) => ({ ...m, since: m.memberSince, member: m, suspended: null }))
  const needle = query.trim().toLowerCase()
  const visible = rows.filter((m) => (role === '' || m.roles.includes(role)) && (needle === '' || m.fullName.toLowerCase().includes(needle) || m.email.toLowerCase().includes(needle)))
  const paged = usePagination(visible, PAGE_SIZE, `${show}|${role}|${needle}`)
  const filtered = needle !== '' || role !== ''
  const unlisted = data.inactive - (suspended?.length ?? 0)
  const waiting = act.busy || !online

  const suspend = async (m: OrgMember) => {
    const ok = await confirm(
      highImpact({
        title: `Suspend ${nameOf(m)}?`,
        happens: `They lose access to ${org.name} and its courses straight away.`,
        kept: 'Their roles and learning records are kept.',
        canUndo: true,
        undo: suspended ? 'You can lift the suspension later: choose Suspended in the list of members.' : "Lifting a suspension isn't available on this page yet: ask AQS support.",
        confirmLabel: 'Suspend member',
      }),
    )
    if (ok) void act.run(() => memberActions.setStatus(org.id, m.userId, 'suspended'), `${nameOf(m)} is suspended.`)
  }

  const remove = async (m: OrgMember) => {
    const ok = await confirm(
      highImpact({
        title: `Remove ${nameOf(m)} from ${org.name}?`,
        happens: `They lose access to ${org.name} and its courses, and leave the member list.`,
        kept: 'Their learning records are kept.',
        canUndo: true,
        undo: 'To bring them back later, send them a new invitation. They return with the invited role only.',
        confirmLabel: 'Remove member',
      }),
    )
    if (ok) void act.run(() => memberActions.setStatus(org.id, m.userId, 'removed'), `${nameOf(m)} was removed.`)
  }

  const lift = async (m: SuspendedMember) => {
    const ok = await confirm(
      highImpact({
        title: `Lift the suspension of ${nameOf(m)}?`,
        happens: `They get back their access to ${org.name} and its courses straight away, with the role they had: ${m.roles.map((r) => ROLE_LABEL[r]).join(' and ')}.`,
        kept: 'Their learning records are as they left them.',
        canUndo: true,
        undo: 'You can suspend them again at any time.',
        confirmLabel: 'Lift suspension',
        tone: 'default',
      }),
    )
    if (ok) void act.run(() => memberActions.setStatus(org.id, m.userId, 'active'), `${nameOf(m)} is a member again.`)
  }

  const saveRoles = async (m: OrgMember, roles: ChangeableRole[]) => {
    const all: ChangeableRole[] = ['learner', 'instructor']
    const result = await act.run(async () => {
      // Give before taking away: nobody may be left without a role.
      for (const r of all) if (roles.includes(r) && !m.roles.includes(r)) await memberActions.grantRole(org.id, m.userId, r)
      for (const r of all) if (!roles.includes(r) && m.roles.includes(r)) await memberActions.revokeRole(org.id, m.userId, r)
    }, `${nameOf(m)} is now ${roles.map((r) => (r === 'instructor' ? 'an Instructor' : 'a Learner')).join(' and ')}.`)
    setChanging(null)
    return result
  }

  const menu = (m: OrgMember): MenuAction[] => {
    const reason = online ? undefined : 'You are offline.'
    return [
      { label: 'Change role…', disabled: waiting, reason, onSelect: () => setChanging(m) },
      { label: 'Suspend…', disabled: waiting, reason, onSelect: () => void suspend(m) },
      { label: 'Remove from the organization…', tone: 'danger', disabled: waiting, reason, onSelect: () => void remove(m) },
    ]
  }

  const columns: Array<TableColumn<Row>> = [
    {
      key: 'person',
      header: 'Person',
      render: (m) => (
        <div className={styles.person}>
          <Avatar name={nameOf(m)} size="sm" decorative />
          <span className={styles.personText}>
            <span className={styles.personName}>
              {nameOf(m)} {m.userId === userId ? <Badge tone="neutral">You</Badge> : null}
            </span>
            {m.fullName ? <span className={styles.quiet}>{m.email}</span> : null}
          </span>
        </div>
      ),
    },
    { key: 'roles', header: 'Role', render: (m) => m.roles.map((r) => ROLE_LABEL[r]).join(', ') },
    { key: 'since', header: show === 'suspended' ? 'Suspended since' : 'Member since', render: (m) => <span className={styles.quiet}>{formatDate(m.since)}</span> },
    {
      key: 'actions',
      header: 'Actions',
      hideHeader: true,
      align: 'right',
      render: (m) => {
        if (m.userId === userId) return null
        if (m.roles.includes('org_admin')) return m.suspended ? <span className={styles.quiet}>Only AQS can change an Organization Admin’s access</span> : null
        if (m.suspended) {
          const person = m.suspended
          return (
            <Button variant="secondary" size="sm" needsConnection disabled={act.busy} onClick={() => void lift(person)}>
              Lift suspension<span className="visually-hidden"> of {nameOf(m)}</span>
            </Button>
          )
        }
        return m.member ? <ActionMenu label={`Actions for ${nameOf(m)}`} items={menu(m.member)} /> : null
      },
    },
  ]

  return (
    <>
      {dialog}
      {changing ? <RoleDialog member={changing} busy={act.busy} onSave={(roles) => void saveRoles(changing, roles)} onClose={() => setChanging(null)} /> : null}
      <ActionFeedback error={act.error} success={message} />
      <ListPanel
        label="Member list"
        toolbar={
          <>
            <TextField id="member-search" label="Search by name or email" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
            <Select
              id="member-role"
              label="Role"
              value={role}
              onChange={(e) => setRole(e.target.value as OrgRole | '')}
              options={[{ value: '', label: 'Every role' }, ...(['learner', 'instructor', 'org_admin'] as const).map((r) => ({ value: r, label: ROLE_LABEL[r] }))]}
            />
            {suspended ? (
              <Select
                id="member-status"
                label="Status"
                value={show}
                onChange={(e) => setShow(e.target.value as 'active' | 'suspended')}
                options={[
                  { value: 'active', label: `Active (${members.length})` },
                  { value: 'suspended', label: `Suspended (${suspended.length})` },
                ]}
              />
            ) : null}
          </>
        }
      >
        <Table
          caption={show === 'suspended' ? 'Suspended members' : 'Members'}
          columns={columns}
          rows={paged.items}
          getRowKey={(m) => m.userId}
          emptyMessage={
            filtered ? (
              <EmptyState illustration="no-people" title="Nobody matches" description="Try another name or email address, or choose a different role." />
            ) : show === 'suspended' ? (
              <EmptyState illustration="no-people" title="Nobody is suspended" description="Members you suspend are listed here, so you can give them their access back." />
            ) : (
              <EmptyState illustration="no-people" title="No members yet" description="People appear here once they accept an invitation." />
            )
          }
        />
        <Pagination
          label={show === 'suspended' ? 'Suspended members' : 'Members'}
          noun={show === 'suspended' ? 'suspended members' : 'members'}
          singular={show === 'suspended' ? 'suspended member' : 'member'}
          page={paged.page}
          pageCount={paged.pageCount}
          start={paged.start}
          end={paged.end}
          total={paged.total}
          onPageChange={paged.setPage}
          note={show === 'active' && !filtered && unlisted > 0 ? `· ${unlisted} ${suspended ? 'removed or deactivated' : 'suspended or removed'} (not listed)` : undefined}
        />
      </ListPanel>
    </>
  )
}
