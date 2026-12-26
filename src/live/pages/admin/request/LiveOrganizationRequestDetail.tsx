import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { PageHeader } from '../../../../components/layout/PageHeader'
import { PageTrail } from '../../../../components/layout/PageTrail'
import { Badge, Banner, Button } from '../../../../components/ui'
import { formatFileSize, learnerRangeLabel, organizationTypeLabel } from '../../../../lib/workspace-request'
import { NotFound } from '../../../../pages/NotFound'
import { LiveShell } from '../../../components/LiveShell'
import { Fact, Facts, ReviewCard, ReviewLayout } from '../../../components/Review/Review'
import { ActionFeedback, ErrorBanner, LoadingBlock, ReloadFailed } from '../../../components/States'
import { UnsavedChanges } from '../../../components/UnsavedChanges'
import { requestActions, requestDetail, requestDocuments, requestDocumentUrl, requestHistory, type RequestDocument, type RequestHistoryEntry } from '../../../data/onboarding'
import { formatDate } from '../../../learner-model'
import { platformShell } from '../../../navigation'
import { useAction, useResource } from '../../../useResource'
import { REQUEST_STATUS } from '../request-status'
import { Decision } from './Decision'
import styles from './Request.module.css'

/*
 * One workspace request at /admin/requests/:requestId (WP3, task 3-4; Platform Admins). Redesign, 26 December 2026
 * (Figma page 12, K8): what the applicant sent on the left; beside it one decision at a time, instead of three open
 * forms under each other.
 *
 * A person decides every request (research and design report, C4), and no single signal is proof: the comparison of
 * website and email domain is a prompt. Approval ACTIVATES the workspace in one transaction and invites the named
 * administrators, who gain the role only by accepting with Google (0025, C2, D33). Domains are never switched on by
 * approval. Documents open through 15-minute links, and every opening is recorded.
 */
function hostOf(value: string | null): string | null {
  if (!value) return null
  try {
    return new URL(value).hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    return null
  }
}

function domainSignal(website: string | null, email: string): { tone: 'success' | 'warning' | 'neutral'; text: string } {
  const host = hostOf(website)
  if (!host) return { tone: 'neutral', text: 'No website was given. Check the organization another way.' }
  const domain = email.split('@')[1]?.toLowerCase() ?? ''
  return domain === host || domain.endsWith(`.${host}`) || host.endsWith(`.${domain}`)
    ? { tone: 'success', text: 'The work email and the website share a domain. This is a sign, not proof.' }
    : { tone: 'warning', text: 'The work email is not on the website’s domain. Check that this person belongs to the organization.' }
}

export default function LiveOrganizationRequestDetail() {
  return (
    <LiveShell shell={platformShell()}>
      <UnsavedChanges>
        <RequestPage />
      </UnsavedChanges>
    </LiveShell>
  )
}

