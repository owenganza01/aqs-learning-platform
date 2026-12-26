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
