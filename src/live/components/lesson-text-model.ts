/*
 * Phase 3 (Phase 1 audit E8): how stored lesson text is grouped for display. Lines starting with "• ", "- "
 * or "* " become list items, and lines numbered one after the other become a numbered list; a short first line
 * with more lines under it (not a sentence, not a "Label: value" line) becomes a heading. Every line is kept,
 * in order, and a numbered list keeps its own numbers.
 */
const BULLET = /^\s*[•▪◦*-]\s+/
const NUMBER = /^\s*(\d{1,3})\.\s+/

/** A short first line with more lines under it, not ending like a sentence, reads as a heading. */
export function isHeadingLine(line: string, hasMoreLines: boolean): boolean {
  const text = line.trim()
  return hasMoreLines && text.length > 0 && text.length <= 80 && !BULLET.test(text) && !NUMBER.test(text) && !text.includes(':') && !/[.;,!?…]$/.test(text)
}

type Part = { kind: 'heading' | 'text'; text: string } | { kind: 'list'; items: string[] } | { kind: 'steps'; start: number; items: string[] }

const numberOf = (line: string): number | null => {
  const match = NUMBER.exec(line)
  return match ? Number(match[1]) : null
}

/** Splits one paragraph block into a heading, text runs and lists, keeping every line in order. */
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
    const number = numberOf(line)
    if (number !== null) {
      const item = line.replace(NUMBER, '')
      const last = parts[parts.length - 1]
      if (last && last.kind === 'steps' && number === last.start + last.items.length) {
        last.items.push(item)
        return
      }
      // One numbered line on its own is text ("2026. A good year"), not a list.
      if (index + 1 < lines.length && numberOf(lines[index + 1]) === number + 1) {
        parts.push({ kind: 'steps', start: number, items: [item] })
        return
      }
    }
    const last = parts[parts.length - 1]
    if (last && last.kind === 'text') last.text = `${last.text}\n${line}`
    else parts.push({ kind: 'text', text: line })
  })
  return parts
}

