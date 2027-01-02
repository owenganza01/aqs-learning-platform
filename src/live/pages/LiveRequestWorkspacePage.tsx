import RequestWorkspacePage from '../../pages/RequestWorkspacePage'
import { UnsavedChanges } from '../components/UnsavedChanges'
import { requestStartToken, submitWorkspaceRequest } from '../data/onboarding'

/** The Cloudflare Turnstile site key (public by design). Unset: no security check is shown (OD-14 b). */
const CHALLENGE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() || undefined

/** "Request a workspace" in the live app (WP3, 3-3): sends to the organisation-request Edge Function. */
export default function LiveRequestWorkspacePage() {
  return (
    <UnsavedChanges
      title="Leave without sending?"
      message="Your answers aren't sent yet. If you leave now, they're lost."
      leaveLabel="Leave without sending"
      stayLabel="Stay"
    >
      <RequestWorkspacePage submit={submitWorkspaceRequest} getStartToken={requestStartToken} challengeSiteKey={CHALLENGE_SITE_KEY} />
    </UnsavedChanges>
  )
}
