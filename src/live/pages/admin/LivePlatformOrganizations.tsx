import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Banner, Button, ButtonLink, Card, EmptyState, Table, TextField, type TableColumn } from '../../../components/ui'
import styles from './Organizations.module.css'
import createStyles from './OrganizationCreate.module.css'
import sectionStyles from './Sections.module.css'
import { ActionFeedback, Loaded } from '../../components/States'
import { LiveShell } from '../../components/LiveShell'
import { UnsavedChanges } from '../../components/UnsavedChanges'
import { courseTasks, type CourseTask } from '../../data/authoring'
import { platformActions, platformReport, type ReportRow } from '../../data/platform'
import { platformShell } from '../../navigation'
import type { OrgStatus } from '../../session-context'
import { suggestSlug } from '../../slug'
import { useUnsavedChanges } from '../../unsaved-context'
import { useAction, useResource } from '../../useResource'
import { ORG_STATUS } from './org-status'
import { formatDate } from '../../../lib/format-date'
import { countOf } from '../../../lib/plural'
import homeTable from '../../components/Dashboard/HomeTable.module.css'
import { Attention, DashboardSection, Figures, OrgName, type AttentionItem } from '../../components/Dashboard/Dashboard'
import { requestQueue, type RequestRow } from '../../data/onboarding'
import { reviewQueue, type QueueRow } from '../../data/video'

/*
 * Platform console: overview (/admin), organizations (/admin/organizations), new organization
 * (/admin/organizations/new) and reports (/admin/reports). Every figure comes from
 * platform_report (P19): current counts of organizations, memberships, invitations and
 * courses; never learner identities, activity or results, and nothing about public learners.
 */


function orgColumns(): Array<TableColumn<ReportRow>> {
  return [
    {
      key: 'name',
      header: 'Organization',
      render: (r) => (
        <OrgName name={r.orgName ?? ''}>
          <Link to={`/admin/organizations/${r.orgId}`} className={homeTable.title}>
            {r.orgName}
          </Link>
        </OrgName>
      ),
    },
    { key: 'status', header: 'Status', render: (r) => (r.orgStatus ? <Badge tone={ORG_STATUS[r.orgStatus].tone}>{ORG_STATUS[r.orgStatus].label}</Badge> : null) },
    { key: 'admins', header: 'Admins', align: 'right', render: (r) => r.activeOrgAdmins },
    { key: 'instructors', header: 'Instructors', align: 'right', render: (r) => r.activeInstructors },
    { key: 'learners', header: 'Learners', align: 'right', render: (r) => r.activeLearners },
    { key: 'courses', header: 'Published', align: 'right', render: (r) => r.coursesPublished },
    { key: 'pending', header: 'Open invitations', align: 'right', render: openInvites },
  ]
}

const sumOf = (rows: ReportRow[], pick: (r: ReportRow) => number | null) => rows.reduce((n, r) => n + (pick(r) ?? 0), 0)
const countIf = (n: number | null, noun: string) => (n ? countOf(n, noun) : '')
const openInvites = (r: ReportRow) => (r.pendingOrgAdminInvites ?? 0) + (r.pendingInstructorInvites ?? 0) + (r.pendingLearnerInvites ?? 0)

