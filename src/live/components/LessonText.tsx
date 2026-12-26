import { Fragment, type ReactNode } from 'react'
import { SelfCheck } from './SelfCheck/SelfCheck'
import { splitBlock } from './lesson-text-model'
import { selfCheckFrom } from './self-check-model'

/*
 * Lesson text is stored as plain text (no HTML is ever rendered from the database). Blank lines
 * separate paragraphs; https:// and http:// addresses become links that open in a new tab.
 *
 * Phase 3 (Phase 1 audit E8): the approved courses write lists as lines starting with "• " and
 * section titles as a short line directly above their text ("Who this course is for", "Apply it").
 * Those are shown as real lists and headings. The text itself is never changed: every line is
 * rendered, in order, exactly as stored. A knowledge check shows each suggested answer on request.
 */
const URL_PATTERN = /(https?:\/\/[^\s<>"')]+)/g

function withLinks(text: string): ReactNode[] {
  return text.split(URL_PATTERN).map((part, index) => {
    if (index % 2 === 0) return part
    // The full stop of the sentence is not part of the address.
    const address = part.replace(/[.,;:!?]+$/, '')
    return (
      <Fragment key={index}>
        <a href={address} target="_blank" rel="noopener noreferrer">
          {address}
        </a>
        {part.slice(address.length)}
      </Fragment>
    )
  })
}

export function LessonText({ body, className }: { body: string; className?: string }) {
  const check = selfCheckFrom(body)
  if (check) return <SelfCheck key={body} check={check} className={className} />
  const blocks = body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  if (blocks.length === 0) return null
  return (
    <div className={className}>
      {blocks.map((block, blockIndex) =>
        splitBlock(block).map((part, partIndex) => {
          const key = `${blockIndex}-${partIndex}`
          if (part.kind === 'heading') return <h3 key={key}>{withLinks(part.text)}</h3>
          if (part.kind === 'list')
            return (
              <ul key={key}>
                {part.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{withLinks(item)}</li>
                ))}
              </ul>
            )
          if (part.kind === 'steps')
            return (
              <ol key={key} start={part.start}>
                {part.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{withLinks(item)}</li>
                ))}
              </ol>
            )
          return (
            <p key={key} style={{ whiteSpace: 'pre-line' }}>
              {withLinks(part.text)}
            </p>
          )
        }),
      )}
    </div>
  )
}
