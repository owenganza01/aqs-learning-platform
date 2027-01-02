import { createContext, useContext, useEffect, useId } from 'react'

/*
 * Unsaved work (WP-1). A form reports whether it holds text that is not saved; <UnsavedChanges>
 * (components/UnsavedChanges.tsx) asks before anything discards it. Nothing is stored: this only
 * protects what is on the screen.
 */

export type UnsavedRegistry = {
  report: (id: string, dirty: boolean, keptAcross?: string, save?: SaveUnsaved) => void
}

/** Saves everything unsaved in a form's area; false when something could not be saved. */
export type SaveUnsaved = () => Promise<boolean>

export const UnsavedContext = createContext<UnsavedRegistry | null>(null)

/**
 * Report this form's unsaved state. Returns `release`, for when the item being edited has been deleted.
 * `keptAcross` names an address parameter whose change leaves this form on screen, so it needs no question:
 * the outline of a course stays while the open lesson changes. '*' is for a form that stays whatever changes in the
 * address of this page, such as one above a list with its search and filters there. `save` lets the question offer to save first;
 * forms with one save bar pass the same function, and it runs once.
 */
export function useUnsavedChanges(dirty: boolean, keptAcross?: string, save?: SaveUnsaved): () => void {
  const registry = useContext(UnsavedContext)
  const id = useId()
  useEffect(() => {
    registry?.report(id, dirty, keptAcross, save)
    return () => registry?.report(id, false)
  }, [registry, id, dirty, keptAcross, save])
  return () => registry?.report(id, false)
}

/*
 * Signing out does not depend on a navigation, so the shell asks here first. One editor page is on
 * screen at a time; without one there is nothing to lose.
 */
let ask: (() => Promise<boolean>) | null = null

export function setLeaveQuestion(next: (() => Promise<boolean>) | null) {
  ask = next
}

export function mayLeave(): Promise<boolean> {
  return ask ? ask() : Promise.resolve(true)
}

/*
 * Starting a file download by address makes the browser announce that the page is closing, although
 * it stays open. The page-closing warning is skipped for that moment only.
 */
let downloading = false

export function startDownload(url: string) {
  downloading = true
  window.setTimeout(() => {
    downloading = false
  }, 1000)
  window.location.assign(url)
}

export const isStartingDownload = () => downloading
