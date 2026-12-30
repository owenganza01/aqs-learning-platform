import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { AuthLayout, type AuthAside } from '../../components/layout/AuthLayout'
import { Banner, Button, ButtonLink } from '../../components/ui'
import { useAuth } from '../../lib/auth-context'
import { friendlyAuthError } from '../../lib/auth-errors'
import { newPasswordError } from '../../lib/auth-validation'
import { cx } from '../../lib/cx'
import { NewPasswordField } from '../../pages/auth/NewPasswordField'
import { LoadingBlock } from '../components/States'
import formStyles from './AuthOptions.module.css'
import styles from './SignIn.module.css'
import { LegalFooter } from '../components/LegalFooter'
import { safeNext } from '../safe-next'

const ASIDE: AuthAside = {
  title: 'Keeping your account safe',
  points: ['Every other device is signed out when you save', 'Use a password you do not use anywhere else'],
}

/*
 * Choose a new password (WP-C, P7: CFI-8; Figma page 12, N6). Reached from the reset link: /auth/callback has turned the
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
  const [fieldError, setFieldError] = useState<string | undefined>()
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
    const problem = newPasswordError(password) ?? undefined
    setFieldError(problem)
    if (problem) return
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
        <h1 className={styles.heading}>This link no longer works</h1>
        <p className={cx('text-body', styles.lead)}>
          Password links work once, expire soon, and only work in the browser or app where you asked for them. Ask for a
          new one here, then open it in this same browser.
        </p>
        <ButtonLink to={`/forgot-password${query}`} fullWidth>
          Send a new link
        </ButtonLink>
      </>
    )
  } else if (done) {
    body = (
      <div role="status">
        <h1 className={styles.heading} tabIndex={-1} ref={doneRef}>
          Your password is changed
        </h1>
        <p className={cx('text-body', styles.lead)}>
          You are signed in here. Any other device that was signed in to your account has been signed out.
        </p>
        <ButtonLink to={next} fullWidth>
          Continue
        </ButtonLink>
      </div>
    )
  } else {
    body = (
      <>
        <h1 className={styles.heading}>Choose a new password</h1>
        <p className={cx('text-body', styles.lead)}>
          For the account <strong>{session?.user.email}</strong>.
        </p>
        <form className={formStyles.form} onSubmit={submit} noValidate aria-label="Choose a new password">
          <fieldset className={formStyles.fieldset}>
            {/* So that password managers know which account the new password belongs to. */}
            <input type="email" name="email" autoComplete="username" value={session?.user.email ?? ''} readOnly hidden />
            <NewPasswordField autoFocus label="New password" value={password} onChange={setPassword} error={fieldError} />
            <Button type="submit" fullWidth loading={busy}>
              {busy ? 'Saving…' : 'Save new password'}
            </Button>
          </fieldset>
        </form>
      </>
    )
  }

  return (
    <AuthLayout aside={ASIDE} footer={<LegalFooter />}>
      {error ? (
        <div className={styles.notice}>
          <Banner tone="danger">{error}</Banner>
        </div>
      ) : null}
      {body}
    </AuthLayout>
  )
}
