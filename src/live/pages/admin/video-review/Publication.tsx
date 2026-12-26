import { useState, type ReactNode } from 'react'
import { Banner, Button, Icon, TextArea, TextField } from '../../../../components/ui'
import { formatDateTime } from '../../../../lib/format-date'
import { countOf } from '../../../../lib/plural'
import { ReviewCard, ReviewSubmit } from '../../../components/Review/Review'
import { ActionFeedback } from '../../../components/States'
import { reviewMediaUrl, videoReview, type SubmissionDetail, type TechnicalCheck, type UploadStatus } from '../../../data/video'
import { useUnsavedChanges } from '../../../unsaved-context'
import { useAction, type Resource } from '../../../useResource'
import { CONFIRMATION_LABELS, confirmationKeys, confirmationsComplete, youtubeIdFrom, type ConfirmationKey, type Confirmations } from '../../../video-captions'
import { transferText } from '../../teach/video-status'
import { languageName } from './language'
import styles from './VideoReview.module.css'

const OUTCOME: Record<TechnicalCheck['outcome'], string> = {
  found: 'Found on YouTube',
  not_found: 'YouTube did not find this video',
  not_embeddable: 'Embedding seems to be off',
  error: 'The check could not be completed',
}

/** Short names for the notes, so each field can be told apart. */
const NOTE: Record<ConfirmationKey, string> = {
  aqs_channel: 'channel',
  visibility_unlisted: 'visibility',
  embedding_allowed: 'embedding',
  audience_set: 'audience',
  captions_published: 'captions',
  non_sensitive: 'nothing sensitive',
  uploaded_from_master: 'the file you uploaded',
}

type Props = { detail: SubmissionDetail; transfer: Resource<UploadStatus | null>; disabled: boolean; onChanged: () => void }

/** Steps 2 and 3 of an approved video; or, for a published one, a way to replace its YouTube video. */
export function Publication(props: Props) {
  const published = props.detail.submission.status === 'published'
  const [replacing, setReplacing] = useState(false)
  if (published && !replacing) {
    return (
      <ReviewCard title="In the lesson" note="Learners see this video. If its YouTube copy is lost or broken, you can replace it with a new upload of the same file.">
        <Button variant="secondary" disabled={props.disabled} onClick={() => setReplacing(true)}>
          Replace the YouTube video
        </Button>
      </ReviewCard>
    )
  }
  return <PublicationForm {...props} replacing={published} onCancel={published ? () => setReplacing(false) : undefined} />
}

