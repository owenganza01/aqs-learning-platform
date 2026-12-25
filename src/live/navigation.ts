import {
  getInstructorShell,
  getOrgAdminShell,
  getPlatformAdminShell,
  getShellDefinition,
  workspaceInitials,
  type ShellDefinition,
} from '../lib/navigation'

/*
 * Shells for the live routes. They start from the approved shells in lib/navigation.ts and
 * only change what live data decides: the organization's name in the header, and the entries for
 * features outside the first release (P21: messaging; certificates until A11 built them; instructor invitations, D6;
 * instructor reports and profile; platform settings).
 *
 * Refinement plan, Phase 3 (16 November 2026): those entries are left out of live menus instead of
 * shown dimmed, so no menu item leads nowhere. This replaces the dimmed-item signal chosen in task
 * 1-8. The design previews (lib/navigation.ts) still show them, marked unavailable.
 */

const off = (shell: ShellDefinition, labels: string[]): ShellDefinition => ({
  ...shell,
  navItems: shell.navItems.filter((item) => !labels.includes(item.label)),
})

/*
 * Redesign (25 December 2026, Figma page 12). "Courses" used to be the name of a different page in each area, so the
 * learner's list of courses to join is now "Find courses", and each area's first page is "Home" or "Overview".
 */
const LEARNER_LABEL: Record<string, string> = { Dashboard: 'Home', Courses: 'Find courses' }

export function learnerShell(): ShellDefinition {
  // A11 (0026, 23 November 2026): certificates are built, so the design's Certificates entry is live.
  const shell = off(getShellDefinition('learner', '/learn'), ['Messages'])
  const navItems = shell.navItems.map((item) =>
    item.label === 'Certificates'
      ? { label: 'Certificates', to: '/certificates', icon: 'award' as const }
      : { ...item, label: LEARNER_LABEL[item.label] ?? item.label },
  )
  return { ...shell, navItems, workspace: { ...shell.workspace, title: 'My learning', subtitle: 'AQS E-Learning' } }
}

export function instructorShell(orgSlug: string, orgName: string): ShellDefinition {
  const shell = off(getInstructorShell(orgSlug), ['Invitations', 'Messages', 'Reports', 'Profile'])
  // Phase 2: the Teaching Studio names itself first, then the organization it belongs to.
  return { ...shell, workspace: { title: 'Teaching Studio', subtitle: orgName, mark: workspaceInitials(orgName) } }
}

/**
 * The organization's workspace: training, people and the organization's own records in one menu. An Organization
 * Admin's teaching pages (P3) used to be a second workspace, reached through the switcher.
 */
export function orgAdminShell(orgSlug: string, orgName: string): ShellDefinition {
  const shell = getOrgAdminShell(orgSlug)
  const manage = `/o/${orgSlug}/manage`
  const teach = `/o/${orgSlug}/teach`
  return {
    ...shell,
    navItems: [
      { label: 'Overview', to: manage, exact: true, icon: 'layoutDashboard' },
      { label: 'Courses', to: `${teach}/courses`, icon: 'bookOpen', section: 'Training' },
      { label: 'Learner progress', to: `${teach}/learners`, icon: 'barChart' },
      { label: 'Certificates', to: `${manage}/certificates`, icon: 'award' },
      { label: 'Members', to: `${manage}/members`, icon: 'users', section: 'People' },
      // Task 4-6 (P4): the page also holds the organization's company email domains.
      { label: 'Invitations and domains', to: `${manage}/invitations`, icon: 'mail' },
      // Assignment 2.7: the page is read-only for most fields, so it is "details", not "settings".
      { label: 'Organization details', to: `${manage}/settings`, icon: 'building', section: 'Organization' },
    ],
    // Phase 2: the Organization Workspace is named after the organization, with its initials as a badge.
    workspace: { title: orgName, subtitle: 'Organization workspace', mark: workspaceInitials(orgName) },
  }
}

/** The Platform Admin console: seven pages in the order they are used, without section labels (Figma page 12). */
export function platformShell(): ShellDefinition {
  const navItems: ShellDefinition['navItems'] = [
    { label: 'Overview', to: '/admin', exact: true, icon: 'layoutDashboard' },
    { label: 'Organizations', to: '/admin/organizations', icon: 'building' },
    // WP3 (task 3-4): requests from the public form.
    { label: 'Workspace requests', to: '/admin/requests', icon: 'fileText' },
    { label: 'Courses', to: '/admin/courses', icon: 'bookOpen' },
    // CM2-3 (D39): the video review queue.
    { label: 'Video reviews', to: '/admin/video-reviews', icon: 'video' },
    { label: 'Reports', to: '/admin/reports', icon: 'barChart' },
    // Assignment 3.5: a lookup for one support case, not a list of users. The URL stays /admin/users.
    { label: 'Support lookup', to: '/admin/users', icon: 'search' },
  ]
  return { ...getPlatformAdminShell(), navItems }
}
