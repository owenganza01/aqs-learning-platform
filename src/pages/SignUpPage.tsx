import { useId, type ReactNode } from 'react'
import { Link } from 'react-router'
import { AuthLayout, type AuthAside } from '../components/layout/AuthLayout'
import { REQUEST_WORKSPACE_AVAILABLE } from '../content/public-site'
import { AUTH_METHOD_ORDER, type AuthMethodId, type OAuthProviderId } from '../lib/auth-methods'
import { cx } from '../lib/cx'
import { CheckEmail } from './auth/CheckEmail'
import { EmailSignUpForm, ProviderButtons, ProviderGroup } from './auth/AuthOptions'
import { HERO_PLACEHOLDER, MockAuthFooter, MockAuthNotice } from './MockAuthParts'
import styles from './MockAuth.module.css'

/*
 * Sign-up layout (D42, 12 November 2026), shared by the live sign-up page
 * (live/pages/LiveSignUpPage.tsx) and the mock sign-up screen — DEVELOPMENT ONLY, registered at
 * /sign-up under import.meta.env.DEV (decision D27). Options: Continue with Google
 * (the first sign-in creates the learner account), or Sign up with Email. The mock shows
 * every option but calls no provider, creates no account and writes nothing.
 *
 * Every new account is a learner account with no organization (F1). Organizations get a workspace
 * through AQS, not through this page: the link below explains how.
 */

/** Where people who want a workspace for their organization are sent. */
const ORGANIZATIONS_PATH = REQUEST_WORKSPACE_AVAILABLE ? '/request-workspace' : '/#organizations'

const ASIDE: AuthAside = {
  title: 'One account for all your learning.',
  points: ['Start any open course for free', 'Leave and come back to the same place', 'Get a certificate when a course offers one'],
}
const SENT_ASIDE: AuthAside = {
  title: 'Almost there.',
  points: ['Open the email from AQS', 'Select the link in it', 'You come back here, signed in'],
  ordered: true,
}

type SignUpViewProps = {
  notice?: ReactNode
  methods?: AuthMethodId[]
  onProvider?: (provider: OAuthProviderId) => void
  onEmailSignUp?: (values: { fullName: string; email: string; password: string }) => void
  busy?: AuthMethodId | null
  inert?: boolean
  /** Set after an email sign-up that needs its address confirmed: the form is replaced by this message. */
  confirmationSentTo?: string | null
  /** Sends the confirmation email again; resolves to a message when it could not. */
  onResend?: () => Promise<string | null>
  onChangeAddress?: () => void
  /** What the person had entered, when they come back to correct it. */
  initial?: { fullName: string; email: string }
  /** Where "Sign in" leads, keeping the return path. */
  signInTo?: string
  footer?: ReactNode
  /** The navy side's content: a photo, or the placeholder until its photo is placed. */
  illustration?: ReactNode
}

export function SignUpView({
  notice,
  methods = ['google'],
  onProvider,
  onEmailSignUp,
  busy = null,
  inert = false,
  confirmationSentTo = null,
  onResend = async () => null,
  onChangeAddress = () => undefined,
  initial,
  signInTo = '/sign-in',
  footer,
  illustration,
}: SignUpViewProps) {
  const noticeId = useId()
  const emailFormId = useId()
  const offersEmail = methods.includes('email')
  const providers = (
    <ProviderButtons
      methods={methods}
      onProvider={inert ? undefined : onProvider}
      busyProvider={busy && busy !== 'email' ? busy : null}
      disabled={busy !== null}
      describedBy={notice ? noticeId : undefined}
    />
  )

  return (
    <AuthLayout
      aside={confirmationSentTo ? SENT_ASIDE : ASIDE}
      illustration={illustration}
      top={
        <>
          Have an account? <Link to={signInTo}>Sign in</Link>
        </>
      }
      footer={footer ?? <MockAuthFooter />}
    >
      {notice ? (
        <div className={styles.notice} id={noticeId}>
          {notice}
        </div>
      ) : null}

      {confirmationSentTo ? (
        <CheckEmail onResend={onResend} onChangeAddress={onChangeAddress}>
          We sent a link to <strong>{confirmationSentTo}</strong>. Open it in this browser to confirm your address and finish
          creating your account.
        </CheckEmail>
      ) : (
        <>
          <h1 className={styles.heading}>Create your learner account</h1>
          <p className={cx('text-body', styles.lead)}>It's free. You can join your organization later, by invitation.</p>

          {/* A.1: one email entry point. The form is the email option; the providers follow in one group. */}
          {offersEmail ? (
            <>
              <EmailSignUpForm id={emailFormId} inert={inert} busy={busy === 'email'} autoFocus initial={initial} onSubmit={onEmailSignUp} />
              <ProviderGroup>{providers}</ProviderGroup>
            </>
          ) : (
            providers
          )}

          <p className={cx('text-caption', styles.note)}>
            Setting up training for a team?{' '}
            <Link to={ORGANIZATIONS_PATH} className={styles.textLink}>
              See how organizations get started
            </Link>
          </p>
        </>
      )}
    </AuthLayout>
  )
}

export default function SignUpPage() {
  const noticeId = useId()
  return (
    <SignUpView
      inert
      methods={AUTH_METHOD_ORDER.slice()}
      notice={<MockAuthNotice id={noticeId} />}
      illustration={<div className={styles.placeholder}>{import.meta.env.DEV ? HERO_PLACEHOLDER : null}</div>}
    />
  )
}
