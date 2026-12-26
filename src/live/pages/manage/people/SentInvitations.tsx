import { useEffect, useRef, useState } from 'react'
import { Banner, Button, TextField } from '../../../../components/ui'
import { formatDate } from '../../../learner-model'
import type { SentInvitation } from './InviteDialog'
import styles from './People.module.css'

const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000

/**
 * What happened to the invitations just created. Usually the emails are on their way. Where email isn't set up,
 * the link itself is the result (Assignment 2.6): it is shown once, so focus moves to the first Copy button.
 */
export function SentInvitations({ sent }: { sent: SentInvitation[] }) {
  const emailed = sent.filter((s) => s.result.emailSent)
  const links = sent.filter((s) => !s.result.emailSent)
  return (
    <>
      {emailed.length > 0 ? (
        <Banner tone="success">
          {emailed.length === 1
            ? `${emailed[0].email} is invited. The email is on its way (usually within a few minutes), and the list shows its progress.`
            : `${emailed.length} people are invited. Their emails are on the way (usually within a few minutes), and the list shows the progress.`}
        </Banner>
      ) : null}
      {links.length > 0 ? <InvitationLinks key={links.map((l) => l.result.invitationId).join()} links={links} /> : null}
    </>
  )
}

function InvitationLinks({ links }: { links: SentInvitation[] }) {
  const [copied, setCopied] = useState<{ email: string; ok: boolean } | null>(null)
  const [expires] = useState(() => formatDate(Date.now() + SEVEN_DAYS))
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => list.current?.querySelector('button')?.focus(), [])
  return (
    <section className={styles.links} aria-labelledby="invite-links-title" data-invitation-link>
      <h2 id="invite-links-title" className={styles.linksTitle}>
        {links.length === 1 ? `Copy the invitation link for ${links[0].email}` : `Copy the ${links.length} invitation links`}
      </h2>
      <p className={styles.quiet}>
        No email was sent, because email isn’t set up yet. Send each person their own link yourself. The links are shown only once and work until {expires}.
      </p>
      <ul ref={list} className={styles.linkList}>
        {links.map(({ email, result }) => (
          <li key={result.invitationId} className={styles.linkRow}>
            <TextField id={`invite-link-${result.invitationId}`} label={links.length === 1 ? 'Invitation link' : `Link for ${email}`} value={result.link} readOnly onFocus={(e) => e.currentTarget.select()} />
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(result.link)
                  setCopied({ email, ok: true })
                } catch {
                  setCopied({ email, ok: false })
                }
              }}
            >
              {copied?.email === email && copied.ok ? 'Copied' : 'Copy link'}
              {links.length > 1 ? <span className="visually-hidden"> for {email}</span> : null}
            </Button>
          </li>
        ))}
      </ul>
      <p role="status" className={styles.quiet}>
        {copied === null ? '' : copied.ok ? `The link for ${copied.email} is copied.` : 'The link couldn’t be copied. Select it and copy it yourself.'}
      </p>
    </section>
  )
}
