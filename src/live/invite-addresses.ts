/*
 * The addresses someone typed or pasted into "Invite people" (unit-tested in tests/unit/invite-addresses.test.mjs):
 * one on each line, or separated by commas, semicolons or spaces, also as an email program copies them
 * ("Ada Learner <ada@example.test>"). The database checks every address again.
 */

const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/

/** More than this at once is easy to do by mistake, and each one is sent separately. */
export const MOST_ADDRESSES = 50

export function readAddresses(text: string): { valid: string[]; invalid: string[] } {
  const parts = text
    // "Name <address>": keep only the address. A name in quotes may hold a comma.
    .replace(/"[^"\n]*"/g, ' ')
    .replace(/[^\n,;<>]*<([^<>]*)>/g, ' $1 ')
    .split(/[\s,;]+/)
    .filter(Boolean)
  const valid = new Set<string>()
  const invalid = new Set<string>()
  for (const part of parts) {
    if (EMAIL_PATTERN.test(part)) valid.add(part.toLowerCase())
    else invalid.add(part)
  }
  return { valid: [...valid], invalid: [...invalid] }
}
