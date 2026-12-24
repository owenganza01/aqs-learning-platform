import { openedRecoveryLink, supabase } from './supabase'

/*
 * Finishes the password link this page was opened with, once per page load, and says whether it worked.
 * The answer matters because someone else may already be signed in here: a link that failed must never
 * lead to the form for that other person's password.
 */
let finished: Promise<boolean> | null = null

export function finishPasswordLink(): Promise<boolean> {
  finished ??= finish()
  return finished
}

async function finish(): Promise<boolean> {
  if (!supabase) return false
  try {
    if (openedRecoveryLink) {
      const { data, error } = await supabase.auth.setSession({
        access_token: openedRecoveryLink.accessToken,
        refresh_token: openedRecoveryLink.refreshToken,
      })
      return !error && data.session !== null
    }
    // The client exchanges a one-time code while it starts, and takes the code out of the address only
    // when that worked. A used code, or one asked for in another browser, stays there.
    const { error } = await supabase.auth.initialize()
    return !error && !new URL(window.location.href).searchParams.has('code')
  } catch {
    return false
  }
}
