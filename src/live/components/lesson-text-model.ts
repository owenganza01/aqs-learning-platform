/*
 * Phase 3 (Phase 1 audit E8): how stored lesson text is grouped for display. Lines starting with "• "
 * become list items; a short first line with more lines under it (not a sentence, not a "Label: value"
 * line) becomes a heading. Every line is kept, in order, exactly as stored.
 */
const BULLET = /^\s*[•▪◦]\s+/

/** A short first line with more lines under it, not ending like a sentence, reads as a heading. */
export function isHeadingLine(line: string, hasMoreLines: boolean): boolean {
  const text = line.trim()
  return hasMoreLines && text.length > 0 && text.length <= 80 && !BULLET.test(text) && !text.includes(':') && !/[.;,!?…]$/.test(text)
}

type Part = { kind: 'heading' | 'text'; text: string } | { kind: 'list'; items: string[] }

/** Splits one paragraph block into a heading, text runs and bullet lists, keeping every line in order. */
export function splitBlock(block: string): Part[] {
  const lines = block.split('\n').map((line) => line.replace(/\s+$/, '')).filter((line) => line.trim() !== '')
  const parts: Part[] = []
  lines.forEach((line, index) => {
    if (index === 0 && isHeadingLine(line, lines.length > 1)) {
      parts.push({ kind: 'heading', text: line.trim() })
      return
    }
    if (BULLET.test(line)) {
      const item = line.replace(BULLET, '')
      const last = parts[parts.length - 1]
      if (last && last.kind === 'list') last.items.push(item)
      else parts.push({ kind: 'list', items: [item] })
      return
    }
    const last = parts[parts.length - 1]
    if (last && last.kind === 'text') last.text = `${last.text}\n${line}`
    else parts.push({ kind: 'text', text: line })
  })
  return parts
}

