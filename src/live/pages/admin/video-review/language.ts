/** Phase 3 (W42): a language name instead of its code ("en" is "English"); the code if the browser has no name. */
export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}
