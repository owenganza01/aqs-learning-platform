import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { PageHeader } from '../../../../components/layout/PageHeader'
import { Button, Tabs } from '../../../../components/ui'
import { EmailDomains } from '../../../components/EmailDomains'
import { FocusOnOpen } from '../../../components/FocusOnOpen'
import { LiveShell } from '../../../components/LiveShell'
import { Loaded, ReloadFailed } from '../../../components/States'
import { UnsavedChanges } from '../../../components/UnsavedChanges'
import { organizationDomains } from '../../../data/domains'
import { countInactiveMemberships, listInvitations, listMembers, listSuspendedMembers } from '../../../data/orgAdmin'
import { orgAdminShell } from '../../../navigation'
import { useCurrentOrg } from '../../../org-context'
import { useResource } from '../../../useResource'
import { InvitationsView } from './InvitationsView'
import { InviteDialog, type SentInvitation } from './InviteDialog'
import { MembersView } from './MembersView'
import { linksToCopy } from './people-model'
import styles from './People.module.css'

/*
 * People at /o/:orgSlug/manage/members (redesign, 26 December 2026; Figma page 12, K1 to K4). Members, invitations and
 * email domains used to be two pages, one of them with a form, a list and settings under each other. They are one
 * job, so they are one page with a view for each (?tab=invitations, ?tab=domains) and one way to invite from anywhere.
 * The address /manage/invitations still arrives. Each view loads and fails on its own.
 */
const VIEWS = ['members', 'invitations', 'domains'] as const
type View = (typeof VIEWS)[number]

export default function LiveOrgPeople() {
  const org = useCurrentOrg()
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab')
  const view: View = VIEWS.includes(asked as View) ? (asked as View) : 'members'
  const [inviting, setInviting] = useState(params.get('invite') !== null && org.status !== 'suspended')
  const [sent, setSent] = useState<SentInvitation[]>([])

  const people = useResource(async () => {
    const [members, inactive, suspended] = await Promise.all([listMembers(org.id), countInactiveMemberships(org.id), listSuspendedMembers(org.id)])
    return { members, inactive, suspended }
  }, org.id, { keepOnReloadError: true })
  const invitations = useResource(async () => {
    const rows = await listInvitations(org.id, { emailStatus: true })
    const now = Date.now()
    return rows.map((i) => ({ ...i, shown: i.status === 'pending' && Date.parse(i.expiresAt) <= now ? ('expired' as const) : i.status }))
  }, org.id, { keepOnReloadError: true })
  const domains = useResource(() => organizationDomains(org.id), `domains:${org.id}`, { keepOnReloadError: true })

  const go = (next: View) => setParams(next === 'members' ? {} : { tab: next }, { replace: true })
  const waiting = invitations.state === 'ready' ? invitations.data.filter((i) => i.shown === 'pending' || i.shown === 'expired').length : undefined

  return (
    <LiveShell shell={orgAdminShell(org.slug, org.name)}>
      <PageHeader
        title="People"
        description="Who belongs to your organization, what they can do, and how others join."
        actions={
          <Button id="invite-people" iconStart="plus" disabled={org.status === 'suspended'} onClick={() => setInviting(true)}>
            Invite people
          </Button>
        }
      />
      {/* A link opened the dialog: the address says so only once, and closing it goes to the button above. */}
      {params.has('invite') ? <FocusOnOpen target="invite-people" onDone={() => go(view)} /> : null}
      <UnsavedChanges
        title="Leave without sending?"
        message="The addresses you typed aren't sent yet. If you leave now, they're lost."
        leaveLabel="Leave without sending"
      >
        {inviting ? (
          <InviteDialog
            orgId={org.id}
            startRole={params.get('invite') === 'instructor' ? 'instructor' : 'learner'}
            onSent={(added) => {
              setSent((before) => [...linksToCopy(before), ...added])
              invitations.reload()
              go('invitations')
            }}
            onClose={() => setInviting(false)}
          />
        ) : null}
      </UnsavedChanges>
      <Tabs
        label="People"
        value={view}
        onChange={(id) => {
          setSent((before) => linksToCopy(before))
          go(id as View)
        }}
        items={[
          {
            id: 'members',
            label: 'Members',
            count: people.state === 'ready' ? people.data.members.length : undefined,
            content: (
              <div className={styles.view}>
                {people.state === 'ready' && people.reloadError ? <ReloadFailed error={people.reloadError} onRetry={people.reload} /> : null}
                <Loaded resource={people} label="Loading members" loading="table">
                  {(data) => <MembersView org={org} data={data} onChanged={people.reload} />}
                </Loaded>
              </div>
            ),
          },
          {
            id: 'invitations',
            label: 'Invitations',
            count: waiting,
            countLabel: 'not accepted yet',
            content: (
              <div className={styles.view}>
                {invitations.state === 'ready' && invitations.reloadError ? <ReloadFailed error={invitations.reloadError} onRetry={invitations.reload} /> : null}
                <Loaded resource={invitations} label="Loading invitations" loading="table">
                  {(data) => <InvitationsView invitations={data} sent={sent} onSent={setSent} onChanged={invitations.reload} />}
                </Loaded>
              </div>
            ),
          },
          {
            id: 'domains',
            label: 'Email domains',
            count: domains.state === 'ready' ? domains.data.length : undefined,
            content: <EmailDomains orgId={org.id} list={domains} view="org_admin" />,
          },
        ]}
      />
    </LiveShell>
  )
}
