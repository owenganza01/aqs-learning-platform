import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { AuthLayout, AuthPhotoImage } from '../../components/layout/AuthLayout'
import { AUTH_PHOTOS } from '../../components/layout/auth-photos'
import { Banner, Button, TextField } from '../../components/ui'
import { useAuth } from '../../lib/auth-context'
import { RESET_LINK_PROBLEM, SIGN_IN_NOT_CONFIGURED, friendlyAuthError } from '../../lib/auth-errors'
import { emailError } from '../../lib/auth-validation'
import { cx } from '../../lib/cx'
import formStyles from '../../pages/auth/AuthOptions.module.css'
import styles from '../../pages/SignInPage.module.css'
import { LegalFooter } from '../components/LegalFooter'
import { safeNext } from '../safe-next'

/*
 * "Forgot your password?" (WP-C, P7: CFI-8; agreement v1.2 A-14 lists the password-reset screens).
 * Prepared by Claude as a reference for Franco. No Figma frame exists for it, so it reuses the
 * sign-in layout, fields and buttons as they are.
 *
 * The person enters their address and always sees the same "check your email" message, whether or
 * not the address has an account (no account discovery). The link returns to /auth/callback, which
 * turns its one-time code into a short recovery session and moves on to /reset-password.
 */
export default function LiveForgotPasswordPage() {
  const { requestPasswordReset, authAvailable } = useAuth()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const [email, setEmail] = useState('')
  const [fieldError, setFieldError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(params.get('error') ? RESET_LINK_PROBLEM : null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const sentRef = useRef<HTMLHeadingElement>(null)
  const query = next === '/home' ? '' : `?next=${encodeURIComponent(next)}`

  useEffect(() => {
    if (sentTo) sentRef.current?.focus()
  }, [sentTo])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    const problem = emailError(email) ?? undefined
    setFieldError(problem)
    if (problem) return
    setBusy(true)
    setError(null)
    const after = `/reset-password${query}`
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(after)}`
    const result = await requestPasswordReset({ email, redirectTo })
    setBusy(false)
    // Only rate limits and outages are shown; an unknown address looks exactly like a known one.
    if (result.error && (result.code === 'over_email_send_rate_limit' || result.code === 'over_request_rate_limit')) {
      setError(friendlyAuthError(result.code, 'reset'))
      return
    }
    if (result.error && !result.code) {
      setError('We couldn’t send the link. Please try again.')
      return
    }
    setSentTo(email.trim())
  }

  return (
    <AuthLayout illustration={<AuthPhotoImage photo={AUTH_PHOTOS.learnerVideoCall} />}>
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
        <div role="status">
          <h1 className={cx('text-h2', styles.heading)} tabIndex={-1} ref={sentRef}>
            Check your email
          </h1>
          <p className={cx('text-body', styles.lead)}>
            If <strong>{sentTo}</strong> has an AQS account with a password, we sent it a link to choose a new
            password. The link works once and expires soon.
          </p>
          <p className={cx('text-caption', styles.note)}>
            Nothing arrived after a few minutes? Check your spam folder, or{' '}
            <Link to={`/sign-in${query}`} className={styles.textLink}>
              go back to sign in
            </Link>
            .
          </p>
        </div>
      ) : (
        <>
          <h1 className={cx('text-h2', styles.heading)}>Reset your password</h1>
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
            Signed up with Google or LinkedIn?{' '}
            <Link to={`/sign-in${query}`} className={styles.textLink}>
              Sign in with that option instead
            </Link>
            .
          </p>
        </>
      )}
      <LegalFooter />
    </AuthLayout>
  )
}
