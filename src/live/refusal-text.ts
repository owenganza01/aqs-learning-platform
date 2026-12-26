/*
 * The database writes its refusals for people, but in its own style: a lower-case start and, on some,
 * decision references such as "(D39)", "(Q-07-3)" or "(P5, L3)", which mean nothing on a page.
 * UAT-D06 (audit of 24 December 2026): every such reference is left out, wherever it stands. A reference
 * is a capital letter, then capitals, digits or hyphens, ending in a digit (optionally "#13"), so words
 * in brackets such as "(too large)" or "(YYYY-MM-DD)" stay. The database text keeps them for support.
 */
const REFERENCE = String.raw`[A-Z][A-Z0-9-]*[0-9](?:\s*#\d+)?`
const REFERENCES = new RegExp(String.raw`\s*\(${REFERENCE}(?:\s*,\s*${REFERENCE})*\)`, 'g')

/** The same words as a page shows them. A message that starts with a field name ("email_domain: …") keeps its start as it is. */
export function refusalText(message: string): string {
  const text = message.trim().replace(REFERENCES, '').replace(/\s+([.,;:!?])/g, '$1').replace(/\s{2,}/g, ' ').trim()
  return /^[a-z]+(_[a-z]+)*:|^[a-z]+_/.test(text) ? text : `${text.charAt(0).toUpperCase()}${text.slice(1)}`
}
