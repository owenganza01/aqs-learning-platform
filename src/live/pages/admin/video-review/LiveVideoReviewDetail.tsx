import { useState } from 'react'
import { useParams } from 'react-router'
import { PageHeader } from '../../../../components/layout/PageHeader'
import { PageTrail } from '../../../../components/layout/PageTrail'
import { Badge, Banner, Button, Icon } from '../../../../components/ui'
import { cx } from '../../../../lib/cx'
import { formatDate } from '../../../../lib/format-date'
import { LiveShell } from '../../../components/LiveShell'
import { Fact, Facts, ReviewCard, ReviewLayout } from '../../../components/Review/Review'
import { ActionFeedback, Loaded } from '../../../components/States'
import { UnsavedChanges } from '../../../components/UnsavedChanges'
import { youtubeWatchUrl } from '../../../components/VideoPlayer/player-model'
import { r2PreviewUrl } from '../../../data/r2-upload'
import { reviewMediaUrl, submissionDetail, uploadStatus, type SubmissionDetail, type UploadStatus } from '../../../data/video'
import { formatBytes } from '../../../learner-model'
import { platformShell } from '../../../navigation'
import { useSession } from '../../../session-context'
import { useAction, useResource } from '../../../useResource'
import { REQUIREMENT_KEYS, REQUIREMENT_LABELS } from '../../../video-captions'
import { SUBMISSION_STATUS } from '../../teach/video-status'
import { ContentDecision } from './ContentDecision'
import { languageName } from './language'
import { Publication } from './Publication'
import styles from './VideoReview.module.css'

/*
 * One video submission at /admin/video-reviews/:submissionId (CM2-3, D39; Platform Admins, public courses only).
 * Redesign, 26 December 2026 (Figma page 12, K10): the video and what the instructor sent stay on the left while the
 * reviewer decides on the right. The right side is one step at a time:
 *   1 content review: watch it, then approve, ask for changes or reject, with a reason the instructor sees;
 *   2 on YouTube: sent automatically (0032) or by hand;
 *   3 check it: the automatic check is a signal, never proof; every confirmation has a note; then it joins the lesson.
 * A published master can be replaced by a new upload of the same file, with a reason.
 * The database refuses the submitter at every step and every step on a course that is no longer public; the screen
 * explains, it does not decide.
 */
export default function LiveVideoReviewDetail() {
  const { submissionId = '' } = useParams()
  const data = useResource(() => submissionDetail(submissionId), submissionId)
  return (
    <LiveShell shell={platformShell()}>
      <PageTrail trail={[{ label: 'Video reviews', to: '/admin/video-reviews' }, { label: data.state === 'ready' ? data.data.lesson.title : 'Submission' }]} />
      <UnsavedChanges message="Your notes on this video aren't saved. If you leave now, they're lost.">
        {data.state === 'error' ? (
          <PageHeader title="Video submission" description={data.error.kind === 'forbidden' ? 'This submission may not exist, or its course may no longer be public.' : undefined} />
        ) : null}
        <Loaded resource={data} label="Loading the submission" loading="detail">
          {(detail) => <Detail detail={detail} onChanged={data.reload} />}
        </Loaded>
      </UnsavedChanges>
    </LiveShell>
  )
}

function Detail({ detail, onChanged }: { detail: SubmissionDetail; onChanged: () => void }) {
  const { userId } = useSession()
  const s = detail.submission
  const status = SUBMISSION_STATUS[s.status]
  const own = s.submittedBy !== null && s.submittedBy === userId
  const stillPublic = detail.course.visibility === 'public'
  const locked = own || !stillPublic
  // The automatic transfer, when the file is stored in R2 (null otherwise, or when it can't be read).
  const transfer = useResource(
    () => uploadStatus(detail.course.id).then((rows) => rows.find((r) => r.submissionId === s.id && r.storageBackend === 'r2') ?? null).catch(() => null as UploadStatus | null),
    `${detail.course.id}:${s.id}:transfer`,
  )

  return (
    <>
      <PageHeader
        title={
          <span className={styles.titleRow}>
            {detail.lesson.title} <Badge tone={status.tone}>{status.label}</Badge>
          </span>
        }
        description={`${detail.course.title} · version ${s.version}`}
      />
      <ReviewLayout
        panel={
          <>
            {stillPublic ? null : <Banner tone="danger">This course is no longer public. Review, verification and attachment are refused.</Banner>}
            {own ? <Banner tone="warning">You submitted this video, so another Platform Admin must review and verify it.</Banner> : null}
            {s.status === 'submitted' || s.status === 'in_review' ? (
              <ContentDecision detail={detail} disabled={locked} onChanged={onChanged} />
            ) : s.status === 'approved_for_publication' || (s.status === 'published' && s.isMaster && detail.course.status === 'published') ? (
              <Publication detail={detail} transfer={transfer} disabled={locked} onChanged={onChanged} />
            ) : (
              <ReviewCard title="Nothing to decide">
                <p className={styles.quiet}>{status.text}</p>
              </ReviewCard>
            )}
          </>
        }
      >
        <Preview detail={detail} transfer={transfer.state === 'ready' ? transfer.data : null} />
        <Sent detail={detail} />
        <Versions detail={detail} />
      </ReviewLayout>
    </>
  )
}