function PublicationForm({ detail, transfer, disabled, replacing, onCancel, onChanged }: Props & { replacing: boolean; onCancel?: () => void }) {
  const s = detail.submission
  const auto = !replacing && transfer.state === 'ready' ? transfer.data : null
  const [typed, setTyped] = useState<string | null>(null)
  const [check, setCheck] = useState<TechnicalCheck | null>(null)
  const [values, setValues] = useState<Confirmations>({})
  const [reason, setReason] = useState('')
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const act = useAction(async (work: () => Promise<unknown>) => {
    setSaved(null)
    await work()
  })
  // The transfer already knows the video, so its link is filled in.
  const link = typed ?? (auto?.state === 'upload_ready' ? (auto.youtubeId ?? '') : '')
  const youtubeId = youtubeIdFrom(link)
  useUnsavedChanges(!act.busy && saved === null && (reason.trim() !== '' || Object.values(values).some((v) => v.note.trim() !== '')))

  const blocking = detail.lookupMode === 'blocking'
  const current = check !== null && check.youtubeId === youtubeId ? check : null
  const checkOk = current !== null && (!blocking || (current.outcome === 'found' && current.channelMatch !== false))
  const keys = confirmationKeys(replacing)
  const left = keys.filter((k) => !(values[k]?.confirmed && values[k]?.note.trim())).length
  const missing = [
    replacing && downloadUrl === null ? 'the file downloaded' : null,
    !youtubeId ? 'the YouTube link' : !checkOk ? 'a passed check' : null,
    left > 0 ? `${countOf(left, 'confirmation')} with a note` : null,
    replacing && !reason.trim() ? 'a reason' : null,
  ].filter((m): m is string => m !== null)
  const ready = missing.length === 0 && confirmationsComplete(values, replacing)
  const set = (key: ConfirmationKey, change: Partial<{ confirmed: boolean; note: string }>) => setValues((v) => ({ ...v, [key]: { confirmed: v[key]?.confirmed === true, note: v[key]?.note ?? '', ...change } }))
  const onYouTube = auto === null ? youtubeId !== null : auto.state === 'upload_ready'

  return (
    <ReviewCard title={replacing ? 'Replace the YouTube video' : 'Steps 2 and 3: YouTube'} note={replacing ? 'Upload the same file again, then check it. Learners see the new video as soon as you replace it.' : undefined}>
      <ol className={styles.steps}>
        {replacing ? null : <Step state="done">Content approved</Step>}
        <Step state={onYouTube ? 'done' : 'now'}>On YouTube, unlisted</Step>
        <Step state={ready ? 'done' : onYouTube ? 'now' : 'later'}>{replacing ? 'Checked, then replaced' : 'Checked, then added to the lesson'}</Step>
      </ol>

      {auto ? <Transfer transfer={auto} disabled={disabled} onRetried={transfer.reload} /> : null}
      {auto ? null : (
        <div className={styles.byHand}>
          <h3 className={styles.subTitle}>Put it on YouTube</h3>
          <ol>
            <li>
              {downloadUrl ? (
                <a href={downloadUrl} download={s.fileName}>
                  Save the video file
                </a>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={disabled}
                  onClick={() =>
                    void act.run(async () => {
                      // The database records the download; replacing a published video needs it.
                      setDownloadUrl((await reviewMediaUrl('submission', s.id, true)).url)
                    })
                  }
                >
                  Get the download link
                </Button>
              )}
            </li>
            <li>In YouTube Studio, signed in to the AQS channel, upload it. Set it to Unlisted, turn on “Allow embedding” and choose the audience.</li>
            <li>Publish captions in {languageName(s.spokenLanguage)} and read them through, or upload the instructor’s caption file and check parts of it.</li>
          </ol>
        </div>
      )}

      <div className={styles.link}>
        <TextField
          id="youtube-link"
          label="YouTube link"
          value={link}
          disabled={disabled}
          error={link && !youtubeId ? 'Paste a YouTube link, or the video’s 11-character ID.' : undefined}
          onChange={(e) => setTyped(e.target.value)}
        />
        <Button variant="secondary" disabled={disabled || !youtubeId} loading={act.busy} onClick={() => void act.run(async () => setCheck(await videoReview.check(s.id, youtubeId as string)))}>
          Check the link
        </Button>
      </div>
      <div role="status">
        {current ? (
          <div className={styles.result} data-ok={checkOk || undefined}>
            <strong>
              {OUTCOME[current.outcome]}
              {current.outcome === 'found' ? (current.channelMatch === true ? ', on the AQS channel' : current.channelMatch === false ? ', on a different channel' : ', channel not reported') : ''}.
            </strong>
            {checkOk ? null : <span>This video can’t be {replacing ? 'used' : 'added to the lesson'} yet.</span>}
            <span className={styles.quiet}>
              {current.authorName ? `Channel: ${current.authorName}. ` : ''}Checked {formatDateTime(current.checkedAt)}
              {blocking ? '; good for 10 minutes' : ''}. This check can’t tell Unlisted from Public, so confirm it yourself below.
            </span>
          </div>
        ) : null}
      </div>

      <fieldset className={styles.checks} disabled={disabled}>
        <legend className={styles.subTitle}>Confirm in YouTube Studio</legend>
        {keys.map((key) => (
          <div key={key} className={styles.confirmation}>
            <label className={styles.check}>
              <input type="checkbox" checked={values[key]?.confirmed === true} onChange={(e) => set(key, { confirmed: e.target.checked })} />
              <span>{CONFIRMATION_LABELS[key]}</span>
            </label>
            {values[key]?.confirmed ? <TextField id={`note-${key}`} label={`Note: ${NOTE[key]}`} maxLength={1000} value={values[key]?.note ?? ''} onChange={(e) => set(key, { note: e.target.value })} /> : null}
          </div>
        ))}
      </fieldset>

      {replacing ? <TextArea id="replace-reason" label="Why it is replaced" rows={2} maxLength={1000} value={reason} disabled={disabled} onChange={(e) => setReason(e.target.value)} /> : null}
      <ActionFeedback error={act.error} success={saved} />
      <ReviewSubmit>
        <Button
          needsConnection
          disabled={disabled || !ready}
          loading={act.busy}
          onClick={() =>
            void act.run(async () => {
              if (replacing) await videoReview.reattach(detail.lesson.id, youtubeId as string, values, s.spokenLanguage, reason)
              else await videoReview.attach(s.id, youtubeId as string, values, s.spokenLanguage)
              setSaved(replacing ? 'The new YouTube video is in the published lesson.' : 'The video is in the lesson.')
              onChanged()
            })
          }
        >
          {replacing ? 'Replace the video' : 'Add to the lesson'}
        </Button>
        {ready || disabled ? null : <p className={styles.quiet}>Still needed: {missing.join(', ')}.</p>}
        {onCancel ? (
          <Button variant="text" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </ReviewSubmit>
    </ReviewCard>
  )
}

const STATE = { done: 'Done', now: 'Now', later: 'Later' } as const

function Step({ state, children }: { state: keyof typeof STATE; children: ReactNode }) {
  return (
    <li data-state={state}>
      <span className={styles.mark} aria-hidden="true">
        {state === 'done' ? <Icon name="check" size={14} /> : null}
      </span>
      <span>{children}</span>
      <span className="visually-hidden"> ({STATE[state]})</span>
    </li>
  )
}

/** An R2 submission is sent to the AQS channel by itself (0032); a failed transfer can be tried again while the file is kept. */
function Transfer({ transfer, disabled, onRetried }: { transfer: UploadStatus; disabled: boolean; onRetried: () => void }) {
  const text = transferText(transfer)
  const retry = useAction(async () => {
    await videoReview.retryYouTube(transfer.submissionId)
    onRetried()
  })
  return (
    <>
      {text ? <Banner tone={text.tone}>{transfer.state === 'upload_ready' ? 'On the AQS channel as Unlisted, and processed. Check the video, its captions and its audience in YouTube Studio.' : text.text}</Banner> : null}
      <ActionFeedback error={retry.error} />
      {transfer.state === 'upload_failed' ? (
        <Button variant="secondary" size="sm" disabled={disabled} loading={retry.busy} onClick={() => void retry.run()}>
          Try the YouTube transfer again
        </Button>
      ) : null}
    </>
  )
}
