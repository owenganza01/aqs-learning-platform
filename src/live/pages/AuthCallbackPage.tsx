import { useEffect, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth-context'
import { callbackProblem } from '../../lib/auth-errors'
import { LoadingBlock } from '../components/States'
import { safeNext } from '../safe-next'

/*
 * Return point of every sign-in (Google, LinkedIn, email confirmation links). The Supabase
 * client exchanges the one-time code in the URL for a session by itself (PKCE); this page explicitly
 * completes the code exchange and moves on. Errors go back to the sign-in page with their reason only
 * (cancelled, expired or failed; task 2-4), never with technical detail.
 */
export default function AuthCallbackPage() {
  const { session, loading } = useAuth()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const code = params.get('code')
  const problem = callbackProblem(params)

  const [exchanging, setExchanging] = useState(Boolean(code && !session))
  const [exchangeFailed, setExchangeFailed] = useState(false)

  useEffect(() => {
    if (!code || session || !supabase) return

    let cancelled = false

    supabase.auth
      .exchangeCodeForSession(code)
      .then(({ data, error }) => {
        if (cancelled) return
        if (error || !data.session) {
          setExchangeFailed(true)
        }
        setExchanging(false)
      })
      .catch(() => {
        if (!cancelled) {
          setExchangeFailed(true)
          setExchanging(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [code, session])

  if (problem) return <Navigate to={`/sign-in?error=${problem}&next=${encodeURIComponent(next)}`} replace />
  // A session wins over a failed second exchange (the client may already have used the code itself).
  if (session) return <Navigate to={next} replace />
  // No Supabase client configured: the code can never be exchanged.
  if (exchangeFailed || (code && !supabase)) return <Navigate to={`/sign-in?error=failed&next=${encodeURIComponent(next)}`} replace />

  if (exchanging || loading || code) {
    return (
      <main id="main-content" style={{ maxWidth: 480, margin: '96px auto', padding: '0 var(--space-16)' }}>
        <LoadingBlock label="Signing you in" rows={2} />
      </main>
    )
  }

  return <Navigate to={`/sign-in?error=failed&next=${encodeURIComponent(next)}`} replace />
}
