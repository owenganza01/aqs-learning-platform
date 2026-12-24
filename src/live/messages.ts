/*
 * UAT-D06 (audit of 24 December 2026): database messages reached people with internal decision codes
 * ("… (Q-07-3)", "(D39)", "(P5, L3)") and a lower-case first letter. They are tidied here; the codes stay
 * in the database text for support and logs. A code is a capital letter, then capitals, digits or
 * hyphens, ending in a digit, so "(YYYY-MM-DD)" and other words in brackets are kept.
 */
const DECISION_CODES = /\s*\((?:[A-Z][A-Z0-9-]*[0-9](?:\s*#\d+)?)(?:\s*,\s*[A-Z][A-Z0-9-]*[0-9](?:\s*#\d+)?)*\)/g

/** A message written for people: decision codes removed, spacing tidied, first letter a capital. */
export function tidyMessage(text: string): string {
  const tidy = text.replace(DECISION_CODES, '').replace(/\s+([.,;:!?])/g, '$1').replace(/\s{2,}/g, ' ').trim()
  return tidy.charAt(0).toUpperCase() + tidy.slice(1)
}