function RequestPage() {
  const { requestId = '' } = useParams()
  const navigate = useNavigate()
  const data = useResource(async () => {
    const detail = await requestDetail(requestId)
    if (!detail) return null
    const [history, documents] = await Promise.all([requestHistory(requestId), requestDocuments(requestId)])
    return { ...detail, history, documents }
  }, requestId, { keepOnReloadError: true })
  const [message, setMessage] = useState<string | null>(null)
  const act = useAction(async (work: () => Promise<unknown>, done: string | null) => {
    setMessage(null)
    await work()
    if (done === null) return
    setMessage(done)
    data.reload()
  })

  if (data.state === 'loading') return <LoadingBlock shape="detail" label="Loading request" rows={4} />
  if (data.state === 'error') return <ErrorBanner error={data.error} onRetry={data.reload} />
  if (!data.data) return <NotFound />
  const r = data.data
  const status = REQUEST_STATUS[r.status]
  const signal = domainSignal(r.website, r.contactEmail)

  return (
    <>
      <PageTrail trail={[{ label: 'Workspace requests', to: '/admin/requests' }, { label: r.organizationName }]} />
      <PageHeader
        title={
          <span className={styles.titleRow}>
            {r.organizationName} <Badge tone={status.tone}>{status.label}</Badge>
          </span>
        }
        description={`${r.reference} · sent ${formatDate(r.submittedAt)}${r.status === 'in_review' && r.reviewStartedBy ? ` · in review by ${r.reviewStartedBy} since ${formatDate(r.reviewStartedAt)}` : ''}`}
      />
      <div className={styles.messages}>
        {data.reloadError ? <ReloadFailed error={data.reloadError} onRetry={data.reload} /> : null}
      </div>
      <ReviewLayout
        panel={
          <Decision
            key={r.status}
            request={r}
            busy={act.busy}
            feedback={<ActionFeedback error={act.error} success={message} />}
            onStart={() =>
              void act.run(
                () => requestActions.startReview(r.id),
                r.status === 'new' ? 'Review started. You can now approve or decline the request.' : 'Review resumed. You can now approve or decline the request.',
              )
            }
            onApprove={(name, slug, note) =>
              act.run(async () => {
                const orgId = await requestActions.approve(r.id, name, slug, note)
                navigate(`/admin/organizations/${orgId}`, { state: { created: name, activated: true } })
              }, null)
            }
            onAsk={(question) => act.run(() => requestActions.requestMoreInformation(r.id, question), 'Your question was saved and emailed to the applicant. The request now waits for their reply.')}
            onDecline={(note, reason) => act.run(() => requestActions.decline(r.id, note, reason), 'The request was declined. The applicant is emailed the reason you gave them; your internal note is not included.')}
          />
        }
      >
        <ReviewCard title="Organization">
          <Facts>
            <Fact label="Type">{organizationTypeLabel(r.organizationType)}</Fact>
            <Fact label="Country">{r.country}</Fact>
            {r.address ? <Fact label="Address">{r.address}</Fact> : null}
            <Fact label="Website">{hostOf(r.website) && /^https?:/i.test(r.website ?? '') ? <a href={r.website ?? ''} target="_blank" rel="noopener noreferrer nofollow">{r.website}</a> : (r.website ?? 'Not given')}</Fact>
            {r.organizationDescription ? <Fact label="About">{r.organizationDescription}</Fact> : null}
          </Facts>
        </ReviewCard>

        <ReviewCard title="Contact">
          <Facts>
            <Fact label="Name and role">
              {r.contactName}, {r.contactRole}
            </Fact>
            <Fact label="Work email">{r.contactEmail}</Fact>
            <Fact label="Phone">{r.contactPhone ?? 'Not given'}</Fact>
            {r.representativeName ? <Fact label="Representative">{[r.representativeName, r.representativeTitle].filter(Boolean).join(', ')}</Fact> : null}
            {r.termsAcceptedAt ? (
              <Fact label="Terms">
                Accepted {formatDate(r.termsAcceptedAt)} ({r.termsVersion})
              </Fact>
            ) : null}
          </Facts>
          {r.termsAcceptedAt ? null : (
            <Banner tone="warning" live={false}>
              Sent with the earlier form, which did not ask for a description, address, authorized representative or acceptance of the Terms of Use. Confirm these with the applicant before approving.
            </Banner>
          )}
          <p className={styles.signal} data-tone={signal.tone} data-testid="domain-signal">
            {signal.text}
          </p>
        </ReviewCard>

        <ReviewCard title="Training">
          <Facts>
            <Fact label="Learners">{learnerRangeLabel(r.learnerRange)}</Fact>
            <Fact label="Topics">{r.trainingNeeds ?? 'Not given'}</Fact>
            <Fact label="Administrators">
              {r.proposedAdmins.length ? r.proposedAdmins.map((a) => (a.name ? `${a.name} (${a.email})` : a.email)).join('\n') : `None named. Approving invites the primary contact (${r.contactEmail}).`}
            </Fact>
            <Fact label="Joining by email">{r.wantsDomainAdmission ? `Asked for ${r.emailDomain}. Approving switches nothing on.` : 'Not asked for'}</Fact>
          </Facts>
        </ReviewCard>

        <Documents documents={r.documents} />
        <History history={r.history} />
      </ReviewLayout>
    </>
  )
}

function Documents({ documents }: { documents: RequestDocument[] }) {
  const [problem, setProblem] = useState<string | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const open = useAction(async (id: string) => {
    setProblem(null)
    const { url } = await requestDocumentUrl(id)
    // With 'noopener' the browser always answers null, so a tab that did open looked blocked. The link back is cut here instead.
    const opened = window.open(url, '_blank')
    if (opened) opened.opener = null
    else setProblem('Your browser blocked the new tab. Allow pop-ups for this site and try again.')
  })
  return (
    <ReviewCard title="Documents" note={documents.length === 0 ? 'The applicant attached none.' : 'Each opens through a link that works for 15 minutes. Every opening is recorded.'}>
      <ActionFeedback error={open.error} />
      {problem ? <Banner tone="warning">{problem}</Banner> : null}
      {documents.length > 0 ? (
        <ul className={styles.rows}>
          {documents.map((d) => (
            <li key={d.id}>
              <span>
                {d.fileName} <span className={styles.quiet}>{formatFileSize(d.sizeBytes)}</span>
              </span>
              {d.uploaded ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={open.busy}
                  loading={open.busy && opening === d.id}
                  onClick={() => {
                    setOpening(d.id)
                    void open.run(d.id)
                  }}
                >
                  View<span className="visually-hidden"> {d.fileName}</span>
                </Button>
              ) : (
                <Badge tone="neutral">Not received</Badge>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </ReviewCard>
  )
}

const HISTORY_EVENT: Record<RequestHistoryEntry['event'], string> = {
  submitted: 'Submitted',
  review_started: 'Review started',
  more_info_requested: 'More information requested',
  review_resumed: 'Review resumed',
  declined: 'Declined',
  approved: 'Approved and workspace activated',
}

function History({ history }: { history: RequestHistoryEntry[] }) {
  return (
    <ReviewCard title="History" note={history.length === 0 ? 'Status changes appear here.' : 'Oldest first. Seen only by AQS.'}>
      {history.length > 0 ? (
        <ol className={styles.history}>
          {history.map((h, index) => (
            <li key={`${h.occurredAt}-${index}`}>
              <span className={styles.event}>{HISTORY_EVENT[h.event] ?? h.event}</span>
              <span className={styles.quiet}>
                {formatDate(h.occurredAt)} · {h.actorName ?? (h.event === 'submitted' ? 'the applicant' : 'a Platform Admin')}
              </span>
              {h.note ? <span className={styles.historyNote}>{h.note}</span> : null}
            </li>
          ))}
        </ol>
      ) : null}
    </ReviewCard>
  )
}

