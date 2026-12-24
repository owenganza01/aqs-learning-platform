import { useState } from 'react'

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Form values that survive a reload of the page's data (WP-1). `server` is what the database last
 * returned. When it changes, an untouched form shows the new values and an edited form keeps the
 * person's text. `markSaved` records what was just saved, so it no longer counts as unsaved even if
 * the reload after the save fails. Values must be plain data.
 */
export function useDraft<T extends object>(server: T) {
  const [seen, setSeen] = useState(server)
  const [base, setBase] = useState(server)
  const [draft, setDraft] = useState(server)

  if (!same(seen, server)) {
    setSeen(server)
    setBase(server)
    if (same(draft, base)) setDraft(server)
  }

  return {
    draft,
    base,
    dirty: !same(draft, base),
    edit: (changes: Partial<T>) => setDraft((current) => ({ ...current, ...changes })),
    markSaved: (values: Partial<T>) => setBase((current) => ({ ...current, ...values })),
  }
}
