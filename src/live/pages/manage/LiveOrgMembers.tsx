import { useMemo, useState } from 'react'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Avatar, Badge, Button, ButtonLink, EmptyState, Pagination, Table, Tabs, TextField, usePagination, type BadgeTone, type TableColumn, useConfirm, highImpact } from '../../../components/ui'
import styles from '../../../pages/OrgAdminMembersPage.module.css'
import { ActionFeedback, ErrorBanner, LoadingBlock } from '../../components/States'
import { LiveShell } from '../../components/LiveShell'
import { countInactiveMemberships, listMembers, listSuspendedMembers, memberActions, type OrgMember, type SuspendedMember } from '../../data/orgAdmin'
import { formatDate } from '../../learner-model'
import { orgAdminShell } from '../../navigation'
import { useCurrentOrg } from '../../org-context'
import { useSession, type OrgRole } from '../../session-context'
import { useAction, useResource } from '../../useResource'

/*
 * Members at /o/:orgSlug/manage/members (Members design, archived reference). Active members
 * with names and email addresses (P7). Organization Admins add or remove the Instructor and
 * Learner roles, and suspend or remove members; Organization Admin roles and admins'
 * memberships are changed only by a Platform Admin, and nobody changes their own (0003).
 * WP-8 (0044): suspended members have their own tab, where an admin gives access back. A suspended
 * admin is shown without the action, because only a Platform Admin changes an admin's membership.
 * "Last active" is not recorded in the first release, so it shows the membership date instead.
 */

type Filter = 'all' | OrgRole | 'suspended'
const PAGE_SIZE = 8
const ROLE_LABEL: Record<OrgRole, string> = { learner: 'Learner', instructor: 'Instructor', org_admin: 'Organization Admin' }
const ROLE_TONE: Record<OrgRole, BadgeTone> = { learner: 'neutral', instructor: 'info', org_admin: 'violet' }

