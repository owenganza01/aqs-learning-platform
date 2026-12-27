import { useState } from 'react'
import { useLocation, useParams, useSearchParams } from 'react-router'
import { PageHeader } from '../../../../components/layout/PageHeader'
import { PageTrail } from '../../../../components/layout/PageTrail'
import { ActionMenu, Badge, Banner, Button, Tabs, highImpact, useConfirm } from '../../../../components/ui'
import { countOf } from '../../../../lib/plural'
import { NotFound } from '../../../../pages/NotFound'
import { Figures } from '../../../components/Dashboard/Dashboard'
import { EmailDomains } from '../../../components/EmailDomains'
import { LiveShell } from '../../../components/LiveShell'
import { ActionFeedback, ErrorBanner, LoadingBlock, ReloadFailed } from '../../../components/States'
import { UnsavedChanges } from '../../../components/UnsavedChanges'
import { organizationDomains } from '../../../data/domains'
import { organizationProfile, originRequest } from '../../../data/onboarding'
import { invitationEmailStatuses } from '../../../data/orgAdmin'
import { getOrganization, orgAdminMemberships, platformActions, platformInvitations, platformReport, type PlatformOrg } from '../../../data/platform'
import { formatDate } from '../../../learner-model'
import { platformShell } from '../../../navigation'
import { useSession } from '../../../session-context'
import { useAction, useResource } from '../../../useResource'
import { InviteDialog, type SentInvitation } from '../../manage/people/InviteDialog'
import type { ShownInvitation } from '../../manage/people/InvitationsView'
import { linksToCopy } from '../../manage/people/people-model'
import { ORG_STATUS } from '../org-status'
import { AdminsView } from './AdminsView'
import { DetailsView } from './DetailsView'
import styles from './Organization.module.css'

/*
 * One organization at /admin/organizations/:orgId (redesign, 26 December 2026; Figma page 12, K9). It used to be eight
 * cards under each other. Now the header says what it is and what can be done to it, and four views hold the rest:
 * Overview (what is left to do, and counts, P19), People, Email domains and Details.
 *
 * A Platform Admin's routine view (L11 P1): Organization Admins are counted and dated, never named (Q-L11-2); the
 * support lookup is for a case. Activation needs an accepted Organization Admin invitation (P12). The database checks
 * all of it and explains a refusal.
 */
const VIEWS = ['overview', 'people', 'domains', 'details'] as const
type View = (typeof VIEWS)[number]

export default function LivePlatformOrganizationDetail() {
  return (
    <LiveShell shell={platformShell()}>
      <UnsavedChanges message="Your changes to this organization's details aren't saved yet.">
        <OrganizationPage />
      </UnsavedChanges>
    </LiveShell>
  )
}

