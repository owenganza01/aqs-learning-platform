/**
 * Building blocks for a search that the database runs (PostgREST filters). Pure, so the Node unit tests run it.
 */

/** Escape LIKE wildcards so a search for "100%" or "a_b" matches those characters literally. */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
}

/**
 * "The words are in any of these columns", for an `or=(…)` filter. Commas, brackets and dots separate conditions
 * there, so the pattern goes in double quotes, where only `"` and `\` need escaping.
 */
export function anyOfContains(columns: string[], term: string): string {
  const value = `"${likePattern(term).replace(/[\\"]/g, (c) => `\\${c}`)}"`
  return columns.map((column) => `${column}.ilike.${value}`).join(',')
}

/**
 * The words to look for, each on its own, so their order does not matter: "cyber awareness" finds "Cybersecurity
 * Awareness". Punctuation around a word is dropped ("health, safety?"). Eight words are enough for a course and keep a
 * pasted paragraph from becoming a very long request.
 */
export function searchWords(text: string): string[] {
  const typed = text.trim().split(/\s+/).filter(Boolean)
  const words = typed.map((word) => word.replace(/^["'“”‘’(),;:.!?]+|["'“”‘’(),;:.!?]+$/g, '')).filter(Boolean)
  const different = words.filter((word, i) => words.findIndex((other) => other.toLowerCase() === word.toLowerCase()) === i)
  // Only punctuation was typed: look for that, rather than showing every course as a match.
  return (different.length > 0 ? different : typed).slice(0, 8)
}
