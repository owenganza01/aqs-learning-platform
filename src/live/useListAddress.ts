import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigationType, useSearchParams } from 'react-router'

/** Marks a change of the address made here, so that `text` is left alone while someone is typing. */
const OWN = 'list'

/**
 * What a person chose in a list, kept in the address: going back to the list or reloading it shows the same rows.
 * `text` is what is in the search box; `term` (q) follows 300 ms after typing stops. `change` sets several names in one
 * call, because a second call in the same event would undo the first; an empty value leaves the name out.
 * Never for a list that searches people: names and email addresses must not reach the address.
 */
export function useListAddress() {
  const [params, setParams] = useSearchParams()
  const { key, pathname, search, state } = useLocation()
  const own = useNavigationType() === 'REPLACE' && state === OWN
  const term = (params.get('q') ?? '').trim()
  const asked = Number(params.get('page'))
  const page = Number.isSafeInteger(asked) && asked >= 1 ? asked : 1

  const [text, setText] = useState(term)
  // Any other route to an address (a menu link, Back) brings its own search with it.
  const [seen, setSeen] = useState(key)
  if (key !== seen) {
    setSeen(key)
    if (!own) setText(term)
  }

  const change = useCallback(
    (changes: Record<string, string>) => {
      const next = new URLSearchParams(params)
      for (const [name, value] of Object.entries(changes)) {
        if (value) next.set(name, value)
        else next.delete(name)
      }
      // At once: by default the router waits, and a chosen filter would first show its old value again.
      setParams(next, { replace: true, state: OWN, flushSync: true })
    },
    [params, setParams],
  )

  useEffect(() => {
    if (text.trim() === term) return
    const timer = setTimeout(() => {
      // Another address is on its way to the page: it decides, and this runs again if the text is still wanted.
      if (window.location.pathname + window.location.search === pathname + search) change({ q: text.trim(), page: '' })
    }, 300)
    return () => clearTimeout(timer)
  }, [text, term, change, pathname, search])

  return { params, term, page, text, setText, change }
}