/** What a Platform Admin has to decide. The queues and the courses may be refused or late; the overview still works. */
function platformAttention(orgs: ReportRow[], requests: RequestRow[], videos: QueueRow[], courses: CourseTask[]): AttentionItem[] {
  const items: AttentionItem[] = []
  const oldest = requests.map((r) => r.submittedAt).sort()[0]
  if (requests.length > 0) {
    items.push({
      key: 'requests',
      icon: 'fileText',
      tone: 'notice',
      title: `${countOf(requests.length, 'workspace request')} to review`,
      detail: requests.length === 1 ? `${requests[0].organizationName} · arrived ${formatDate(oldest)}` : `The oldest arrived ${formatDate(oldest)}`,
      action: requests.length === 1 ? { label: 'Review request', to: `/admin/requests/${requests[0].id}` } : { label: 'Review requests', to: '/admin/requests' },
    })
  }
  if (videos.length > 0) {
    items.push({
      key: 'videos',
      icon: 'video',
      tone: 'notice',
      title: `${countOf(videos.length, 'video')} waiting for review`,
      detail: videos.length === 1 ? `${videos[0].lessonTitle} · ${videos[0].courseTitle}` : undefined,
      action: { label: videos.length === 1 ? 'Review video' : 'Review videos', to: '/admin/video-reviews' },
    })
  }
  if (courses.length > 0) {
    const one = courses.length === 1
    items.push({
      key: 'courses',
      icon: 'bookOpen',
      tone: 'notice',
      title: `${countOf(courses.length, 'AQS course')} waiting for approval`,
      detail: one ? `${courses[0].title} · decided by a Platform Admin who didn't propose it` : "Decided by a Platform Admin who didn't propose them",
      action: one ? { label: 'Review course', to: `/admin/courses/${courses[0].courseId}?tab=review` } : { label: 'Review courses', to: '/admin/courses' },
    })
  }
  for (const org of orgs.filter((r) => r.orgStatus !== 'suspended' && r.activeOrgAdmins === 0)) {
    const invited = (org.pendingOrgAdminInvites ?? 0) > 0
    items.push({
      key: `no-admin-${org.orgId}`,
      icon: 'alert',
      tone: invited ? 'notice' : 'danger',
      title: `${org.orgName} has no admin`,
      detail: invited ? 'An invitation is waiting to be accepted' : 'Nobody can manage it yet',
      action: { label: 'Open', to: `/admin/organizations/${org.orgId}?tab=people`, about: org.orgName ?? undefined },
    })
  }
  return items
}

/** Home of the Control Center (redesign, 25 December 2026; Figma page 12, screen A). */
export function LivePlatformOverview() {
  const report = useResource(() => platformReport(), 'report', { keepAs: 'platform-report' })
  const queues = useResource(
    async () => {
      const [fresh, inReview, videos, { tasks, failed }] = await Promise.all([
        requestQueue('new').catch(() => null),
        requestQueue('in_review').catch(() => null),
        reviewQueue('submitted').catch(() => null),
        courseTasks(null),
      ])
      return { requests: [...(fresh ?? []), ...(inReview ?? [])], videos: videos ?? [], courses: tasks.filter((t) => t.toApprove), incomplete: !fresh || !inReview || !videos, coursesFailed: failed }
    },
    'overview-queues',
    { keepAs: 'platform-queues' },
  )
  return (
    <LiveShell shell={platformShell()}>
      <PageHeader
        title="Platform overview"
        description="What needs a decision across AQS, and how the platform is doing."
        actions={
          <ButtonLink to="/admin/organizations/new" iconStart="plus">
            New organization
          </ButtonLink>
        }
      />
      <Loaded resource={report} label="Loading the platform report" loading="dashboard">
        {(rows) => {
          const orgs = rows.filter((r) => r.orgId)
          const by = (s: OrgStatus) => orgs.filter((r) => r.orgStatus === s).length
          const states = [`${by('active')} active`, by('draft') ? `${by('draft')} draft` : '', by('suspended') ? `${by('suspended')} suspended` : '']
          const ready = queues.state === 'ready' ? queues.data : { requests: [], videos: [], courses: [], incomplete: queues.state === 'error', coursesFailed: false }
          const invites = sumOf(orgs, openInvites)
          return (
            <>
              {ready.incomplete || ready.coursesFailed ? (
                <div className={sectionStyles.notice}>
                  <Banner tone="warning">
                    {ready.incomplete
                      ? "We couldn't check every waiting request and video just now. Open Workspace requests and Video reviews to see them."
                      : "We couldn't check everything that is waiting just now. Open Workspace requests, Video reviews and Courses to see it."}
                  </Banner>
                </div>
              ) : null}
              <Attention items={platformAttention(orgs, ready.requests, ready.videos, ready.courses)} />
              <Figures
                label="Platform figures"
                items={[
                  { label: 'Organizations', value: orgs.length, note: states.filter(Boolean).join(', ') },
                  { label: 'Learners', value: sumOf(orgs, (r) => r.activeLearners), note: 'Counted once in each organization' },
                  { label: 'Published courses', value: sumOf(rows, (r) => r.coursesPublished), note: `${countOf(sumOf(rows, (r) => r.coursesDraft), 'draft')} in progress` },
                  { label: 'Open invitations', value: invites, note: invites === 0 ? 'None waiting' : 'Not accepted yet' },
                ]}
              />
              <DashboardSection
                id="organizations-heading"
                title="Organizations"
                action={
                  <ButtonLink to="/admin/organizations" variant="text" size="sm">
                    All organizations
                  </ButtonLink>
                }
              >
                <Table density="compact" caption="Organizations" columns={orgColumns()} rows={orgs.slice(0, 8)} getRowKey={(r) => r.orgId ?? 'platform'} emptyMessage={<EmptyState title="No organizations yet" description="Create the first organization for a client." />} />
              </DashboardSection>
            </>
          )
        }}
      </Loaded>
    </LiveShell>
  )
}

