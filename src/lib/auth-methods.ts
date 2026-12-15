/*
 * Sign-in and sign-up methods (D42, 12 November 2026, as amended 1 December 2026 and finalised
 * 7 December 2026; LinkedIn removed 15 December 2026): Google and email with a password, both through Supabase Auth. Google stays the only identity
 * that grants staff access: invitations and domain admission accept a verified Google identity only
 * (D33, migrations 0006 and 0015), so email accounts are ordinary learner accounts.
 *
 * A method is offered only when it is switched on for the deployment in VITE_AUTH_PROVIDERS
 * (comma-separated, e.g. "google,email"), because a button whose provider is not
 * configured in Supabase Auth cannot complete its flow. Google is always offered. The setup each
 * provider needs is in docs/auth-providers.md.
 */

/** Supabase Auth provider ids. */
export type OAuthProviderId = 'google'
export type AuthMethodId = OAuthProviderId | 'email'

/** Display order on the sign-in and sign-up pages. */
/**
 * Apple and Facebook are permanently excluded (D42 final, 7 December 2026) and LinkedIn was removed
 * (D42 amendment, 15 December 2026); a setting naming any of them is ignored.
 */
export const AUTH_METHOD_ORDER: readonly AuthMethodId[] = ['google', 'email']

export const OAUTH_PROVIDER_LABELS: Record<OAuthProviderId, string> = {
  google: 'Google',
}

/** The methods switched on in `raw` (VITE_AUTH_PROVIDERS), in display order. Google is always on. */
export function parseAuthMethods(raw: string | undefined | null): AuthMethodId[] {
  const wanted = new Set(
    (raw ?? '')
      .split(',')
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean),
  )
  wanted.add('google')
  return AUTH_METHOD_ORDER.filter((method) => wanted.has(method))
}

export function isOAuthProvider(method: AuthMethodId): method is OAuthProviderId {
  return method !== 'email'
}
