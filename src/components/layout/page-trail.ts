import { createContext } from 'react'

export type Crumb = { label: string; to?: string }

/**
 * Where a page's own breadcrumb goes. The shell shows it in its header on desktop, the same place as
 * every other page's; `inHeader` is false below 1024 px, where the header has no breadcrumb and the
 * page shows it above its title instead. Null outside the shell.
 */
export type PageTrailSlot = { inHeader: boolean; setTrail: (trail: Crumb[] | null) => void }

export const PageTrailContext = createContext<PageTrailSlot | null>(null)
