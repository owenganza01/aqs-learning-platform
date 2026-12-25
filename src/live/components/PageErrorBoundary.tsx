import { Component, type ReactNode } from 'react'
import { Banner, Button, SpotIllustration } from '../../components/ui'

/*
 * Phase 3 (Phase 1 audit E13): if a page's code or style file fails to load (for example a dropped
 * connection, or a new version deployed while the tab was open), the page shows this message instead
 * of leaving the whole app blank. Reloading fetches the current files.
 */
type State = { failed: boolean }

export class PageErrorBoundary extends Component<{ children: ReactNode; /** In the workspace frame the page is already inside <main>. */ inFrame?: boolean }, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    const message = (
      <>
        {/* Visual Excellence: offline when the browser says so, otherwise the general error picture. */}
        <SpotIllustration
          name={typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error'}
          className="spot-illustration"
        />
        <h1 className="text-section">This page didn't load</h1>
        <Banner
          tone="danger"
          action={
            <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
              Reload the page
            </Button>
          }
        >
          Check your internet connection, then reload the page. Nothing you had already saved is lost.
        </Banner>
      </>
    )
    if (this.props.inFrame) return message
    return (
      <main id="main-content" style={{ maxWidth: 960, margin: 'var(--space-48) auto', padding: '0 var(--space-16)' }}>
        {message}
      </main>
    )
  }
}