function OrganizationPage() {
  const { orgId = '' } = useParams()
  const { me, userId } = useSession()
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab')
  const view: View = VIEWS.includes(asked as View) ? (asked as View) : 'overview'
  const go = (next: View) => setParams(next === 'overview' ? {} : { tab: next }, { replace: true })
  const created = (useLocation().state as { created?: string } | null)?.created

  const data = useResource(async () => {
    const found = getOrganization(orgId)
    // WP3 (0021): the profile and the request that created the organization. If these two fail, the rest still works.
    const rest = Promise.all([
      platformReport(orgId),
      orgAdminMemberships(orgId),
      platformInvitations(orgId, userId),
      organizationProfile(orgId).catch(() => undefined),
      originRequest(orgId).catch(() => null),
    ])
    rest.catch(() => {}) // Reported below, unless the organization itself does not exist.
    const org = await found
    if (!org) return null
    const [report, admins, rows, profile, origin] = await rest
    const emails = await invitationEmailStatuses(rows.filter((r) => r.status === 'pending').map((r) => r.id))
    const now = Date.now()
    const invitations = rows.map(
      (r) =>
        ({
          id: r.id,
          email: r.email,
          role: r.role,
          status: r.status,
          shown: r.status === 'pending' && Date.parse(r.expires_at) <= now ? 'expired' : r.status,
          createdAt: r.created_at,
          expiresAt: r.expires_at,
          acceptedAt: r.accepted_at,
          emailStatus: emails.get(r.id) ?? null,
        }) as ShownInvitation,
    )
    return { org, row: report[0] ?? null, admins, invitations, profile, origin }
  }, `${orgId}:${userId}`, { keepOnReloadError: true })
  const domains = useResource(() => organizationDomains(orgId), `domains:${orgId}`, { keepOnReloadError: true })

  const [inviting, setInviting] = useState<string | null>(null)
  const [sent, setSent] = useState<SentInvitation[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const { confirm, dialog } = useConfirm()
  const act = useAction(async (work: () => Promise<unknown>, done: string) => {
    setMessage(null)
    await work()
    setMessage(done)
    data.reload()
  })

  if (data.state === 'loading') return <LoadingBlock shape="detail" label="Loading organization" rows={4} />
  if (data.state === 'error') return <ErrorBanner error={data.error} onRetry={data.reload} />
  if (!data.data) return <NotFound />
  const { org, row, admins, invitations, profile, origin } = data.data
  const status = ORG_STATUS[org.status]
  const suspended = org.status === 'suspended'
  const waiting = invitations.filter((i) => i.role === 'org_admin' && i.shown === 'pending').length

  const setStatus = async (next: 'active' | 'suspended') => {
    if (await confirm(highImpact(statusChange(org, next)))) {
      const done = next === 'suspended' ? `${org.name} is suspended.` : org.status === 'draft' ? `${org.name} is active.` : `${org.name} is active again.`
      await act.run(() => platformActions.setStatus(org.id, next), done)
    }
  }
  const invite = (startWith = '') => {
    setMessage(null)
    setInviting(startWith)
  }

  return (
    <>
      {dialog}
      <PageTrail trail={[{ label: 'Organizations', to: '/admin/organizations' }, { label: org.name }]} />
      <PageHeader
        title={
          <span className={styles.titleRow}>
            {org.name} <Badge tone={status.tone}>{status.label}</Badge>
          </span>
        }
        description={`/o/${org.slug} · created ${formatDate(org.createdAt)}${org.activatedAt ? ` · activated ${formatDate(org.activatedAt)}` : ''}`}
        actions={
          <>
            {suspended ? (
              <Button needsConnection loading={act.busy} onClick={() => void setStatus('active')}>
                Reactivate organization
              </Button>
            ) : (
              <Button variant={org.status === 'draft' && admins.length > 0 ? 'secondary' : 'primary'} iconStart="plus" onClick={() => invite()}>
                Invite an admin
              </Button>
            )}
            {org.status === 'active' ? <ActionMenu label={`More actions for ${org.name}`} items={[{ label: 'Suspend organization…', tone: 'danger', disabled: act.busy, onSelect: () => void setStatus('suspended') }]} /> : null}
          </>
        }
      />
      {inviting !== null ? (
        <InviteDialog
          orgId={org.id}
          admins
          startWith={inviting}
          onSent={(added) => {
            setSent((before) => [...linksToCopy(before), ...added])
            data.reload()
            go('people')
          }}
          onClose={() => setInviting(null)}
        />
      ) : null}
      <div className={styles.messages}>
        {created && !message ? (
          <Banner tone="success">
            {org.status === 'active'
              ? 'The workspace is active. Its Organization Admin invitations are under People; each person becomes an admin by accepting with Google.'
              : 'The draft workspace is created. Next: invite its Organization Admin. Nothing has been sent yet.'}
          </Banner>
        ) : null}
        {suspended ? <Banner tone="warning">Suspended {formatDate(org.suspendedAt)}. Members see a neutral notice, and their records are kept.</Banner> : null}
        {data.reloadError ? <ReloadFailed error={data.reloadError} onRetry={data.reload} /> : null}
        <ActionFeedback error={act.error} success={message} />
      </div>

      <Tabs
        label="Organization"
        value={view}
        onChange={(id) => {
          setSent((before) => linksToCopy(before))
          setMessage(null)
          go(id as View)
        }}
        items={[
          {
            id: 'overview',
            label: 'Overview',
            content: (
              <div className={styles.view}>
                {org.status === 'draft' ? <SetUp invited={waiting > 0 || admins.length > 0} accepted={admins.length > 0} busy={act.busy} onInvite={() => invite()} onActivate={() => void setStatus('active')} /> : null}
                {row ? (
                  <Figures
                    label="People and courses"
                    items={[
                      { label: 'Organization Admins', value: row.activeOrgAdmins ?? 0, note: pending(row.pendingOrgAdminInvites) },
                      { label: 'Instructors', value: row.activeInstructors ?? 0, note: pending(row.pendingInstructorInvites) },
                      { label: 'Learners', value: row.activeLearners ?? 0, note: pending(row.pendingLearnerInvites) },
                      { label: 'Published courses', value: row.coursesPublished, note: `${row.coursesDraft} draft · ${row.coursesArchived} archived` },
                    ]}
                  />
                ) : null}
                <p className={styles.quiet}>Members, courses and results belong to the organization. AQS sees counts here, not names.</p>
              </div>
            ),
          },
          {
            id: 'people',
            label: 'People',
            count: waiting > 0 ? waiting : undefined,
            countLabel: waiting === 1 ? 'invitation waiting' : 'invitations waiting',
            content: (
              <AdminsView
                admins={admins}
                invitations={invitations}
                proposed={origin && origin.proposedAdminEmails.length > 0 ? { emails: origin.proposedAdminEmails, reference: origin.reference } : null}
                canInvite={!suspended}
                onInvite={invite}
                sent={sent}
                onSent={setSent}
                onChanged={data.reload}
              />
            ),
          },
          {
            id: 'domains',
            label: 'Email domains',
            count: domains.state === 'ready' && domains.data.length > 0 ? domains.data.length : undefined,
            content: <EmailDomains orgId={org.id} list={domains} view="platform" />,
          },
          {
            id: 'details',
            label: 'Details',
            content: (
              <DetailsView
                org={org}
                profile={profile}
                onSaved={() => {
                  data.reload()
                  // An admin who also belongs to this organization sees its name in their own menus.
                  me.reload()
                }}
              />
            ),
          },
        ]}
      />
    </>
  )
}

function statusChange(org: PlatformOrg, next: 'active' | 'suspended') {
  if (next === 'suspended') {
    return {
      title: `Suspend ${org.name}?`,
      happens: 'Its members lose access to its courses straight away and see a neutral notice instead.',
      kept: 'Their records, courses and roles are kept.',
      canUndo: true,
      undo: 'You can reactivate it from this page; members then regain access.',
      confirmLabel: 'Suspend organization',
    }
  }
  if (org.status === 'draft') {
    return {
      title: `Activate ${org.name}?`,
      happens: 'Its Organization Admins and the people they invite can use the workspace, and learners can join its courses.',
      kept: 'Everything set up while it was a draft is kept.',
      canUndo: true,
      undo: 'You can suspend it later from this page.',
      confirmLabel: 'Activate organization',
      tone: 'default' as const,
    }
  }
  return {
    title: `Reactivate ${org.name}?`,
    happens: 'Its members regain access to its courses straight away, with the roles they had.',
    kept: 'Their records were kept while it was suspended.',
    canUndo: true,
    undo: 'You can suspend it again from this page.',
    confirmLabel: 'Reactivate organization',
    tone: 'default' as const,
  }
}

/** A draft organization: the three things that open it, with the one to do now. */
function SetUp({ invited, accepted, busy, onInvite, onActivate }: { invited: boolean; accepted: boolean; busy: boolean; onInvite: () => void; onActivate: () => void }) {
  const steps = [
    { title: 'Invite an Organization Admin', text: 'They get an email with a link that works for seven days.', done: invited },
    { title: 'They accept with Google', text: invited ? 'Waiting for them. You can send the invitation again under People.' : 'Activation needs at least one admin who accepted.', done: accepted },
    { title: 'Activate the organization', text: 'Its members can then use the workspace.', done: false },
  ]
  const now = steps.findIndex((s) => !s.done)
  return (
    <section className={styles.panel} aria-labelledby="set-up-heading">
      <h2 id="set-up-heading" className={styles.heading}>
        Open this organization
      </h2>
      <ol className={styles.steps}>
        {steps.map((step, index) => (
          <li key={step.title} className={styles.step} data-state={step.done ? 'done' : index === now ? 'now' : 'later'}>
            <div>
              <h3 className={styles.stepTitle}>
                {step.title} <Badge tone={step.done ? 'success' : index === now ? 'info' : 'neutral'}>{step.done ? 'Done' : index === now ? 'Now' : 'Later'}</Badge>
              </h3>
              <p className={styles.quiet}>{step.text}</p>
            </div>
            {index === 0 && now === 0 ? (
              <Button size="sm" variant="secondary" onClick={onInvite}>
                Invite an admin
              </Button>
            ) : null}
            {index === 2 ? (
              <Button size="sm" variant={accepted ? 'primary' : 'secondary'} needsConnection loading={busy} disabled={!accepted} onClick={onActivate}>
                Activate organization
              </Button>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  )
}

/** "1 invitation pending", "3 invitations pending". */
const pending = (count: number | null | undefined) => `${countOf(count ?? 0, 'invitation')} pending`