export default function LiveOrgMembers() {
  const org = useCurrentOrg()
  const { userId } = useSession()
  const data = useResource(async () => {
    const [members, inactive, suspended] = await Promise.all([listMembers(org.id), countInactiveMemberships(org.id), listSuspendedMembers(org.id)])
    return { members, inactive, suspended }
  }, org.id)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  // CM3-1 (G16): one accessible confirmation instead of window.confirm.
  const { confirm, dialog } = useConfirm()
  const act = useAction(async (work: () => Promise<unknown>, done: string) => {
    setMessage(null)
    await work()
    setMessage(done)
    data.reload()
  })

  const members = useMemo(() => (data.state === 'ready' ? data.data.members : []), [data])
  // Null until the database has the list (0044): the page then works as it did.
  const suspended = data.state === 'ready' ? data.data.suspended : null
  const needle = query.trim().toLowerCase()
  const matches = (m: { fullName: string; email: string }) => needle === '' || m.fullName.toLowerCase().includes(needle) || m.email.toLowerCase().includes(needle)
  const visible = members.filter((m) => (filter === 'all' || (filter !== 'suspended' && m.roles.includes(filter))) && matches(m))
  const visibleSuspended = (suspended ?? []).filter(matches)
  const paged = usePagination(visible, PAGE_SIZE, `${filter}|${needle}`)
  const pagedSuspended = usePagination(visibleSuspended, PAGE_SIZE, `suspended|${needle}`)
  const count = (role: OrgRole) => members.filter((m) => m.roles.includes(role)).length

  const who = (m: { fullName: string; email: string }) => m.fullName || m.email

  const personColumns: Array<TableColumn<OrgMember | SuspendedMember>> = [
    {
      key: 'name',
      header: 'Name and email',
      render: (m) => (
        // Phase 3 (audit E15): the email sits under the name, as in Figma, so the row actions fit on one line.
        <div className={styles.nameCell}>
          <Avatar name={m.fullName || m.email} size="sm" decorative />
          <span className={styles.nameStack}>
            <span className={styles.name}>{m.fullName || '—'}</span>
            <span className={styles.muted}>{m.email}</span>
          </span>
        </div>
      ),
    },
    {
      key: 'roles',
      header: 'Roles',
      render: (m) => (
        <div className={styles.badges}>
          {m.roles.map((role) => (
            <Badge key={role} tone={ROLE_TONE[role]}>
              {ROLE_LABEL[role]}
            </Badge>
          ))}
        </div>
      ),
    },
  ]

  const columns: Array<TableColumn<OrgMember>> = [
    ...personColumns,
    { key: 'since', header: 'Member since', render: (m) => <span className={styles.muted}>{formatDate(m.memberSince)}</span> },
    {
      key: 'actions',
      header: <span className="visually-hidden">Actions</span>,
      render: (m) => {
        if (m.userId === userId || m.roles.includes('org_admin')) return <span className={styles.muted}>—</span>
        const toggle = (role: 'instructor' | 'learner') => {
          const has = m.roles.includes(role)
          if (has && m.roles.length === 1) return null
          return (
            <Button
              key={role}
              variant="text"
              size="sm"
              disabled={act.busy}
              onClick={() =>
                act.run(
                  () => (has ? memberActions.revokeRole(org.id, m.userId, role) : memberActions.grantRole(org.id, m.userId, role)),
                  `${has ? 'Removed' : 'Added'} the ${ROLE_LABEL[role]} role ${has ? 'from' : 'for'} ${m.fullName || m.email}.`,
                )
              }
            >
              {has ? `Remove ${ROLE_LABEL[role]}` : `Make ${ROLE_LABEL[role]}`}
              <span className="visually-hidden"> {m.fullName || m.email}</span>
            </Button>
          )
        }
        return (
          <div className={styles.actions}>
            <div className={styles.badges}>
              {toggle('instructor')}
              {toggle('learner')}
            </div>
            {/* Assignment 2.5: actions that end someone's access sit apart from routine role changes. */}
            <div className={styles.accessActions} role="group" aria-label={`Access for ${who(m)}`}>
              <Button needsConnection
                variant="text"
                size="sm"
                disabled={act.busy}
                onClick={async () => {
                  const ok = await confirm(
                    highImpact({
                      title: `Suspend ${who(m)}?`,
                      happens: `They lose access to ${org.name} and its courses straight away.`,
                      kept: 'Their roles and learning records are kept.',
                      canUndo: true,
                      undo: suspended ? 'You can lift the suspension later, under Suspended on this page.' : "Lifting a suspension isn't available on this page yet: ask AQS support.",
                      confirmLabel: 'Suspend member',
                    }),
                  )
                  if (ok) void act.run(() => memberActions.setStatus(org.id, m.userId, 'suspended'), `${who(m)} is suspended.`)
                }}
              >
                Suspend<span className="visually-hidden"> {who(m)}</span>
              </Button>
              <Button needsConnection
                variant="text"
                size="sm"
                disabled={act.busy}
                onClick={async () => {
                  const ok = await confirm(
                    highImpact({
                      title: `Remove ${who(m)} from ${org.name}?`,
                      happens: `They lose access to ${org.name} and its courses, and leave the member list.`,
                      kept: 'Their learning records are kept.',
                      canUndo: true,
                      undo: 'To bring them back later, send them a new invitation. They return with the invited role only.',
                      confirmLabel: 'Remove member',
                    }),
                  )
                  if (ok) void act.run(() => memberActions.setStatus(org.id, m.userId, 'removed'), `${who(m)} was removed.`)
                }}
              >
                Remove<span className="visually-hidden"> {who(m)}</span>
              </Button>
            </div>
          </div>
        )
      },
    },
  ]

  const suspendedColumns: Array<TableColumn<SuspendedMember>> = [
    ...personColumns,
    { key: 'since', header: 'Suspended since', render: (m) => <span className={styles.muted}>{formatDate(m.suspendedSince)}</span> },
    {
      key: 'actions',
      header: <span className="visually-hidden">Actions</span>,
      render: (m) => {
        if (m.userId === userId || m.roles.includes('org_admin')) return <span className={styles.muted}>Only AQS can change an Organization Admin’s access</span>
        const roles = m.roles.map((role) => ROLE_LABEL[role]).join(' and ')
        return (
          <Button needsConnection
            variant="text"
            size="sm"
            disabled={act.busy}
            onClick={async () => {
              const ok = await confirm(
                highImpact({
                  title: `Lift the suspension of ${who(m)}?`,
                  happens: `They get back their access to ${org.name} and its courses straight away, with the role they had: ${roles}.`,
                  kept: 'Their learning records are as they left them.',
                  canUndo: true,
                  undo: 'You can suspend them again at any time.',
                  confirmLabel: 'Lift suspension',
                  tone: 'default',
                }),
              )
              if (ok) void act.run(() => memberActions.setStatus(org.id, m.userId, 'active'), `${who(m)} is a member again.`)
            }}
          >
            Lift suspension<span className="visually-hidden"> of {who(m)}</span>
          </Button>
        )
      },
    },
  ]
  // Suspended members are listed, so only the others are left to mention.
  const unlisted = data.state === 'ready' ? data.data.inactive - (suspended?.length ?? 0) : 0

  return (
    <LiveShell shell={orgAdminShell(org.slug, org.name)}>
      {dialog}
      <PageHeader
        title="Members"
        description="Manage your people, their roles and access to learning."
        actions={
          <ButtonLink to={`/o/${org.slug}/manage/invitations`} variant="primary" iconStart="plus">
            Invite members
          </ButtonLink>
        }
      />
      <ActionFeedback error={act.error} success={message} />
      {data.state === 'loading' ? <LoadingBlock label="Loading members" shape="table" /> : null}
      {data.state === 'error' ? <ErrorBanner error={data.error} onRetry={data.reload} /> : null}
      {data.state === 'ready' ? (
        <>
          <Tabs
            label={suspended ? 'Filter members by role or status' : 'Filter members by role'}
            value={filter}
            onChange={(id) => setFilter(id as Filter)}
            items={[
              { id: 'all', label: 'All', count: members.length, content: null },
              { id: 'learner', label: 'Learners', count: count('learner'), content: null },
              { id: 'instructor', label: 'Instructors', count: count('instructor'), content: null },
              { id: 'org_admin', label: 'Organization Admins', count: count('org_admin'), content: null },
              ...(suspended ? [{ id: 'suspended', label: 'Suspended', count: suspended.length, content: null }] : []),
            ]}
          />
          <section aria-label="Member list" className={styles.panel}>
            <div className={styles.toolbar}>
              <TextField id="member-search" label="Search by name or email" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            {filter === 'suspended' ? (
              <>
                <div className={styles.tableWrap}>
                  <Table
                    caption="Suspended members"
                    columns={suspendedColumns}
                    rows={pagedSuspended.items}
                    getRowKey={(m) => m.userId}
                    emptyMessage={
                      suspended?.length ? (
                        <EmptyState illustration="no-people" title="No suspended members match" description="Try another name or email address." />
                      ) : (
                        <EmptyState illustration="no-people" title="Nobody is suspended" description="Members you suspend are listed here, so you can give them their access back." />
                      )
                    }
                  />
                </div>
                <Pagination
                  label="Suspended members"
                  noun="suspended members"
                  singular="suspended member"
                  page={pagedSuspended.page}
                  pageCount={pagedSuspended.pageCount}
                  start={pagedSuspended.start}
                  end={pagedSuspended.end}
                  total={pagedSuspended.total}
                  onPageChange={pagedSuspended.setPage}
                />
              </>
            ) : (
              <>
                <div className={styles.tableWrap}>
                  <Table
                    caption="Members"
                    columns={columns}
                    rows={paged.items}
                    getRowKey={(m) => m.userId}
                    emptyMessage={<EmptyState illustration="no-people" title="No members match" description="Try another name or email address, or choose a different tab." />}
                  />
                </div>
                <Pagination
                  label="Members"
                  noun="members"
                  singular="member"
                  page={paged.page}
                  pageCount={paged.pageCount}
                  start={paged.start}
                  end={paged.end}
                  total={paged.total}
                  onPageChange={paged.setPage}
                  note={unlisted > 0 ? `· ${unlisted} ${suspended ? 'removed or deactivated' : 'suspended or removed'} (not listed)` : undefined}
                />
              </>
            )}
          </section>
        </>
      ) : null}
    </LiveShell>
  )
}
