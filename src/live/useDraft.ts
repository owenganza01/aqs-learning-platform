import { useState } from 'react'

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Form values that survive a reload of the page's data (WP-1). `server` is what the database last
 * returned. When it changes, each field the person has not touched shows the new value and each edited
 * field keeps their text, so saving never puts back an old value they did not type. `markSaved` records what was just saved, so it no longer counts as unsaved even if
 * the reload after the save fails. `opened` is the saved version each edited field was started from: once it differs from `base`,
 * someone else saved a newer one (issue 84). Values must be plain data.
 */
export function useDraft<T extends object>(server: T) {
  const [seen, setSeen] = useState(server)
  const [base, setBase] = useState(server)
  const [draft, setDraft] = useState(server)
  const [opened, setOpened] = useState(server)

  if (!same(seen, server)) {
    setSeen(server)
    setBase(server)
    const next = { ...server }
    const from = { ...server }
    for (const key of Object.keys(server) as Array<keyof T>) {
      if (same(draft[key], base[key])) continue
      next[key] = draft[key]
      if (!same(draft[key], server[key])) from[key] = opened[key]
    }
    setDraft(next)
    setOpened(from)
  }

  return {
    draft,
    base,
    opened,
    dirty: !same(draft, base),
    edit: (changes: Partial<T>) => setDraft((current) => ({ ...current, ...changes })),
    /** Gives up what was typed and shows the saved values again. */
    discard: () => {
      setDraft(base)
      setOpened(base)
    },
    markSaved: (values: Partial<T>) => {
      setBase((current) => ({ ...current, ...values }))
      setOpened((current) => ({ ...current, ...values }))
    },
    /** A newer saved version, read before the page's own refresh. */
    found: (values: Partial<T>) => setBase((current) => ({ ...current, ...values })),
    /** The person knows the newer version and replaces it. */
    replaces: (values: Partial<T>) => setOpened((current) => ({ ...current, ...values })),
  }
}
