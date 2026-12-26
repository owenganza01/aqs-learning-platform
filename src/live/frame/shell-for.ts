import type { ShellDefinition } from '../../lib/navigation'
import { instructorShell, learnerShell, orgAdminShell, platformShell } from '../navigation'
import { membershipFor, type Me } from '../session-context'

/*
 * Which menu belongs to an address. Null means the page has no workspace frame: public pages, sign-in, the
 * lesson and quiz pages (which have their own focused layout), and pages this person may not open (the route
 * guard shows its notice there). It decides what to show only; the database checks access (D21).
 */
const LEARNER = /^\/(learn|my-courses|catalog|profile|certificates(\/[^/]+)?|courses\/[^/]+)$/
const PREVIEW = /^\/(admin|o\/[^/]+\/teach)\/courses\/[^/]+\/preview(\/|$)/

/** The course workspace and the certificate designer use the whole width; the menu folds away behind its button. */
const WIDE = /^\/((admin|o\/[^/]+\/teach)\/courses|o\/[^/]+\/manage\/certificates)\/[^/]+\/?$/

export const isWide = (pathname: string) => WIDE.test(pathname)

export function shellFor(me: Me, pathname: string): ShellDefinition | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (me.status !== 'active' || PREVIEW.test(path)) return null
  if (LEARNER.test(path)) return learnerShell()
  if (path === '/admin' || path.startsWith('/admin/')) return me.isPlatformAdmin ? platformShell() : null
  const org = /^\/o\/([^/]+)\/(teach|manage)(\/|$)/.exec(path)
  const membership = org ? membershipFor(me, org[1]) : null
  if (!org || !membership) return null
  if (membership.roles.includes('org_admin')) return orgAdminShell(membership.org.slug, membership.org.name)
  return org[2] === 'teach' && membership.roles.includes('instructor')
    ? instructorShell(membership.org.slug, membership.org.name)
    : null
}
