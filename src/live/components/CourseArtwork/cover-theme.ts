/*
 * Retired 24 December 2026: course covers no longer use this. Direction A takes the cover colour from the
 * course category (course-cover.ts), never from the title. Kept only because its unit test predates the
 * change; nothing in the app imports it.
 */
export type CoverTheme = 'ink' | 'sage' | 'clay' | 'amber'
const THEMES: CoverTheme[] = ['ink', 'sage', 'clay', 'amber']

/** Stable theme for a title (the same course always looks the same). */
export function coverTheme(title: string): CoverTheme {
  let h = 0
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return THEMES[h % THEMES.length]
}
