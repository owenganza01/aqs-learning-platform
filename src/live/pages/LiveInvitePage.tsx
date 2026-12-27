import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { AuthLayout, type AuthAside } from '../../components/layout/AuthLayout'
import { Banner, Button, ButtonLink, Icon } from '../../components/ui'
import { useAuth } from '../../lib/auth-context'
import { parseAuthMethods } from '../../lib/auth-methods'
import { GoogleMark } from '../../pages/auth/GoogleMark'
import styles from './Notices.module.css'
import { rpc } from '../api'
import { LoadingBlock } from '../components/States'
import { LegalFooter } from '../components/LegalFooter'
import { useSession } from '../session-context'
import { useAction, useResource } from '../useResource'
import { formatDate } from '../../lib/format-date'

/*
 * Invitation acceptance at /invite (Figma page 12, N4 and N5; states from the accept-invitation draft).
 * The link carries the token in the URL fragment (#t=...), which browsers never send to a
 * server, so it stays out of hosting logs. It is kept in this tab's session storage while the
 * person signs in, and removed from the address bar at once.
 *
 * The database decides everything (D18, P15, D42): the preview answers only to an account with the
 * invited, verified address; anyone else learns nothing about the invitation. A learner may use Google
 * or a confirmed email and password; an instructor or Organization Admin invitation needs Google.
 * Before sign-in the page cannot know the role, so it says both.
 */

const STORAGE_KEY = 'aqs.invite-token'
const OFFERS_EMAIL = parseAuthMethods(import.meta.env.VITE_AUTH_PROVIDERS ?? 'google,email').includes('email')
const HOW_JOINING_WORKS: AuthAside = {
  title: 'How joining works',
  points: ['Sign in, or create an account, with the invited address', 'See which organization invited you, and your role', "Accept, and your organization's workspace appears"],
  ordered: true,
}
/** Each role in words, with what it lets the person do. */
const ROLES: Record<string, { label: string; lead: string; aside: AuthAside }> = {
  learner: {
    label: 'Learner',
    lead: 'They have invited you to learn with them on AQS.',
    aside: {
      title: 'As a learner you can',
      points: ['Take the courses your organization assigns to you', 'Find the courses it has opened to its members', 'Keep your certificates in your own account'],
    },
  },
  instructor: {
    label: 'Instructor',
    lead: 'They have invited you to teach with them on AQS.',
    aside: {
      title: 'As an instructor you can',
      points: ['Build courses for your organization', 'Ask for a course to be approved and published', 'See how the learners in your courses are doing'],
    },
  },
  org_admin: {
    label: 'Organization Admin',
    lead: 'They have invited you to run their workspace on AQS.',
    aside: {
      title: 'As an Organization Admin you can',
      points: ['Invite people and choose their roles', 'Assign courses and set due dates', 'Follow progress and certificates'],
    },
  },
}

