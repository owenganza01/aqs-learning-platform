import { useEffect, useRef, useState } from 'react'
import { Banner, ChoiceCards, FormDialog, TextArea, useConfirm } from '../../../../components/ui'
import { countOf } from '../../../../lib/plural'
import { toAppError } from '../../../api'
import { invitationActions, type InvitationSent } from '../../../data/orgAdmin'
import { MOST_ADDRESSES, readAddresses } from '../../../invite-addresses'
import { useUnsavedChanges } from '../../../unsaved-context'
import styles from './People.module.css'

export type SentInvitation = { email: string; result: InvitationSent }
export type InvitedRole = 'learner' | 'instructor'

const ROLES = [
  { value: 'learner' as const, label: 'Learner', text: 'Takes courses and earns certificates. Signs in with Google, or an email and password.' },
  { value: 'instructor' as const, label: 'Instructor', text: 'Writes courses and follows learners’ progress. Signs in with Google.' },
]

/**
 * Invite one person or many with the same role (D6, D18). Each address is sent on its own, because the database
 * checks each one: those it refuses stay in the box with the reason, ready to correct, and the others are sent.
 */
export function InviteDialog({ orgId, admins = false, startWith = '', startRole = 'learner', onSent, onClose }: { orgId: string; /** AQS invites Organization Admins, and nobody else (P15). */ admins?: boolean; startWith?: string; startRole?: InvitedRole; onSent: (sent: SentInvitation[]) => void; onClose: () => void }) {
  const [text, setText] = useState(startWith)
  const [role, setRole] = useState<InvitedRole>(startRole)
  const [error, setError] = useState<string | undefined>()
  const [sending, setSending] = useState<{ now: number; total: number } | null>(null)
  const [outcome, setOutcome] = useState<{ sent: number; refused: Array<{ email: string; reason: string }> } | null>(null)
  const stopped = useRef(false)
  const field = useRef<HTMLDivElement>(null)
  const { valid } = readAddresses(text)
  const typed = sending === null && text.trim() !== startWith.trim()
  useUnsavedChanges(typed, '*')
  const { confirm, dialog } = useConfirm()

  // Escape and Cancel lose the same text as Back, so they ask the same question.
  const close = async () => {
    const leave =
      !typed ||
      (await confirm({
        title: 'Leave without sending?',
        message: "The addresses you typed aren't sent yet. If you leave now, they're lost.",
        confirmLabel: 'Leave without sending',
        cancelLabel: 'Keep editing',
      }))
    if (leave) onClose()
  }

  // Closing the dialog ends the sending after the invitation that is already on its way to the server.
  useEffect(() => {
    stopped.current = false
    return () => {
      stopped.current = true
    }
  }, [])

  const askAgain = (message: string) => {
    setError(message)
    field.current?.querySelector('textarea')?.focus()
  }

  const submit = async () => {
    const { valid: addresses, invalid } = readAddresses(text)
    setOutcome(null)
    if (invalid.length > 0) return askAgain(`Check ${invalid.length === 1 ? 'this address' : 'these addresses'}: ${invalid.slice(0, 5).join(', ')}${invalid.length > 5 ? '…' : ''}`)
    if (addresses.length === 0) return askAgain('Enter at least one email address.')
    if (addresses.length > MOST_ADDRESSES) return askAgain(`Invite up to ${MOST_ADDRESSES} people at a time. You entered ${addresses.length}.`)
    setError(undefined)

    const sent: SentInvitation[] = []
    const refused: Array<{ email: string; reason: string }> = []
    let left: string[] = []
    for (const [index, email] of addresses.entries()) {
      if (stopped.current) break
      setSending({ now: index + 1, total: addresses.length })
      try {
        sent.push({ email, result: await invitationActions.create(orgId, email, admins ? 'org_admin' : role) })
      } catch (caught) {
        const problem = toAppError(caught)
        refused.push({ email, reason: problem.message })
        // Without a connection the rest would fail the same way: keep them for another try.
        if (problem.kind === 'network' || problem.kind === 'unavailable') {
          left = addresses.slice(index + 1)
          break
        }
      }
    }
    if (sent.length > 0) onSent(sent)
    if (stopped.current) return
    setSending(null)
    if (refused.length === 0) return onClose()
    setText([...refused.map((r) => r.email), ...left].join('\n'))
    setOutcome({ sent: sent.length, refused })
  }

  return (
    <>
      {/* After a few Escapes in a row Chrome closes a dialog by itself, without asking the page, and the text would be out of reach. */}
      <div
        style={{ display: 'contents' }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
          event.preventDefault()
          void close()
        }}
      >
        <FormDialog
          title={admins ? 'Invite Organization Admins' : 'Invite people'}
          description={`They get an email with a link that works for seven days.${admins ? ' They sign in with Google to accept, and can then run this organization.' : ''}`}
          submitLabel={valid.length > 1 ? `Send ${countOf(valid.length, 'invitation')}` : 'Send invitation'}
          busy={sending !== null}
          onSubmit={() => void submit()}
          onCancel={() => void close()}
        >
          {outcome ? (
            <Banner tone="danger">
              {outcome.sent > 0 ? `${countOf(outcome.sent, 'invitation')} sent. ` : ''}
              {outcome.refused.length === 1 ? 'This one was not sent:' : 'These were not sent:'}
              <ul className={styles.refused}>
                {outcome.refused.map((r) => (
                  <li key={r.email}>
                    <strong>{r.email}</strong>: {r.reason}
                  </li>
                ))}
              </ul>
            </Banner>
          ) : null}
          <div ref={field}>
            <TextArea
              id="invite-emails"
              label="Email addresses"
              hint="One on each line, or separated by commas."
              rows={3}
              autoFocus
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              readOnly={sending !== null}
              value={text}
              error={error}
              onChange={(e) => {
                setText(e.target.value)
                setError(undefined)
              }}
            />
          </div>
          {admins ? null : <ChoiceCards legend="Role" options={ROLES} value={role} onChange={setRole} disabled={sending !== null} />}
          <p role="status" className={styles.quiet}>
            {sending && sending.total > 1 ? `Sending ${sending.now} of ${sending.total}…` : ''}
          </p>
        </FormDialog>
      </div>
      {dialog}
    </>
  )
}
