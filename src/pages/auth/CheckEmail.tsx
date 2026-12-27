import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Icon } from '../../components/ui'
import styles from './AuthOptions.module.css'

/** Supabase Auth sends one email a minute to an address, so asking sooner would only be refused. */
const WAIT_SECONDS = 60

/*
 * "Check your email" after signing up or asking for a password link (Figma page 12, N3): what was sent, and
 * what to do if nothing arrives. It never says whether the address has an account.
 */
export function CheckEmail({
  children,
  onResend,
  onChangeAddress,
}: {
  children: ReactNode
  /** Sends the email again; resolves to a message when it could not. */
  onResend: () => Promise<string | null>
  onChangeAddress: () => void
}) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [wait, setWait] = useState(WAIT_SECONDS)
  const [busy, setBusy] = useState(false)
  const [answer, setAnswer] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => headingRef.current?.focus(), [])
  useEffect(() => {
    if (wait === 0) return
    const timer = window.setTimeout(() => setWait((seconds) => seconds - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [wait])

  return (
    <>
      <span className={styles.mailMark} aria-hidden="true">
        <Icon name="mail" size={26} />
      </span>
      <h1 tabIndex={-1} ref={headingRef}>
        Check your email
      </h1>
      <p className={styles.checkLead}>{children}</p>
      <section className={styles.nothing} aria-labelledby="nothing-heading">
        <h2 id="nothing-heading">Nothing there?</h2>
        <p>It can take a few minutes. Look in your spam folder too.</p>
        <div className={styles.nothingActions}>
          <Button
            variant="secondary"
            size="sm"
            loading={busy}
            disabled={wait > 0}
            onClick={async () => {
              setBusy(true)
              setAnswer(null)
              const problem = await onResend()
              setBusy(false)
              setAnswer(problem ? { ok: false, text: problem } : { ok: true, text: 'We sent it again. Use the link in the newest email.' })
              if (!problem) setWait(WAIT_SECONDS)
            }}
          >
            Send it again{wait > 0 ? ` (${wait} s)` : ''}
          </Button>
          <Button variant="text" size="sm" onClick={onChangeAddress}>
            Use a different address
          </Button>
        </div>
        <p role="status" className={answer?.ok === false ? styles.problem : undefined}>
          {answer?.text}
        </p>
      </section>
    </>
  )
}
