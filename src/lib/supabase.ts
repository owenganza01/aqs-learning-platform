import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { RECOVERY_RETURN, recoveryTokens, type RecoveryTokens } from './recovery-link'

/*
 * Supabase client (decision D15, clarified 23 October 2026; D42: Google and email).
 * Only the public project URL and the publishable key are read here. Provider client secrets stay
 * in the Auth service and must never appear in frontend code.
 *
 * The client is null when either variable is missing, so public pages still load without
 * .env.local. Authentication then reports itself as unavailable (see lib/auth.tsx).
 */

const supabaseUrl: string | undefined = import.meta.env.VITE_SUPABASE_URL
const supabasePublishableKey: string | undefined = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

/**
 * The recovery session this page was opened with, if any (see recovery-link.ts). Read before the client
 * and the router start, and taken out of the address at once so it is not kept in the history.
 */
export const openedRecoveryLink: RecoveryTokens | null = supabaseUrl && supabasePublishableKey ? recoveryTokens(window.location.hash) : null
if (openedRecoveryLink) window.history.replaceState(null, '', RECOVERY_RETURN)

export const supabase: SupabaseClient | null =
  supabaseUrl && supabasePublishableKey
    ? createClient(supabaseUrl, supabasePublishableKey, {
        auth: {
          // PKCE returns an authorization code to the app, not an access token in the URL fragment.
          flowType: 'pkce',
        },
      })
    : null
