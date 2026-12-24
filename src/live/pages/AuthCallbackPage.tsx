import { useEffect, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { openedRecoveryLink, supabase } from '../../lib/supabase'
import { finishPasswordLink } from '../../lib/password-link'
import { useAuth } from '../../lib/auth-context'
import { callbackProblem, isOtherDeviceError } from '../../lib/auth-errors'
import { AuthLayout } from '../../components/layout/AuthLayout'
import { LoadingBlock } from '../components/States'
import { safeNext } from '../safe-next'

/*
 * Return point of every sign-in (Google, email confirmation links). The Supabase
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
    if (!code || session || !supabase || isReset) return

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
  }, [code, session, isReset])

  // A password link: the form may open only when the link itself worked, whoever is signed in here.
  const isPasswordLink = isReset && !problem && Boolean(code || openedRecoveryLink)
  const [linkWorked, setLinkWorked] = useState<boolean | null>(null)
  useEffect(() => {
    if (!isPasswordLink) return
    let cancelled = false
    void finishPasswordLink().then((worked) => {
      if (!cancelled) setLinkWorked(worked)
    })
    return () => {
      cancelled = true
    }
  }, [isPasswordLink])

  // An expired, used or refused password link: offer a new one rather than a sign-in error.
  if (problem && isReset) return <Navigate to="/forgot-password?error=expired" replace />
  if (problem) return <Navigate to={`/sign-in?error=${problem}&next=${encodeURIComponent(next)}`} replace />
  if (isPasswordLink) {
    // The reset page explains a link that cannot be finished here (another browser, already used).
    if (linkWorked !== null) return <Navigate to={next} replace state={linkWorked ? null : { linkFailed: true }} />
    return (
      <AuthLayout>
        <h1>Checking your link</h1>
        <LoadingBlock label="Checking your link" rows={2} />
      </AuthLayout>
    )
  }
  // A session wins over a failed second exchange (the client may already have used the code itself).
  if (session) return <Navigate to={next} replace />
  // No Supabase client configured: the code can never be exchanged.
  if (exchangeFailed || (code && !supabase)) {
    const reason = exchangeFailed === 'other-device' ? 'other-device' : 'failed'
    return <Navigate to={`/sign-in?error=${reason}&next=${encodeURIComponent(next)}`} replace />
  }

  if (exchanging || loading || code) {
    return (
      // Redesign phase 2: the approved "Sign-in hand-off" frame, in the same layout as the other auth pages.
      <AuthLayout>
        <h1>Signing you in</h1>
        <LoadingBlock label="Signing you in" rows={2} />
      </AuthLayout>
    )
  }

  return <Navigate to={`/sign-in?error=failed&next=${encodeURIComponent(next)}`} replace />
}