function Preview({ detail, transfer }: { detail: SubmissionDetail; transfer: UploadStatus | null }) {
  const s = detail.submission
  const [media, setMedia] = useState<{ video: string; captions: string | null } | null>(null)
  const open = useAction(async () => {
    const video = transfer ? await r2PreviewUrl(s.id) : await reviewMediaUrl('submission', s.id)
    const captions = s.captionSource === 'file' && s.captionPath ? (await reviewMediaUrl('submission-captions', s.id)).url : null
    setMedia({ video: video.url, captions })
  })
  // The stored copy is deleted once YouTube confirms the video, so there is nothing left to preview here (D-3).
  if (transfer?.state === 'upload_ready') {
    return (
      <section aria-label="Video" className={cx(styles.stage, 'on-dark')}>
        <p>
          The stored copy was deleted after the transfer to YouTube{transfer.youtubeId ? ` (video ${transfer.youtubeId})` : ''}.{' '}
          {transfer.youtubeId ? (
            <a href={youtubeWatchUrl(transfer.youtubeId)} target="_blank" rel="noopener noreferrer">
              Watch it there
            </a>
          ) : (
            'Watch it there'
          )}
          .
        </p>
      </section>
    )
  }
  return (
    <section aria-label="Video" className={styles.preview}>
      {media ? (
        <video controls autoPlay={false} crossOrigin="anonymous" preload="metadata" className={styles.video} aria-label={`Preview: ${detail.lesson.title}`} onError={() => setMedia(null)}>
          <source src={media.video} />
          {media.captions ? <track kind="captions" src={media.captions} srcLang={s.spokenLanguage} label={`Captions (${languageName(s.spokenLanguage)})`} default /> : null}
        </video>
      ) : (
        <div className={styles.stage}>
          <Icon name="video" size={32} />
          <Button variant="secondary" loading={open.busy} onClick={() => void open.run()}>
            Open the preview
          </Button>
        </div>
      )}
      <ActionFeedback error={open.error} />
      <p className={styles.quiet}>The preview works for 15 minutes; open it again if it stops. Every opening is recorded.</p>
    </section>
  )
}

function Sent({ detail }: { detail: SubmissionDetail }) {
  const s = detail.submission
  const note = typeof s.requirements?.note === 'string' ? s.requirements.note : null
  const confirmed = REQUIREMENT_KEYS.filter((k) => s.requirements?.[k] === true)
  return (
    <ReviewCard title="What the instructor sent">
      <Facts>
        <Fact label="File">
          {s.fileName} · {s.contentType} · {formatBytes(s.sizeBytes)}
        </Fact>
        <Fact label="Spoken language">{languageName(s.spokenLanguage)}</Fact>
        <Fact label="Captions">{s.captionSource === 'file' ? 'Timed caption file from the instructor' : 'YouTube automatic captions'}</Fact>
        <Fact label="Non-sensitive">{s.nonSensitiveAttested ? 'Yes, the instructor confirmed it' : 'Not confirmed'}</Fact>
        {note ? <Fact label="Notes">{note}</Fact> : null}
        {s.requirements ? (
          <Fact label="Checklist">
            <details className={styles.checklist} open={confirmed.length < REQUIREMENT_KEYS.length}>
              <summary>
                {confirmed.length} of {REQUIREMENT_KEYS.length} confirmed
              </summary>
              <ul>
                {REQUIREMENT_KEYS.map((k) => (
                  <li key={k}>
                    <span aria-hidden="true">{confirmed.includes(k) ? '✓' : '✗'}</span> <span className="visually-hidden">{confirmed.includes(k) ? 'Confirmed: ' : 'Not confirmed: '}</span>
                    {REQUIREMENT_LABELS[k]}
                  </li>
                ))}
              </ul>
            </details>
          </Fact>
        ) : null}
      </Facts>
    </ReviewCard>
  )
}

function Versions({ detail }: { detail: SubmissionDetail }) {
  return (
    <ReviewCard title="Versions">
      <ul className={styles.versions}>
        {detail.history.map((h) => (
          <li key={h.id}>
            <span>
              Version {h.version}
              {h.isMaster ? ' (in the lesson)' : ''}
            </span>
            <Badge tone={SUBMISSION_STATUS[h.status].tone}>{SUBMISSION_STATUS[h.status].label}</Badge>
            <span className={styles.quiet}>
              {[h.submittedAt ? `Sent ${formatDate(h.submittedAt)}` : null, h.reason ? `Reason: ${h.reason}` : null, h.youtubeId ? `YouTube ${h.youtubeId}` : null].filter(Boolean).join(' · ')}
            </span>
          </li>
        ))}
      </ul>
      {detail.reattachments.length > 0 ? (
        <>
          <h3 className={styles.subTitle}>YouTube video replaced</h3>
          <ul className={styles.versions}>
            {detail.reattachments.map((r) => (
              <li key={r.createdAt}>
                <span>{formatDate(r.createdAt)}</span>
                <span className={styles.quiet}>
                  {r.oldYoutubeId} → {r.newYoutubeId}: {r.reason}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </ReviewCard>
  )
}
