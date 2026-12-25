import { useId, useState } from 'react'
import { Button } from '../../../components/ui'
import type { SelfCheck as SelfCheckData } from '../self-check-model'
import styles from './SelfCheck.module.css'

/* Knowledge check in a reading lesson (Figma page 12, screen G): each suggested answer opens on request. */
export function SelfCheck({ check, className }: { check: SelfCheckData; className?: string }) {
  return (
    <div className={className}>
      <p className={styles.intro}>{check.intro || 'Not marked. Answer in your own words, then compare with the suggested answer.'}</p>
      <ol className={styles.list}>
        {check.questions.map((item, index) => (
          <Question key={index} number={index + 1} total={check.questions.length} {...item} />
        ))}
      </ol>
    </div>
  )
}

function Question({ number, total, question, answer }: { number: number; total: number; question: string; answer: string }) {
  const [open, setOpen] = useState(false)
  const answerId = useId()
  return (
    <li className={styles.item}>
      <p className={styles.count}>
        Question {number} of {total}
      </p>
      <p className={styles.question}>{question}</p>
      <div id={answerId} aria-live="polite">
        {open ? (
          <div className={styles.answer}>
            <p className={styles.answerLabel}>Suggested answer</p>
            <p className={styles.answerText}>{answer}</p>
          </div>
        ) : null}
      </div>
      <Button size="sm" variant="secondary" aria-expanded={open} aria-controls={answerId} onClick={() => setOpen((value) => !value)}>
        {open ? 'Hide answer' : 'Show suggested answer'}
        <span className="visually-hidden"> to question {number}</span>
      </Button>
    </li>
  )
}
