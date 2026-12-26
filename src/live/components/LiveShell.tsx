import type { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { RoleShell } from '../../components/layout/RoleShell'
import { Banner, Button } from '../../components/ui'
import type { ShellDefinition } from '../../lib/navigation'
import { useAuth } from '../../lib/auth-context'
import { useInFrame } from '../frame/frame-context'
import { currentWorkspace, useSession, workspacesFor } from '../session-context'
import { mayLeave } from '../unsaved-context'
import { OfflineNotice } from './Connection'
import { WorkspaceSwitcher } from './WorkspaceSwitcher'

/**
 * What each workspace page wraps its content in. Inside the shared frame (WorkspaceFrame, every live route) the
 * frame is already on screen, so this adds nothing; anywhere else it brings its own.
 */
export function LiveShell({ shell, children }: { shell: ShellDefinition; children: ReactNode }) {
  return useInFrame() ? <>{children}</> : <FramedShell shell={shell}>{children}</FramedShell>
}

/** The workspace frame: the menu, the signed-in person, real sign-out and the workspace switcher. */
export function FramedShell({ shell, wide, children }: { shell: ShellDefinition; wide?: boolean; children: ReactNode }) {
  const { me, joinedOrg, dismissJoined } = useSession()
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const person = me.state === 'ready' ? me.data : null
  const workspaces = person ? workspacesFor(person) : []
  const current = currentWorkspace(workspaces, pathname)

  return (
    <RoleShell
      shell={shell}
      user={{ name: person?.fullName || person?.email || '', roleLabel: shell.roleLabel, email: person?.email }}
      banner={
        <>
          <OfflineNotice />
          {joinedOrg ? (
            <Banner
              tone="success"
              action={
                <Button variant="text" size="sm" onClick={dismissJoined}>
                  Dismiss
                </Button>
              }
            >
              You've joined {joinedOrg} as a learner. It's now in your workspaces.
            </Banner>
          ) : null}
        </>
      }
      hideUnbuilt
      wide={wide}
      onSignOut={async () => {
        if (!(await mayLeave())) return
        // Leave the protected page first, then end the session. In the other order the page guard
        // sees the session end and sends the person to sign-in before this navigation runs
        // (RequireSignedIn also waits while this navigation is still being drawn).
        navigate('/', { replace: true })
        await signOut()
      }}
      switcher={(identity) => <WorkspaceSwitcher workspaces={workspaces} currentTo={current?.to ?? ''} identity={identity} />}
    >
      {children}
    </RoleShell>
  )
}
