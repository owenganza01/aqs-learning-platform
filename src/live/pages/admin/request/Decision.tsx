import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Banner, Button, ChoiceCards, TextArea, TextField, highImpact, useConfirm } from '../../../../components/ui'
import { countOf } from '../../../../lib/plural'
import { Fact, Facts, ReviewCard, ReviewSubmit } from '../../../components/Review/Review'
import type { RequestDetail } from '../../../data/onboarding'
import { formatDate } from '../../../learner-model'
import { suggestSlug } from '../../../slug'
import { useUnsavedChanges } from '../../../unsaved-context'
import styles from './Request.module.css'

type Choice = 'approve' | 'ask' | 'decline'
type Result = Promise<{ ok: boolean }>

type Props = {
  request: RequestDetail
  busy: boolean
  /** The result of the last action, beside the button that did it. */
  feedback: ReactNode
  onStart: () => void
  onApprove: (name: string, slug: string, note: string) => Result
  onAsk: (question: string) => Result
  onDecline: (note: string, applicantReason: string) => Result
}

const LABEL: Record<Choice, string> = { approve: 'Approve', ask: 'Ask for more information', decline: 'Decline' }

/** The panel beside a request: start, then one decision with only that decision's fields. What was typed stays when another is chosen. */
export function Decision(props: Props) {
  const { request: r, busy, feedback } = props
  if (r.status === 'approved' || r.status === 'declined') return <Decided request={r} feedback={feedback} />
  return (
    <ReviewCard title="Your decision">
      <p className={styles.quiet}>Before you decide, check that:</p>
      <ul className={styles.checks}>
        <li>the organization exists: its website, a public registry or a phone call</li>
        <li>the contact belongs to it: email domain, role, and a reply from that address</li>
        <li>the request makes sense: type, country and size match what you found</li>
      </ul>
      {feedback}
      {r.status === 'more_info_requested' ? <Banner tone="info" live={false}>Waiting for the applicant. They reply to AQS by email; when they do, resume the review.</Banner> : null}
      {r.status === 'in_review' ? null : (
        <Button loading={busy} onClick={props.onStart}>
          {r.status === 'new' ? 'Start review' : 'Resume review'}
        </Button>
      )}
      <Choices {...props} />
    </ReviewCard>
  )
}

