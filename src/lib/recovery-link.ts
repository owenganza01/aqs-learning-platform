/*
 * A password link that did not come from "Forgot your password?" (review, 24 December 2026).
 *
 * The app's own reset links return to /auth/callback with a one-time code (PKCE, T7). A link sent from
 * the Supabase dashboard ("Send password recovery") names no return page, so Supabase opens the site's
 * home page with a finished recovery session after `#`. The client library refuses that older form, so
 * the person saw the home page, signed out, with the session still in the address bar.
 *
 * Only `type=recovery` is accepted, and only to choose a new password: every other sign-in stays PKCE.
 */

export interface RecoveryTokens {
  accessToken: string
  refreshToken: string
}

/** The recovery session in an address's `#` part, or null when it holds none. */
export function recoveryTokens(hash: string): RecoveryTokens | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  const accessToken = params.get('access_token')
  const refreshToken = params.get('refresh_token')
  if (params.get('type') !== 'recovery' || !accessToken || !refreshToken) return null
  return { accessToken, refreshToken }
}

/** Where such a link continues: the same return point as the app's own password links. */
export const RECOVERY_RETURN = '/auth/callback?next=%2Freset-password'
