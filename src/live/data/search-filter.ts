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

/** "emails" to "email". Words such as "class", "status" and "analysis" are not plurals. */
const singular = (word: string): string => (word.length >= 4 && /[^siu]s$/i.test(word) ? word.slice(0, -1) : word)

/**
 * The words to look for, each on its own, so their order does not matter: "cyber awareness" finds "Cybersecurity
 * Awareness". Punctuation around a word is dropped ("health, safety?"), and so is a plural "s": "email" is found inside
 * "emails" too, but not the other way round. Eight words are enough for a course and keep a pasted paragraph from
 * becoming a very long request.
 */
export function searchWords(text: string): string[] {
  const typed = text.trim().split(/\s+/).filter(Boolean)
  const words = typed.map((word) => word.replace(/^["'“”‘’(),;:.!?]+|["'“”‘’(),;:.!?]+$/g, '')).filter(Boolean).map(singular)
  const different = words.filter((word, i) => words.findIndex((other) => other.toLowerCase() === word.toLowerCase()) === i)
  // Only punctuation was typed: look for that, rather than showing every course as a match.
  return (different.length > 0 ? different : typed).slice(0, 8)
}

/** Words that are in almost every text, so they say nothing about which course is closest. */
const SMALL_WORDS = new Set(['a', 'about', 'an', 'and', 'are', 'at', 'be', 'by', 'course', 'do', 'for', 'from', 'how', 'i', 'in', 'is', 'it', 'learn', 'me', 'my', 'of', 'on', 'or', 'our', 'that', 'the', 'this', 'to', 'we', 'what', 'with', 'you', 'your'])

/** The words worth looking for one by one, when no course has all of them. */
export function tellingWords(words: string[]): string[] {
  return words.filter((word) => !SMALL_WORDS.has(word.toLowerCase()))
}

/** Most of the words first. Items with equally many keep their order. */
export function closestFirst<T>(items: T[], textOf: (item: T) => string, words: string[]): T[] {
  const found = (item: T) => {
    const text = textOf(item).toLowerCase()
    return words.filter((word) => text.includes(word.toLowerCase())).length
  }
  return items
    .map((item) => ({ item, count: found(item) }))
    .sort((a, b) => b.count - a.count)
    .map(({ item }) => item)
}
