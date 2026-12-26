/*
 * WP-4: saving a question takes several calls. When one fails part-way, the next save must neither
 * add an option twice nor delete one that is already gone. So a retry first reads what the database
 * holds and uses resumeOptions() to work out which options are already there.
 */
export type OptionDraft = { id: string | null; label: string; isCorrect: boolean }

/** What earlier attempts at this save did. One per question on the page; cleared when a save succeeds. */
export type SaveProgress = { unfinished: boolean; original: Set<string>; added: Set<string> }

export const newProgress = (): SaveProgress => ({ unfinished: false, original: new Set(), added: new Set() })

/**
 * `drafts` with the IDs of options that were added before the failure, and the IDs still to delete.
 * An option nobody here added or saw is a colleague's (or one whose answer was lost and whose text was
 * then changed): it is left alone and appears after the save.
 */
export function resumeOptions(
  drafts: OptionDraft[],
  current: Array<{ id: string; label: string }>,
  { original, added }: Pick<SaveProgress, 'original' | 'added'>,
): { options: OptionDraft[]; remove: string[] } {
  const present = new Set(current.map((o) => o.id))
  // An option that is gone from the database but still in the form is added again.
  const options = drafts.map((o) => (o.id && !present.has(o.id) ? { ...o, id: null } : { ...o }))
  const used = new Set(options.map((o) => o.id))
  const claim = (option: OptionDraft, found: { id: string } | undefined) => {
    if (!found) return
    option.id = found.id
    used.add(found.id)
  }
  // The database trims labels, so compare them trimmed.
  for (const option of options) {
    if (!option.id) claim(option, current.find((o) => !used.has(o.id) && !original.has(o.id) && o.label === option.label.trim()))
  }
  // Text changed since the failure: reuse an option this page added, so it is renamed in its place.
  for (const option of options) {
    if (!option.id) claim(option, current.find((o) => !used.has(o.id) && added.has(o.id)))
  }
  return { options, remove: current.filter((o) => !used.has(o.id) && (original.has(o.id) || added.has(o.id))).map((o) => o.id) }
}
