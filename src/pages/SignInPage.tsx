import { useId, type ReactNode } from 'react'
import { Link } from 'react-router'
import { AuthLayout } from '../components/layout/AuthLayout'
import { Banner } from '../components/ui'
import { AUTH_METHOD_ORDER, type AuthMethodId, type OAuthProviderId } from '../lib/auth-methods'
import { cx } from '../lib/cx'
import { EmailSignInForm, ProviderButtons, ProviderGroup } from './auth/AuthOptions'
import styles from './SignInPage.module.css'

/*
 * Sign-in layout shared by the live sign-in page (live/pages/LiveSignInPage.tsx) and the mock
 * sign-in screen — DEVELOPMENT ONLY, registered at /sign-in under import.meta.env.DEV (decision
 * D27). The mock shows every method of D42 (Google, email).
 */

const DEMO_NOTICE = 'Demo only. Sign-in is not available yet. This page makes no sign-in or provider calls.'

/** A footer item without an approved destination (D24): dimmed, not a link, not focusable. */
function UnavailableItem({ children }: { children: ReactNode }) {
  return (
    <span className={styles.unavailable} aria-disabled="true">
      {children}
      <span className="visually-hidden"> (not available yet)</span>
    </span>
  )
}

type SignInViewProps = {
  /** Shown above the heading: the demo disclosure, or a live error. */
  notice?: ReactNode
  /** Sign-in methods to offer, in display order (lib/auth-methods.ts). */
  methods?: AuthMethodId[]
  /** Called with the OAuth provider chosen. Omitted in the inert demo. */
  onProvider?: (provider: OAuthProviderId) => void
  /** Called with the email form's checked values. Omitted in the inert demo. */
  onEmailSignIn?: (values: { email: string; password: string }) => void
  /** The provider whose sign-in is opening, or 'email' while the email sign-in runs. */
  busy?: AuthMethodId | null
  /** Development preview (D27): every control is shown but does nothing. */
  inert?: boolean
  /** Where "Create an account" leads (the sign-up page), keeping the return path. */
  signUpTo?: string
  /** Footer: legal links (live) or unavailable placeholders (demo). */
  footer?: ReactNode
  /** Where "Forgot your password?" leads (live only, when email sign-in is offered). */
  forgotPasswordTo?: string
  /** Under the heading: what signing in leads to. */
  lead?: string
}

/** The approved sign-in layout, shared by the demo page and the live page. */
export function SignInView({
  notice,
  methods = ['google'],
  onProvider,
  onEmailSignIn,
  busy = null,
  inert = false,
  signUpTo = '/sign-up',
  footer,
  forgotPasswordTo,
  lead = "Sign in to your training and your organization's workspace.",
}: SignInViewProps) {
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
      top={
        <>
          New here? <Link to={signUpTo}>Create an account</Link>
        </>
      }
      footer={
        footer ?? (
          <div className={styles.footer}>
            <p className={styles.footerRow}>
              <UnavailableItem>Privacy Policy</UnavailableItem>
              <UnavailableItem>Terms</UnavailableItem>
            </p>
            <p className={cx('text-caption', styles.footerRow)}>
              Want to teach? <UnavailableItem>Learn about teaching.</UnavailableItem>
            </p>
          </div>
        )
      }
    >
      {notice ? (
        <div className={styles.notice} id={noticeId}>
          {notice}
        </div>
      ) : null}

      <h1 className={styles.heading}>Sign in</h1>
      <p className={cx('text-body', styles.lead)}>{lead}</p>

      {/* A.1: one email entry point. The form is the email option; the providers follow in one group. */}
      {offersEmail ? (
        <>
          <EmailSignInForm
            id={emailFormId}
            inert={inert}
            busy={busy === 'email'}
            autoFocus
            forgotPasswordTo={inert ? undefined : forgotPasswordTo}
            onSubmit={onEmailSignIn}
          />
          <ProviderGroup>{providers}</ProviderGroup>
        </>
      ) : (
        providers
      )}
    </AuthLayout>
  )
}

export default function SignInPage() {
  return (
    <SignInView
      inert
      methods={AUTH_METHOD_ORDER.slice()}
      notice={
        <Banner tone="info">
          <span>{DEMO_NOTICE}</span>
        </Banner>
      }
    />
  )
}