export default function LivePlatformOrganizations() {
  const [status, setStatus] = useState<OrgStatus | 'all'>('all')
  const report = useResource(() => platformReport(undefined, status === 'all' ? undefined : status), `orgs:${status}`, { keepAs: 'platform-report' })
  // Phase 3 (W51, audit E18): each filter shows how many organizations it holds, as in Figma.
  const everything = useResource(() => platformReport(), 'orgs:counts', { keepAs: 'platform-report' })
  const countFor = (s: OrgStatus | 'all') =>
    everything.state === 'ready' ? everything.data.filter((r) => r.orgId && (s === 'all' || r.orgStatus === s)).length : null
  return (
    <LiveShell shell={platformShell()}>
      <PageHeader
        title="Organizations"
        description="Client organizations, their setup and status."
        actions={
          <ButtonLink to="/admin/organizations/new" iconStart="plus">
            New organization
          </ButtonLink>
        }
      />
      <section className={styles.panel} aria-label="Organization list">
        <div className={styles.filters} role="group" aria-label="Filter by status">
          {(['all', 'draft', 'active', 'suspended'] as const).map((s) => (
            <Button key={s} size="sm" variant={status === s ? 'secondary' : 'neutral'} aria-pressed={status === s} onClick={() => setStatus(s)}>
              {s === 'all' ? 'All' : ORG_STATUS[s].label}
              {countFor(s) !== null ? <span className={styles.filterCount}> {countFor(s)}</span> : null}
            </Button>
          ))}
        </div>
        <Loaded resource={report} label="Loading organizations" loading="table">
          {(rows) => (
            <div className={styles.tableWrap}>
              <Table density="compact"
                caption="Organizations"
                columns={orgColumns()}
                rows={rows.filter((r) => r.orgId)}
                getRowKey={(r) => r.orgId ?? 'platform'}
                emptyMessage={
                  status === 'all' ? (
                    <EmptyState title="No organizations" description="Create the first organization for a client." />
                  ) : (
                    <EmptyState title="Nothing here" description="No organization has this status." />
                  )
                }
              />
            </div>
          )}
        </Loaded>
      </section>
    </LiveShell>
  )
}

export function LiveOrganizationCreate() {
  return (
    <LiveShell shell={platformShell()}>
      <UnsavedChanges>
        <CreateOrganization />
      </UnsavedChanges>
    </LiveShell>
  )
}

