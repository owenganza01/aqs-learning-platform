import { useEffect, useRef, useState } from 'react'

/*
 * Cloudflare Turnstile, the free security check on the public "Request a workspace" form (OD-14 (b), owner
 * choice 21 December 2026). Cloudflare's script is loaded only on a page that shows the check, and only when
 * a site key is configured (VITE_TURNSTILE_SITE_KEY). The token is a short-lived, single-use proof that the
 * organisation-request function checks with Cloudflare; the page never decides anything by itself.
 */

export const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

type RenderOptions = {
  sitekey: string
  action?: string
  theme?: 'auto' | 'light' | 'dark'
  size?: 'normal' | 'flexible' | 'compact'
  callback?: (token: string) => void
  'expired-callback'?: () => void
  'error-callback'?: () => void
}
type TurnstileApi = { render: (el: HTMLElement, options: RenderOptions) => string | undefined; remove: (id: string) => void }

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

let loading: Promise<TurnstileApi> | null = null

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = TURNSTILE_SCRIPT
    script.async = true
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile missing')))
    script.onerror = () => {
      loading = null // a later attempt (for example after a reload of the step) may try again
      script.remove()
      reject(new Error('turnstile script failed'))
    }
    document.head.appendChild(script)
  })
  return loading
}

type Props = {
  siteKey: string
  action: string
  /** A fresh token, or null when there is none (not yet solved, expired or failed). */
  onToken: (token: string | null) => void
}

export function Turnstile({ siteKey, action, onToken }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const report = useRef(onToken)
  // 'load': Cloudflare's script did not load. 'challenge': it loaded, but Cloudflare did not pass this browser.
  const [failed, setFailed] = useState<null | 'load' | 'challenge'>(null)

  useEffect(() => {
    report.current = onToken
  }, [onToken])

  useEffect(() => {
    let widgetId: string | undefined
    let cancelled = false
    report.current(null)
    loadTurnstile()
      .then((api) => {
        if (cancelled || !box.current) return
        widgetId = api.render(box.current, {
          sitekey: siteKey,
          action,
          theme: 'light',
          size: 'flexible',
          callback: (token) => {
            setFailed(null)
            report.current(token)
          },
          'expired-callback': () => report.current(null),
          'error-callback': () => {
            setFailed('challenge')
            report.current(null)
          },
        })
      })
      .catch(() => {
        if (!cancelled) setFailed('load')
      })
    return () => {
      cancelled = true
      if (widgetId !== undefined) window.turnstile?.remove(widgetId)
    }
  }, [siteKey, action])

  return (
    <div>
      <div ref={box} />
      {failed === 'load' ? (
        <p role="alert">The security check couldn&apos;t load. Check your internet connection, then reload the page.</p>
      ) : failed === 'challenge' ? (
        <p role="alert">
          The security check didn&apos;t pass. Reload the page and try again. If it still fails, try another browser or your
          phone.
        </p>
      ) : null}
    </div>
  )
}
