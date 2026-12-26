import type { ReactNode } from 'react'
import { AppShell } from './AppShell'
import type { CurrentUser, WorkspaceKind } from './types'
import type { ShellDefinition, ShellRole } from '../../lib/navigation'

/** Each role's workspace (Unified Refinement Plan, Phase 2). Presentation only: it grants nothing. */
const WORKSPACE_KIND: Record<ShellRole, WorkspaceKind> = {
  learner: 'learner',
  instructor: 'studio',
  'org-admin': 'organization',
  'platform-admin': 'platform',
}

type RoleShellProps = {
  /** Navigation, workspace title and help text for one role (see lib/navigation.ts). */
  shell: ShellDefinition
  /** The person shown in the header. For previews this is sample data only. */
  user: CurrentUser
  banner?: ReactNode
  /** Live pages only (see AppShell). */
  onSignOut?: () => void
  /** Live pages: wraps the workspace's name in the switcher (see AppShell). */
  switcher?: (identity: ReactNode) => ReactNode
  /** Live pages only: leave out unbuilt features (see AppShell). */
  hideUnbuilt?: boolean
  /** The menu folds away and the page uses the whole width (see AppShell). */
  wide?: boolean
  children: ReactNode
}

/**
 * The shared workspace shell for a role. It reuses AppShell, so the sidebar, drawer,
 * focus handling and header behave the same for every role. Header actions stay
 * unavailable until their behaviour exists.
 */
export function RoleShell({ shell, user, banner, onSignOut, switcher, hideUnbuilt, wide, children }: RoleShellProps) {
  return (
    <AppShell
      navItems={shell.navItems}
      user={user}
      workspace={shell.workspace}
      workspaceKind={WORKSPACE_KIND[shell.role]}
      helpTitle={shell.helpTitle}
      unavailableActions
      hideUnbuilt={hideUnbuilt}
      banner={banner}
      onSignOut={onSignOut}
      switcher={switcher}
      wide={wide}
    >
      {children}
    </AppShell>
  )
}
