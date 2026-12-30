import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { AuthLayout, type AuthAside } from '../../components/layout/AuthLayout'
import { Banner, Button, TextField } from '../../components/ui'
import { useAuth } from '../../lib/auth-context'
import { RESET_LINK_PROBLEM, SIGN_IN_NOT_CONFIGURED, friendlyAuthError } from '../../lib/auth-errors'
import { emailError } from '../../lib/auth-validation'
import { cx } from '../../lib/cx'
import { CheckEmail } from '../../pages/auth/CheckEmail'
import formStyles from './AuthOptions.module.css'
import styles from './SignIn.module.css'
import { LegalFooter } from '../components/LegalFooter'
import { safeNext } from '../safe-next'

/*
 * "Forgot your password?" (WP-C, P7: CFI-8; agreement v1.2 A-14 lists the password-reset screens).
 * Figma page 12, N1 and N3: the sign-in layout, then the same "Check your email" as sign-up.
 *
 * The person enters their address and always sees the same "check your email" message, whether or
 * not the address has an account (no account discovery). The link returns to /auth/callback, which
 * turns its one-time code into a short recovery session and moves on to /reset-password.
 */
const ASIDE: AuthAside = {
  title: 'Back in a few minutes.',
  points: ['Enter your email address', 'Open the link we send you', 'Choose a new password'],
  ordered: true,
}
const SENT_ASIDE: AuthAside = {
  title: 'Almost there.',
  points: ['Open the email from AQS', 'Select the link in it, in this browser', 'Choose a new password'],
  ordered: true,
}

export default function LiveForgotPasswordPage() {
  const { requestPasswordReset, authAvailable } = useAuth()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const [email, setEmail] = useState('')
  const [fieldError, setFieldError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(params.get('error') ? RESET_LINK_PROBLEM : null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const query = next === '/home' ? '' : `?next=${encodeURIComponent(next)}`

  /** Resolves to a message only for rate limits and outages; an unknown address looks exactly like a known one. */
  const send = async (address: string): Promise<string | null> => {
    const after = `/reset-password${query}`
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(after)}`
    const result = await requestPasswordReset({ email: address, redirectTo })
    if (result.error && (result.code === 'over_email_send_rate_limit' || result.code === 'over_request_rate_limit')) {
      return friendlyAuthError(result.code, 'reset')
    }
    return result.error && !result.code ? 'We couldn’t send the link. Please try again.' : null
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    const problem = emailError(email) ?? undefined
    setFieldError(problem)
    if (problem) return
    setBusy(true)
    setError(null)
    const failure = await send(email)
    setBusy(false)
    if (failure) setError(failure)
    else setSentTo(email.trim())
  }

  return (
    <AuthLayout
      aside={sentTo ? SENT_ASIDE : ASIDE}
      top={
        <>
          Remembered it? <Link to={`/sign-in${query}`}>Sign in</Link>
        </>
      }
      footer={<LegalFooter />}
    >
      {!authAvailable ? (
        <div className={styles.notice}>
          <Banner tone="warning">{SIGN_IN_NOT_CONFIGURED}</Banner>
        </div>
      ) : error ? (
        <div className={styles.notice}>
          <Banner tone="danger">{error}</Banner>
        </div>
      ) : null}

      {sentTo ? (
        <CheckEmail onResend={() => send(sentTo)} onChangeAddress={() => setSentTo(null)}>
          If <strong>{sentTo}</strong> has an AQS account with a password, we sent it a link to choose a new password.{' '}
          <strong>Open it in this browser</strong>: it doesn’t work in another one or on another device. It works once and
          expires soon.
        </CheckEmail>
      ) : (
        <>
          <h1 className={styles.heading}>Reset your password</h1>
          <p className={cx('text-body', styles.lead)}>
            Enter the email address you use to sign in. We will send you a link to choose a new password.
          </p>
          <form className={formStyles.form} onSubmit={submit} noValidate aria-label="Reset your password">
            <fieldset className={formStyles.fieldset} disabled={!authAvailable}>
              <TextField
                autoFocus
                label="Email address"
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                error={fieldError}
              />
              <Button type="submit" fullWidth loading={busy}>
                {busy ? 'Sending…' : 'Send reset link'}
              </Button>
            </fieldset>
          </form>
          <p className={cx('text-caption', styles.note)}>
            Signed up with Google?{' '}
            <Link to={`/sign-in${query}`} className={styles.textLink}>
              Sign in with that option instead
            </Link>
            .
          </p>
        </>
      )}
    </AuthLayout>
  )
}
