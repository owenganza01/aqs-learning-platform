import { useState } from 'react'
import { Button, ChoiceCards, TextArea, useConfirm } from '../../../../components/ui'
import { ReviewCard, ReviewSubmit } from '../../../components/Review/Review'
import { ActionFeedback } from '../../../components/States'
import { videoReview, type SubmissionDetail } from '../../../data/video'
import { useUnsavedChanges } from '../../../unsaved-context'
import { useAction } from '../../../useResource'
import { languageName } from './language'
import styles from './VideoReview.module.css'

type Choice = 'approved_for_publication' | 'changes_requested' | 'rejected'

const CHOICES: Array<{ value: Choice; label: string; text: string }> = [
  { value: 'approved_for_publication', label: 'Approve', text: 'It goes to the AQS YouTube channel, and is checked again before learners see it.' },
  { value: 'changes_requested', label: 'Ask for changes', text: 'The instructor sees your reason and sends a new version.' },
  { value: 'rejected', label: 'Reject', text: 'AQS won’t publish this video.' },
]

/** Step 1: may AQS publish this video? One choice, with only what that choice needs. */
export function ContentDecision({ detail, disabled, onChanged }: { detail: SubmissionDetail; disabled: boolean; onChanged: () => void }) {
  const s = detail.submission
  const { confirm, dialog } = useConfirm()
  const [choice, setChoice] = useState<Choice | null>(null)
  const [checklist, setChecklist] = useState(false)
  const [captionPlan, setCaptionPlan] = useState(false)
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const act = useAction(async (work: () => Promise<unknown>) => {
    await work()
    onChanged()
  })
  useUnsavedChanges(!act.busy && reason.trim() !== '')

  if (s.status === 'submitted') {
    return (
      <ReviewCard title="Step 1: content review" note="Start the review so the instructor and other admins see that someone is on it.">
        <ActionFeedback error={act.error} />
        <Button disabled={disabled} loading={act.busy} onClick={() => void act.run(() => videoReview.startReview(s.id))}>
          Start the review
        </Button>
      </ReviewCard>
    )
  }

  const approving = choice === 'approved_for_publication'
  const incomplete = approving ? !checklist || !captionPlan : !reason.trim()
  const submit = async () => {
    setTried(true)
    if (!choice || incomplete) return
    if (choice === 'rejected' && !(await confirm({ title: 'Reject this video?', message: 'The instructor sees your reason. They must submit a new video to continue.', confirmLabel: 'Reject video' }))) return
    await act.run(() => videoReview.decide(s.id, choice, reason))
  }

  return (
    <ReviewCard title="Step 1: content review" note="Watch the video first, then decide whether AQS may publish it.">
      {dialog}
      <ActionFeedback error={act.error} />
      <ChoiceCards
        legend="What do you decide?"
        options={CHOICES}
        value={choice}
        onChange={(next) => {
          setChoice(next)
          setTried(false)
        }}
        disabled={disabled || act.busy}
      />
      {choice ? (
        <form
          className={styles.form}
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          {approving ? (
            <fieldset className={styles.checks} disabled={disabled}>
              <legend className={styles.subTitle}>Confirm both</legend>
              <label className={styles.check}>
                <input type="checkbox" checked={checklist} onChange={(e) => setChecklist(e.target.checked)} />
                <span>What the instructor confirmed is true of the video</span>
              </label>
              <label className={styles.check}>
                <input type="checkbox" checked={captionPlan} onChange={(e) => setCaptionPlan(e.target.checked)} />
                <span>The captions planned suit the spoken language ({languageName(s.spokenLanguage)})</span>
              </label>
              {tried && incomplete ? (
                <p role="alert" className={styles.problem}>
                  Confirm both before you approve.
                </p>
              ) : null}
            </fieldset>
          ) : null}
          <TextArea
            id="content-reason"
            label={approving ? 'Note' : 'Reason'}
            optional={approving}
            hint="The instructor sees it."
            rows={3}
            maxLength={1000}
            value={reason}
            disabled={disabled}
            error={tried && !approving && !reason.trim() ? 'Write a reason for the instructor.' : undefined}
            onChange={(e) => setReason(e.target.value)}
          />
          <ReviewSubmit>
            <Button type="submit" needsConnection variant={choice === 'rejected' ? 'danger' : 'primary'} disabled={disabled} loading={act.busy}>
              {approving ? 'Approve the video' : choice === 'changes_requested' ? 'Send to the instructor' : 'Reject the video'}
            </Button>
          </ReviewSubmit>
        </form>
      ) : null}
    </ReviewCard>
  )
}
