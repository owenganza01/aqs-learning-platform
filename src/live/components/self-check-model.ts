/*
 * A knowledge check is stored as plain lesson text: numbered questions, a line "Suggested answers", then
 * the same numbers with their answers. Shown as written, every answer is on the page below its question.
 * This reads the two lists so each answer can wait until the learner asks for it. The words are never
 * changed; text that does not match the pattern exactly is shown as ordinary lesson text.
 */
export interface SelfCheck {
  /** Text before the first question, unless it only says that the answers are at the end of the page. */
  intro: string
  questions: Array<{ question: string; answer: string }>
}

const ANSWERS = /^\s*Suggested answers\s*$/im
const POINTS_DOWN = /suggested answers at the end of this page/i

/** The items of a "1. … 2. …" list that starts at 1 and misses no number; anything before it is `before`. */
function numbered(text: string): { before: string; items: string[] } | null {
  const items: string[] = []
  const before: string[] = []
  for (const line of text.split('\n')) {
    const match = /^(\d+)\.\s+(.*)$/.exec(line)
    if (match && Number(match[1]) === items.length + 1) items.push(match[2])
    else if (items.length > 0) items[items.length - 1] += `\n${line}`
    else before.push(line)
  }
  return items.length > 0 ? { before: before.join('\n').trim(), items: items.map((item) => item.trim()) } : null
}

export function selfCheckFrom(body: string): SelfCheck | null {
  const heading = ANSWERS.exec(body)
  if (!heading) return null
  const questions = numbered(body.slice(0, heading.index))
  const answers = numbered(body.slice(heading.index + heading[0].length))
  if (!questions || !answers || answers.before || questions.items.length !== answers.items.length) return null
  if (answers.items.some((answer) => !answer)) return null
  return {
    intro: POINTS_DOWN.test(questions.before) ? '' : questions.before,
    questions: questions.items.map((question, index) => ({ question, answer: answers.items[index] })),
  }
}
