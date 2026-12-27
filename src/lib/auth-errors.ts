/*
 * Supabase Auth error codes turned into plain messages (D42). The messages never say whether an
 * email address has an account, and never show technical detail.
 */

export type AuthFlow = 'sign-in' | 'sign-up' | 'provider' | 'reset' | 'email'

export function friendlyAuthError(code: string | null | undefined, flow: AuthFlow): string {
  switch (code) {
    case 'invalid_credentials':
      return 'The email address or password is not right. Check them and try again.'
    case 'email_not_confirmed':
      return 'Confirm your email address first: open the link we sent you, then sign in.'
    case 'weak_password':
      return 'Choose a stronger password: longer, and not a common one.'
    case 'same_password':
      return 'Choose a password that is different from your current one.'
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return 'Too many attempts. Wait a few minutes and try again.'
    case 'signup_disabled':
    case 'email_provider_disabled':
    case 'provider_disabled':
      return flow === 'sign-up'
        ? 'Creating an account this way is not available right now. Try another option.'
        : 'Signing in this way is not available right now. Try another option.'
    default:
      if (flow === 'provider') return 'We couldn’t open that sign-in option. Please try again.'
      if (flow === 'email') return 'We couldn’t send the email. Please try again.'
      if (flow === 'reset') return 'We couldn’t change your password. Please try again.'
      // Also covers user_already_exists, in words that do not confirm that the address has an account.
      return flow === 'sign-up'
        ? 'We couldn’t create your account. If you already have one, sign in instead.'
        : 'We couldn’t sign you in. Please try again.'
  }
}

/*
 * Task 2-4: why a sign-in came back without a session, read from the provider's return URL on
 * /auth/callback, and the message the sign-in page shows for it. Nothing technical is shown, and
 * nothing says whether an account exists.
 */
export type SignInProblem = 'cancelled' | 'expired' | 'failed' | 'other-device'

/** The reason behind a return to /auth/callback with an error (Supabase Auth / OAuth error fields). */
export function callbackProblem(params: { get(name: string): string | null }): SignInProblem | null {
  const error = params.get('error')
  const code = params.get('error_code')
  if (!error && !code && !params.get('error_description')) return null
  // bad_oauth_state: the provider's screen was left open too long, so Supabase no longer knows the sign-in.
  if (code === 'otp_expired' || code === 'flow_state_expired' || code === 'flow_state_not_found' || code === 'bad_oauth_state') {
    return 'expired'
  }
  // The person closed or declined the provider's consent screen.
  if (error === 'access_denied' && !code) return 'cancelled'
  if (error === 'access_denied' && (code === 'access_denied' || code === 'user_cancelled')) return 'cancelled'
  return 'failed'
}

/**
 * A Supabase Auth error that arrived on any page other than /auth/callback. When Supabase can no longer
 * tell where a sign-in started (for example an expired sign-in state, `bad_oauth_state`), it returns the
 * person to the site's base address with the error in the query or after `#`. Only Supabase-shaped errors
 * count (an `error_code` or `error_description`), so the site's own `?error=` links are left alone.
 */
export function strayAuthProblem(search: string, hash: string): SignInProblem | null {
  for (const raw of [search, hash.startsWith('#') ? hash.slice(1) : hash]) {
    const params = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw)
    if (!params.get('error_code') && !params.get('error_description')) continue
    const problem = callbackProblem(params)
    if (problem) return problem
  }
  return null
}

/** The sign-in page's `?error=` value back to a reason; older links used `error=1`. */
export function signInProblemFromQuery(value: string | null): SignInProblem | null {
  if (!value) return null
  return value === 'cancelled' || value === 'expired' || value === 'other-device' ? value : 'failed'
}

export const SIGN_IN_PROBLEM_MESSAGES: Record<SignInProblem, { tone: 'info' | 'danger'; text: string }> = {
  cancelled: { tone: 'info', text: 'Sign-in was cancelled. Choose an option below when you are ready.' },
  expired: {
    tone: 'danger',
    text: 'That sign-in link has expired or was already used. Sign in again to get a new one.',
  },
  failed: { tone: 'danger', text: 'We couldn’t sign you in. Please try again.' },
  // A link from an email was opened in a different browser or device from the one that asked for it.
  // Supabase has already accepted the link (a confirmation link has confirmed the address), but the
  // sign-in can only be finished in the original browser.
  'other-device': {
    tone: 'info',
    text: 'If you have just confirmed your email address, it worked. This is a different browser from the one you signed up in, so please sign in below.',
  },
}

/** True when a code exchange failed because this browser did not start the sign-in (PKCE verifier missing). */
export function isOtherDeviceError(error: { code?: string | null; name?: string } | null | undefined): boolean {
  return Boolean(error && (error.code === 'pkce_code_verifier_not_found' || error.name === 'AuthPKCECodeVerifierMissingError'))
}

/** Shown on "Forgot your password?" when a password link came back expired, used or unusable. */
export const RESET_LINK_PROBLEM = 'That password link has expired or was already used. Enter your email address to get a new one.'

/** Shown when this site has no sign-in set up (no Supabase settings). */
export const SIGN_IN_NOT_CONFIGURED = 'Sign-in is not available on this site right now. Please try again later.'