function readStored(): string | null {
  try {
    return sessionStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}
function store(token: string | null) {
  try {
    if (token) sessionStorage.setItem(STORAGE_KEY, token)
    else sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    /* storage unavailable: the token stays in memory for this page only */
  }
}

/**
 * Take the token from #t=..., or from an older /invite/:token link, and clean the address bar.
 * A second invitation link opened in a tab that already shows /invite only changes the fragment,
 * so the browser does not reload the page (DF9, found in A8 Stage 1): listen for that and take
 * the new token.
 */
function useInviteToken(): string | null {
  const params = useParams()
  const [token, setToken] = useState<string | null>(() => {
    const fromHash = new URLSearchParams(window.location.hash.slice(1)).get('t')
    const found = fromHash ?? params.token ?? readStored()
    if (found) store(found)
    return found
  })
  useEffect(() => {
    if (window.location.hash || params.token) window.history.replaceState(null, '', '/invite')
  }, [params.token])
  useEffect(() => {
    const onHash = () => {
      const next = new URLSearchParams(window.location.hash.slice(1)).get('t')
      if (!next) return
      store(next)
      setToken(next)
      window.history.replaceState(null, '', '/invite')
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  return token
}

type Preview = { organization_name: string; role: string; expires_at: string; email_matches: boolean }

export default function LiveInvitePage() {
  const token = useInviteToken()
  // A new token starts the flow afresh: no "joined" state or error carries over.
  return <InviteFlow key={token ?? 'none'} token={token} />
}

function InviteFlow({ token }: { token: string | null }) {
  const { session, loading, signInWithGoogle, signOut } = useAuth()
  const { me } = useSession()
  const navigate = useNavigate()
  const preview = useResource(
    () => (session && token ? rpc<Preview[]>('preview_invitation', { p_token: token }) : Promise.resolve([] as Preview[])),
    `${session?.user.id ?? 'anon'}:${token ?? ''}`,
  )
  const accept = useAction(() => rpc<string>('accept_invitation', { p_token: token }))
  const [joined, setJoined] = useState<{ organization: string; role: string } | null>(null)
  const [openedAt] = useState(() => Date.now())
  const joinedRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (joined) joinedRef.current?.focus()
  }, [joined])
  const email = me.state === 'ready' && me.data ? me.data.email : session?.user.email ?? ''

  const signIn = () => signInWithGoogle({ redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent('/invite')}`, selectAccount: true })

  let content: ReactNode
  let aside = HOW_JOINING_WORKS
  const differentAccount = (label: string, variant: 'primary' | 'text') => (
    <Button needsConnection variant={variant} onClick={() => void signOut()}>
      {label}
    </Button>
  )
  if (!token) {
    content = (
      <>
        <h1 id="invite-heading" className={styles.heading}>We can't find this invitation</h1>
        <p>
          Open the link in your invitation email again, for example if you have just confirmed a new account. If that doesn't
          work, ask the person who invited you to send a new invitation.
        </p>
      </>
    )
  } else if (loading || (session && preview.state === 'loading')) {
    content = <LoadingBlock label="Checking your invitation" rows={2} />
  } else if (!session) {
    content = (
      <>
        <h1 id="invite-heading" className={styles.heading}>You've been invited to AQS E-Learning</h1>
        <p className={styles.muted}>Use the email address this invitation was sent to. Another address can't accept it.</p>
        {/* Neither way is the bright one: which is right depends on the invited address (rehearsal, 27 December 2026). */}
        <Button variant={OFFERS_EMAIL ? 'secondary' : 'primary'} fullWidth onClick={signIn}>
          <GoogleMark />
          Continue with Google
        </Button>
        {OFFERS_EMAIL ? (
          <>
            <ButtonLink to={`/sign-up?next=${encodeURIComponent('/invite')}`} variant="secondary" fullWidth>
              Create an account with email
            </ButtonLink>
            <p>
              Already have a password on AQS? <Link to={`/sign-in?next=${encodeURIComponent('/invite')}`}>Sign in</Link>
            </p>
            <p className={styles.small}>Learners can use either. Instructors and Organization Admins need to use Google.</p>
          </>
        ) : null}
      </>
    )
  } else if (joined) {
    aside = ROLES[joined.role]?.aside ?? aside
    content = (
      <>
        <span className={styles.mark} aria-hidden="true">
          <Icon name="check" size={26} />
        </span>
        <h1 id="invite-heading" className={styles.heading} tabIndex={-1} ref={joinedRef}>
          You've joined {joined.organization}
        </h1>
        <p className={styles.muted}>The invitation is accepted. Your organization is now in your workspace menu.</p>
        <Button fullWidth onClick={() => navigate('/home', { replace: true })}>Go to my dashboard</Button>
      </>
    )
  } else if (preview.state === 'error') {
    content = (
      <>
        <h1 id="invite-heading" className={styles.heading}>We couldn't check the invitation</h1>
        <p>{preview.error.message}</p>
        <Button variant="secondary" onClick={preview.reload}>Try again</Button>
      </>
    )
  } else if (preview.state === 'ready' && preview.data.length === 0) {
    // No row: wrong account, or no such invitation. Both look the same on purpose (P15).
    content = (
      <>
        <h1 id="invite-heading" className={styles.heading}>This invitation isn't available to this account</h1>
        <p>
          You're signed in as <strong>{email}</strong>. Sign in with the address the invitation was sent to; instructors and
          Organization Admins need to use Google. If the invitation has expired or was cancelled, ask the person who invited you for a new one.
        </p>
        {differentAccount('Use a different account', 'primary')}
      </>
    )
  } else if (preview.state === 'ready') {
    const invite = preview.data[0]
    const expired = new Date(invite.expires_at).getTime() <= openedAt
    const role = ROLES[invite.role]
    if (!expired && role) aside = role.aside
    content = expired ? (
      <>
        <h1 id="invite-heading" className={styles.heading}>This invitation has expired</h1>
        <p>Invitations expire after seven days. Ask the person who invited you to send a new one.</p>
      </>
    ) : (
      <>
        <h1 id="invite-heading" className={styles.heading}>Join {invite.organization_name}</h1>
        {role ? <p className={styles.muted}>{role.lead}</p> : null}
        <dl className={styles.facts}>
          <div>
            <dt>Your role</dt>
            <dd>{role?.label ?? invite.role}</dd>
          </div>
          <div>
            <dt>Your account</dt>
            <dd>{email}</dd>
          </div>
          <div>
            <dt>Accept by</dt>
            <dd>{formatDate(invite.expires_at)}</dd>
          </div>
        </dl>
        {accept.error ? <Banner tone="danger">{accept.error.message}</Banner> : null}
        <Button
          fullWidth
          loading={accept.busy}
          onClick={async () => {
            if ((await accept.run()).ok) {
              store(null)
              setJoined({ organization: invite.organization_name, role: invite.role })
              me.reload()
            }
          }}
        >
          Accept invitation
        </Button>
        <p className={styles.small}>Accepting connects this account to {invite.organization_name}. No second account is created.</p>
        <div className={styles.textAction}>{differentAccount('Not your account? Use a different one', 'text')}</div>
      </>
    )
  }

  return (
    <AuthLayout aside={aside} asideOnPhones={Boolean(token)} footer={<LegalFooter />}>
      <div className={styles.inviteStack}>
        <section className={styles.inviteBody} aria-labelledby="invite-heading">
          {content}
        </section>
      </div>
    </AuthLayout>
  )
}
