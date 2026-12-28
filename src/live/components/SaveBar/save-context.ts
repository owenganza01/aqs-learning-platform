import { createContext, use, useEffect, useId, useLayoutEffect, useRef } from 'react'
import { useUnsavedChanges } from '../../unsaved-context'

/*
 * One save bar for one area of a page (Figma page 12, J1, J2, J4). Each form in the area says whether it holds
 * unsaved text and how to save it; the bar offers one "Save" and one "Discard" for all of them. Text is saved
 * only when the person asks. Leaving with unsaved text still asks first (unsaved-context.ts).
 */
export interface SaveEntry {
  /** The button's words when only this form has changes: "Save lesson". */
  label: string
  /** The confirmation: "Lesson saved." */
  done: string
  dirty: boolean
  /** Why it can't be saved yet, or null. */
  problem?: string | null
  save: () => Promise<void>
  discard: () => void
  /** Brings the form into view when it has a problem. */
  reveal?: () => void
}

export interface SaveRegistry {
  register: (id: string, entry: { current: SaveEntry }) => () => void
  report: (id: string, state: { label: string; dirty: boolean; problem: string | null }) => void
  /** The same function for every form of the area. True when nothing is left unsaved. */
  save: () => Promise<boolean>
}

export const SaveContext = createContext<SaveRegistry | null>(null)

/** Adds a form to the area's save bar. Returns `save`, for Enter in a field, and `release` (see unsaved-context). */
export function useSaveable(entry: SaveEntry, keptAcross?: string): { save: () => void; release: () => void } {
  const registry = use(SaveContext)
  const id = useId()
  const latest = useRef(entry)
  useLayoutEffect(() => {
    latest.current = entry
  })
  useLayoutEffect(() => registry?.register(id, latest), [registry, id])
  const { label, dirty, problem = null } = entry
  useEffect(() => {
    registry?.report(id, { label, dirty, problem })
  }, [registry, id, label, dirty, problem])
  const release = useUnsavedChanges(dirty, keptAcross, registry?.save)
  return { save: () => void registry?.save(), release }
}