function Choices({ request: r, busy, onApprove, onAsk, onDecline }: Props) {
  // A new request can be asked about before the review starts; only a request in review can be approved.
  const options: Choice[] = r.status === 'in_review' ? ['approve', 'ask', 'decline'] : r.status === 'new' ? ['ask'] : ['ask', 'decline']
  const [choice, setChoice] = useState<Choice | null>(null)
  const suggested = suggestSlug(r.organizationName)
  const [name, setName] = useState(r.organizationName)
  const [slug, setSlug] = useState(suggested)
  const [checked, setChecked] = useState('')
  const [question, setQuestion] = useState('')
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const { confirm, dialog } = useConfirm()
  const typed = [checked, question, reason, note].some((t) => t.trim() !== '') || name !== r.organizationName || slug !== suggested
  // WP-6: review notes are asked about before they are lost. While a decision is being sent, the page may move on.
  useUnsavedChanges(!busy && typed)

  const admins = r.proposedAdmins.length > 0 ? r.proposedAdmins : [{ name: r.contactName, email: r.contactEmail }]
  const invitees = admins.map((a) => a.email).join(', ')
  const missing = (value: string, message: string) => (tried && !value.trim() ? message : undefined)

  const approve = async () => {
    if (!name.trim() || !slug.trim() || !checked.trim()) return
    const ok = await confirm(
      highImpact({
        title: `Approve and activate ${name.trim()}?`,
        happens: `This creates the workspace ${name.trim()} as Active, with its profile filled from the request, and invites ${countOf(admins.length, 'person', 'people')} as Organization Admin: ${invitees}. Each becomes an Organization Admin only by accepting the invitation with a Google account for that address. The applicant is emailed that the workspace is active.`,
        kept: 'Nothing is half-done: if any step fails, nothing is created and the request stays in review. No email domain is switched on.',
        canUndo: false,
        undo: "This can't be undone here. You can suspend the workspace or revoke an invitation from the organization's page.",
        confirmLabel: 'Approve and activate',
        tone: 'default',
      }),
    )
    if (ok) await onApprove(name.trim(), slug.trim(), checked.trim())
  }

  const ask = async () => {
    if (!question.trim()) return
    if ((await onAsk(question.trim())).ok) {
      setQuestion('')
      setTried(false)
      setChoice(null)
    }
  }

  const decline = async () => {
    if (!reason.trim() || !note.trim()) return
    const ok = await confirm(
      highImpact({
        title: `Decline the request from ${r.organizationName}?`,
        happens: 'The request is closed and no workspace is created. The applicant is emailed that it was declined, with the reason you wrote for them. Your internal note is not included.',
        kept: 'The request, the reason sent and your internal note are kept, seen only by AQS.',
        canUndo: false,
        confirmLabel: 'Decline request',
      }),
    )
    if (ok) await onDecline(note.trim(), reason.trim())
  }

  const choose = (next: Choice) => {
    setChoice(next)
    setTried(false)
  }
  const askLabel = r.status === 'more_info_requested' ? 'Ask again' : LABEL.ask

  return (
    <>
      {dialog}
      {options.length === 1 ? (
        choice === null ? (
          <Button variant="secondary" onClick={() => choose('ask')}>
            {askLabel}
          </Button>
        ) : null
      ) : (
        <ChoiceCards
          legend={r.status === 'in_review' ? 'What do you decide?' : 'Or, without waiting'}
          options={options.map((value) => ({ value, label: value === 'ask' ? askLabel : LABEL[value] }))}
          value={choice}
          onChange={choose}
          disabled={busy}
        />
      )}
      {choice ? (
        <form
          className={styles.form}
          aria-label={choice === 'ask' ? askLabel : LABEL[choice]}
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            setTried(true)
            // The first field that is still empty, in the order they are shown.
            const empty = [...event.currentTarget.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].find((field) => !field.value.trim())
            if (empty) return empty.focus()
            void (choice === 'approve' ? approve() : choice === 'ask' ? ask() : decline())
          }}
        >
          {choice === 'approve' ? (
            <>
              <TextField id="approve-name" label="Workspace name" value={name} error={missing(name, 'Enter a name.')} onChange={(e) => setName(e.target.value)} />
              <TextField id="approve-slug" label="Web address" hint={`People will see /o/${slug || '…'}. Lower-case letters, numbers and hyphens.`} value={slug} error={missing(slug, 'Enter a web address.')} onChange={(e) => setSlug(e.target.value)} />
              <TextArea id="approve-note" label="What you checked" hint="Seen only by AQS." rows={3} maxLength={1000} value={checked} error={missing(checked, 'Record what you checked before approving.')} onChange={(e) => setChecked(e.target.value)} />
              <p className={styles.quiet}>Creates an active workspace and invites {invitees} as Organization Admin.</p>
            </>
          ) : null}
          {choice === 'ask' ? (
            <TextArea
              id="more-info-message"
              label="What you need from the applicant"
              hint="Emailed to the applicant with the request reference. They reply by email."
              rows={4}
              maxLength={2000}
              value={question}
              error={missing(question, 'Write what you need from the applicant.')}
              onChange={(e) => setQuestion(e.target.value)}
            />
          ) : null}
          {choice === 'decline' ? (
            <>
              <TextArea
                id="decline-applicant-reason"
                label="Reason sent to the applicant"
                hint="Emailed to the applicant exactly as written."
                rows={3}
                maxLength={1000}
                value={reason}
                error={missing(reason, 'Write the reason the applicant will receive.')}
                onChange={(e) => setReason(e.target.value)}
              />
              <TextArea id="decline-note" label="Internal note" hint="Seen only by AQS." rows={3} maxLength={1000} value={note} error={missing(note, 'Record why the request is declined, for AQS.')} onChange={(e) => setNote(e.target.value)} />
            </>
          ) : null}
          <ReviewSubmit>
            <Button type="submit" variant={choice === 'decline' ? 'danger' : r.status === 'in_review' ? 'primary' : 'secondary'} loading={busy}>
              {choice === 'approve' ? 'Approve and activate' : choice === 'ask' ? 'Send the question' : 'Decline request'}
            </Button>
          </ReviewSubmit>
        </form>
      ) : null}
    </>
  )
}

function Decided({ request: r, feedback }: { request: RequestDetail; feedback: ReactNode }) {
  const approved = r.status === 'approved'
  return (
    <ReviewCard title={approved ? 'Approved' : 'Declined'}>
      {feedback}
      <Facts>
        <Fact label={approved ? 'Approved by' : 'Declined by'}>
          {r.decidedBy ?? 'A Platform Admin'} · {formatDate(r.decidedAt)}
        </Fact>
        <Fact label="Review started by">
          {r.reviewStartedBy ?? 'A Platform Admin'} · {formatDate(r.reviewStartedAt)}
        </Fact>
        <Fact label={approved ? 'What was checked' : 'Internal note'}>{r.decisionNote || 'None'}</Fact>
        {approved ? null : <Fact label="Reason sent to the applicant">{r.applicantReason ?? 'None (declined before reasons were sent to applicants)'}</Fact>}
      </Facts>
      {r.orgId ? <Link to={`/admin/organizations/${r.orgId}`}>Open the organization</Link> : null}
    </ReviewCard>
  )
}
