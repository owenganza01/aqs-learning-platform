import { useEffect, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth-context'
import { callbackProblem, isOtherDeviceError } from '../../lib/auth-errors'
import { AuthLayout, AuthPhotoImage } from '../../components/layout/AuthLayout'
import { AUTH_PHOTOS } from '../../components/layout/auth-photos'
import { LoadingBlock } from '../components/States'
import { safeNext } from '../safe-next'

/*
 * Return point of every sign-in (Google, LinkedIn, email confirmation links). The Supabase
 * client exchanges the one-time code in the URL for a session by itself (PKCE); this page explicitly
 * completes the code exchange and moves on. Errors go back to the sign-in page with their reason only
 * (cancelled, expired, failed or opened on another device; task 2-4), never with technical detail.
 * Password links (next=/reset-password) go to the reset pages instead, which offer a new link.
 */
export default function AuthCallbackPage() {
  const { session, loading } = useAuth()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const code = params.get('code')
  const problem = callbackProblem(params)

  const [exchanging, setExchanging] = useState(Boolean(code && !session))
  const [exchangeFailed, setExchangeFailed] = useState<false | 'failed' | 'other-device'>(false)
  // A password link returns here with next=/reset-password; its problems are shown on the reset pages.
  const isReset = next === '/reset-password' || next.startsWith('/reset-password?')

  useEffect(() => {
    if (!code || session || !supabase) return

    let cancelled = false

    supabase.auth
      .exchangeCodeForSession(code)
      .then(({ data, error }) => {
        if (cancelled) return
        if (error || !data.session) {
          setExchangeFailed(isOtherDeviceError(error) ? 'other-device' : 'failed')
        }
        setExchanging(false)
      })
      .catch(() => {
        if (!cancelled) {
          setExchangeFailed('failed')
          setExchanging(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [code, session])

  // An expired, used or refused password link: offer a new one rather than a sign-in error.
  if (problem && isReset) return <Navigate to="/forgot-password?error=expired" replace />
  if (problem) return <Navigate to={`/sign-in?error=${problem}&next=${encodeURIComponent(next)}`} replace />
  // A session wins over a failed second exchange (the client may already have used the code itself).
  if (session) return <Navigate to={next} replace />
  // A password link that cannot be finished here (another browser, already used): the reset page explains.
  if (exchangeFailed && isReset) return <Navigate to={next} replace />
  // No Supabase client configured: the code can never be exchanged.
  if (exchangeFailed || (code && !supabase)) {
    const reason = exchangeFailed === 'other-device' ? 'other-device' : 'failed'
    return <Navigate to={`/sign-in?error=${reason}&next=${encodeURIComponent(next)}`} replace />
  }

  if (exchanging || loading || code) {
    return (
      // Redesign phase 2: the approved "Sign-in hand-off" frame, in the same layout as the other auth pages.
      <AuthLayout illustration={<AuthPhotoImage photo={AUTH_PHOTOS.learnerVideoCall} />}>
        <h1>Signing you in</h1>
        <LoadingBlock label="Signing you in" rows={2} />
      </AuthLayout>
    )
  }

  return <Navigate to={`/sign-in?error=failed&next=${encodeURIComponent(next)}`} replace />
}