function CreateOrganization() {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [nameless, setNameless] = useState(false)
  const release = useUnsavedChanges(name.trim() !== '' || slug !== '')
  const address = slug || (name.trim() ? suggestSlug(name) : '')
  const create = useAction(() => platformActions.createOrganization(name.trim(), address))
  return (
    <>
      <PageHeader title="New organization" description="Create the organization in draft. Invite its Organization Admin next." />
      <div className={createStyles.layout}>
        <Card padding="lg" className={createStyles.card}>
          <form
            className={createStyles.form}
            onSubmit={async (event) => {
              event.preventDefault()
              if (name.trim().length < 2) {
                setNameless(true)
                document.getElementById('org-name')?.focus()
                return
              }
              const result = await create.run()
              if (!result.ok) return
              release()
              navigate(`/admin/organizations/${result.value}`)
            }}
          >
            <TextField
              id="org-name"
              label="Organization name"
              required
              minLength={2}
              maxLength={200}
              value={name}
              error={nameless ? "Enter the organization's name." : undefined}
              onChange={(e) => {
                setName(e.target.value)
                setNameless(false)
              }}
            />
            <TextField
              id="org-slug"
              label="Web address"
              hint="Used in links such as /o/your-name. 3 to 63 lowercase letters, numbers and hyphens."
              value={address}
              minLength={3}
              maxLength={63}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              title="Start and end with a letter or number, and don't put two hyphens together."
              onChange={(e) => setSlug(e.target.value)}
            />
            <ActionFeedback error={create.error} />
            <div className={createStyles.actions}>
              <Button type="submit" loading={create.busy}>
                Create organization
              </Button>
              <ButtonLink variant="neutral" to="/admin/organizations">
                Cancel
              </ButtonLink>
            </div>
          </form>
        </Card>
        <aside className={createStyles.aside}>
          <p>It starts as a draft. Activate it after its Organization Admin accepts the invitation.</p>
        </aside>
      </div>
    </>
  )
}

export function LivePlatformReports() {
  const report = useResource(() => platformReport(), 'report-full', { keepAs: 'platform-report' })
  // Redesign (25 December 2026): one figure per column. "0 / 2 / 4" under a three-part heading had to be decoded.
  const orgOnly = (r: ReportRow, value: number | null) => (r.orgId ? (value ?? 0) : '—')
  const columns: Array<TableColumn<ReportRow>> = [
    {
      key: 'name',
      header: 'Organization',
      render: (r) =>
        r.orgId ? (
          <OrgName name={r.orgName ?? ''}>
            <Link to={`/admin/organizations/${r.orgId}`} className={homeTable.title}>
              {r.orgName}
            </Link>
            <span className={sectionStyles.reportDates}>{`Created ${formatDate(r.createdAt)}`}{r.activatedAt ? ` · active since ${formatDate(r.activatedAt)}` : ''}</span>
          </OrgName>
        ) : (
          <span className={sectionStyles.reportName}>AQS platform courses</span>
        ),
    },
    { key: 'status', header: 'Status', render: (r) => (r.orgStatus ? <Badge tone={ORG_STATUS[r.orgStatus].tone}>{ORG_STATUS[r.orgStatus].label}</Badge> : '—') },
    { key: 'admins', header: 'Admins', align: 'right', render: (r) => orgOnly(r, r.activeOrgAdmins) },
    { key: 'instructors', header: 'Instructors', align: 'right', render: (r) => orgOnly(r, r.activeInstructors) },
    { key: 'learners', header: 'Learners', align: 'right', render: (r) => orgOnly(r, r.activeLearners) },
    {
      key: 'invites',
      header: 'Open invitations',
      align: 'right',
      render: (r) => {
        if (!r.orgId) return '—'
        const parts = [countIf(r.pendingOrgAdminInvites, 'admin'), countIf(r.pendingInstructorInvites, 'instructor'), countIf(r.pendingLearnerInvites, 'learner')].filter(Boolean)
        return (
          <span>
            {openInvites(r)}
            {parts.length > 0 ? <span className={sectionStyles.reportDates}>{parts.join(', ')}</span> : null}
          </span>
        )
      },
    },
    { key: 'published', header: 'Published', align: 'right', render: (r) => r.coursesPublished },
    { key: 'draft', header: 'Drafts', align: 'right', render: (r) => r.coursesDraft },
    { key: 'archived', header: 'Archived', align: 'right', render: (r) => r.coursesArchived },
  ]
  return (
    <LiveShell shell={platformShell()}>
      <PageHeader title="Reports" description="People, invitations and courses in each organization, as of now." />
      <Loaded resource={report} label="Loading the report" loading="table">
        {(rows) => (
          <Card padding="none" as="section" aria-label="Platform report">
            <div className={sectionStyles.tableWrap}>
              <Table density="compact" caption="Platform report" columns={columns} rows={rows} getRowKey={(r) => r.orgId ?? 'platform'} footer={`Platform Admins: ${rows.find((r) => !r.orgId)?.platformAdmins ?? 0}`} />
            </div>
          </Card>
        )}
      </Loaded>
    </LiveShell>
  )
}
