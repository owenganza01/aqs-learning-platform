/*
 * The database writes its refusals for people, but in its own style: a lower-case start and, on some,
 * a decision reference such as "(D39)" at the end, which means nothing on a page.
 */

/** The same words as a page shows them. A message that starts with a field name ("email_domain: …") keeps it as it is. */
export function refusalText(message: string): string {
  const text = message.trim().replace(/\s*\([A-Z]\d+\)$/, '')
  return /^[a-z]+(_[a-z]+)*:|^[a-z]+_/.test(text) ? text : `${text.charAt(0).toUpperCase()}${text.slice(1)}`
}
