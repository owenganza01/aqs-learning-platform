import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { AuthLayout } from '../../components/layout/AuthLayout'
import { Banner, Button, TextField } from '../../components/ui'
import { useAuth } from '../../lib/auth-context'
import { friendlyAuthError } from '../../lib/auth-errors'
import { NEW_PASSWORD_HINT, confirmPasswordError, newPasswordError } from '../../lib/auth-validation'
import { cx } from '../../lib/cx'
import { LoadingBlock } from '../components/States'
import formStyles from '../../pages/auth/AuthOptions.module.css'
import styles from '../../pages/SignInPage.module.css'
import { LegalFooter } from '../components/LegalFooter'
import { safeNext } from '../safe-next'

/*
 * Choose a new password (WP-C, P7: CFI-8). Reached from the reset link: /auth/callback has turned the
 * link's one-time code into a recovery session and sent the person here. Without a session (the link
 * expired, was used, or was opened in another browser) the page offers a new link instead.
 *
 * Saving the password also ends the person's other sessions (owner requirement, 1 December 2026), which
 * the auth layer does (lib/auth.tsx, updatePassword). Prepared by Claude as a reference for Franco.
 */
export default function LiveResetPasswordPage() {
  const { session, loading, updatePassword } = useAuth()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  // Set by /auth/callback: the link did not work, so the form must not open for whoever is signed in here.
  const linkFailed = (useLocation().state as { linkFailed?: boolean } | null)?.linkFailed === true
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const doneRef = useRef<HTMLHeadingElement>(null)
  const query = next === '/home' ? '' : `?next=${encodeURIComponent(next)}`

  useEffect(() => {
    if (done) doneRef.current?.focus()
  }, [done])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    const nextErrors = {
      password: newPasswordError(password) ?? undefined,
      confirm: confirmPasswordError(password, confirm) ?? undefined,
    }
    setErrors(nextErrors)
    if (nextErrors.password || nextErrors.confirm) return
    setBusy(true)
    setError(null)
    const result = await updatePassword(password)
    setBusy(false)
    if (result.error) {
      setError(friendlyAuthError(result.code, 'reset'))
      return
    }
    setDone(true)
  }

  let body
  if (loading) {
    body = <LoadingBlock label="Checking your link" rows={2} />
  } else if ((!session || linkFailed) && !done) {
    body = (
      <>
        <h1 className={cx('text-h2', styles.heading)}>This link no longer works</h1>
        <p className={cx('text-body', styles.lead)}>
          Password links work once and expire soon. They also only work in the browser where you asked for them.
        </p>
        <Link to={`/forgot-password${query}`} className={styles.textLink}>
          Send a new link
        </Link>
      </>
    )
  } else if (done) {
    body = (
      <div role="status">
        <h1 className={cx('text-h2', styles.heading)} tabIndex={-1} ref={doneRef}>
          Your password is changed
        </h1>
        <p className={cx('text-body', styles.lead)}>
          You are signed in here. Any other device that was signed in to your account has been signed out.
        </p>
        <Link to={next} className={styles.textLink}>
          Continue
        </Link>
      </div>
    )
  } else {
    body = (
      <>
        <h1 className={cx('text-h2', styles.heading)}>Choose a new password</h1>
        <p className={cx('text-body', styles.lead)}>
          For the account <strong>{session?.user.email}</strong>. {NEW_PASSWORD_HINT}
        </p>
        <form className={formStyles.form} onSubmit={submit} noValidate aria-label="Choose a new password">
          <fieldset className={formStyles.fieldset}>
            <TextField
              autoFocus
              label="New password"
              type="password"
              name="new-password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              error={errors.password}
            />
            <TextField
              label="Confirm new password"
              type="password"
              name="confirm-password"
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              error={errors.confirm}
            />
            <Button type="submit" fullWidth loading={busy}>
              {busy ? 'Saving…' : 'Save new password'}
            </Button>
          </fieldset>
        </form>
      </>
    )
  }

  return (
    <AuthLayout>
      {error ? (
        <div className={styles.notice}>
          <Banner tone="danger">{error}</Banner>
        </div>
      ) : null}
      {body}
      <LegalFooter />
    </AuthLayout>
  )
}
