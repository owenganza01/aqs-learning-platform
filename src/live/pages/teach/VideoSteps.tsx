import { useEffect, useState, type ReactNode } from 'react'
import { Badge, Banner, Button, Icon, ProgressBar, TextArea, TextField, highImpact, useConfirm } from '../../../components/ui'
import base from '../shared/Course.module.css'
import { ActionFeedback } from '../../components/States'
import { authoring, type AuthoringCourse, type AuthoringLesson } from '../../data/authoring'
import {
  checkVideoFile,
  mySubmissions,
  OPEN_STATUSES,
  submitVideo,
  uploadLessonCaptions,
  uploadStatus,
  type UploadStatus as Transfer,
  videoReview,
  type CaptionStatus,
  type Submission,
  type UploadControl,
} from '../../data/video'
import { formatBytes } from '../../learner-model'
import { toAppError } from '../../api'
import { UploadStatus } from '../../components/UploadStatus'
import type { UploadState } from '../../components/upload-status'
import { youtubeWatchUrl } from '../../components/VideoPlayer/player-model'
import { useUnsavedChanges } from '../../unsaved-context'
import { useAction, useResource, type Resource } from '../../useResource'
import { isLanguageTag, REQUIREMENT_KEYS, REQUIREMENT_LABELS, type RequirementKey } from '../../video-captions'
import { LessonCaptions } from './LessonCaptions'
import styles from './CourseEditor.module.css'
import workspace from './Workspace.module.css'
import { SUBMISSION_STATUS, transferText } from './video-status'

/*
 * The video of a lesson as three numbered steps (Figma page 12, J3; CM2-3, D39). Each says whether it is done,
 * what to do now, or what it waits for.
 *   - Public courses: the instructor submits a file; AQS reviews it and publishes it on its YouTube channel.
 *   - Organization-only courses: a stored video, its timed caption file, and the confirmation of an
 *     Organization Admin, given here.
 * The database decides every step; this screen only explains the state and offers what it would accept.
 */

export function VideoSteps({
  course,
  lesson,
  captions,
  editable,
  confirms,
  onChanged,
}: {
  course: AuthoringCourse
  lesson: AuthoringLesson
  captions: Resource<CaptionStatus[]>
  editable: boolean
  /** This person may confirm the captions (D39 #7). */
  confirms: boolean
  onChanged: () => void
}) {
  return (
    <section aria-labelledby={`video-${lesson.id}`} className={styles.stack}>
      <h3 id={`video-${lesson.id}`} tabIndex={-1} className={workspace.fieldTitle}>
        Video
      </h3>
      {course.visibility === 'public' ? (
        <PublicVideo course={course} lesson={lesson} editable={editable} onChanged={onChanged} />
      ) : (
        <OrganizationVideo course={course} lesson={lesson} tracks={captions} editable={editable} confirms={confirms} onChanged={onChanged} />
      )}
    </section>
  )
}

type StepState = 'done' | 'now' | 'waiting'
const STEP_TEXT: Record<StepState, string> = { done: 'Done', now: 'To do now', waiting: 'Waiting' }

/** "en" as "English"; a tag the browser does not know stays as it is. */
function languageName(tag: string): string {
  try {
    return new Intl.DisplayNames('en', { type: 'language' }).of(tag) ?? tag
  } catch {
    return tag
  }
}

function Step({ number, title, state, note = STEP_TEXT[state], children }: { number: number; title: string; state: StepState; note?: string; children?: ReactNode }) {
  return (
    <li className={workspace.step} data-state={state}>
      <span className={workspace.stepMark} aria-hidden="true">
        {state === 'done' ? <Icon name="check" size={16} /> : number}
      </span>
      <div className={workspace.stepBody}>
        <h4 className={workspace.stepTitle}>
          {title} <span className={workspace.stepNote}>{note}</span>
        </h4>
        {children}
      </div>
    </li>
  )
}

// ---- Public courses: submission for AQS review --------------------------------------------------

function PublicVideo({ course, lesson, editable, onChanged }: { course: AuthoringCourse; lesson: AuthoringLesson; editable: boolean; onChanged: () => void }) {
  const subs = useResource(() => mySubmissions(course.id), `${course.id}:${lesson.id}`)
  // R2 submissions (0032): where the approved file is on its way to YouTube. Older databases or
  // sites without R2 simply show nothing here.
  const transfers = useResource(() => uploadStatus(course.id).catch(() => [] as Transfer[]), `${course.id}:${lesson.id}:transfer`)
  // Kept here, not in the form: the form is replaced by the status once the submission is open.
  const [notice, setNotice] = useState<string | null>(null)
  const { confirm, dialog } = useConfirm()
  const run = useAction(async (work: () => Promise<unknown>) => {
    setNotice(null)
    await work()
    subs.reload()
    onChanged()
  })
  // Staff only (my_video_submissions refuses anyone else); other viewers see the lesson state only.
  const mine = subs.state === 'ready' ? subs.data.filter((s) => s.lessonId === lesson.id) : []
  const latest = mine[0] ?? null
  const open = mine.find((s) => OPEN_STATUSES.includes(s.status)) ?? null
  const master = mine.find((s) => s.isMaster) ?? null
  const reviewing = latest?.status === 'submitted' || latest?.status === 'in_review'
  const passed = latest?.status === 'approved_for_publication' || latest?.status === 'published'
  const sent = reviewing || passed || (!latest && Boolean(lesson.youtubeId))

  const file = (
    <>
      {lesson.videoPath ? (
        <Banner tone="warning">
          This public lesson still has a directly uploaded video, which public courses no longer use. Remove it and submit the video for AQS review.
        </Banner>
      ) : null}
      {subs.state === 'loading' ? <p className={styles.muted}>Loading the video status…</p> : null}
      {latest ? (
        <StatusCard
          submission={latest}
          transfer={transfers.state === 'ready' ? (transfers.data.find((t) => t.submissionId === latest.id && t.storageBackend === 'r2') ?? null) : null}
        />
      ) : null}
      {master && latest && master.id !== latest.id ? <p className={styles.muted}>Version {master.version} stays published until a replacement is published.</p> : null}
      <ActionFeedback error={run.error} success={notice} />

      {editable && subs.state === 'ready' ? (
        open && open.status !== 'uploading' ? (
          <div className={styles.row}>
            <Button variant="text" size="sm" loading={run.busy} onClick={async () => {
                if (await confirm(highImpact({ title: `Withdraw the video submission for “${lesson.title}”?`, happens: 'AQS stops reviewing it.', kept: 'The file is kept.', canUndo: false, undo: "This can't be undone, but you can submit a new one.", confirmLabel: 'Withdraw submission' })))
                  void run.run(() => videoReview.withdraw(open.id))
              }}>
              Withdraw this submission
            </Button>
            <span className={styles.muted}>Withdraw it to submit a different file.</span>
          </div>
        ) : (
          <SubmissionForm
            key={open?.id ?? 'new'}
            course={course}
            lesson={lesson}
            resume={open}
            replacing={Boolean(latest && latest.status !== 'withdrawn')}
            onDone={(message) => {
              setNotice(message)
              subs.reload()
              onChanged()
            }}
            onWithdraw={open ? async () => {
              if (await confirm(highImpact({ title: `Withdraw the video submission for “${lesson.title}”?`, happens: 'AQS stops reviewing it.', kept: 'The file is kept.', canUndo: false, undo: "This can't be undone, but you can submit a new one.", confirmLabel: 'Withdraw submission' })))
                void run.run(() => videoReview.withdraw(open.id))
              } : undefined}
          />
        )
      ) : null}

      {editable && lesson.videoPath ? (
        <div>
          <Button needsConnection
            variant="text"
            size="sm"
            onClick={async () => {
              if (await confirm(highImpact({ title: `Remove the uploaded video from “${lesson.title}”?`, happens: 'The lesson will have no stored video. Public courses use AQS review and YouTube instead.', kept: 'The lesson and its text are kept.', canUndo: false, undo: "This can't be undone, but you can upload a video again.", confirmLabel: 'Remove video' })))
                void run.run(() => authoring.clearVideo(lesson.id))
            }}
          >
            Remove the uploaded video
          </Button>
        </div>
      ) : null}
    </>
  )

  return (
    <div className={styles.stack}>
      {dialog}
      <p className={styles.muted}>Videos of public courses are shown from the AQS YouTube channel, as Unlisted.</p>
      <ol className={workspace.stepList}>
        <Step number={1} title="Send the video" state={sent ? 'done' : editable ? 'now' : 'waiting'}>
          {file}
        </Step>
        <Step number={2} title="AQS checks it" state={passed || (!latest && lesson.youtubeId) ? 'done' : reviewing ? 'now' : 'waiting'} note={reviewing ? 'AQS is doing this' : undefined} />
        <Step number={3} title="It is on YouTube" state={lesson.youtubeId ? 'done' : latest?.status === 'approved_for_publication' ? 'now' : 'waiting'} note={!lesson.youtubeId && latest?.status === 'approved_for_publication' ? 'AQS is doing this' : undefined}>
          {lesson.youtubeId ? (
            <p>
              {/* Phase 3 (W31): no raw video id; a link instead. */}
              <a href={youtubeWatchUrl(lesson.youtubeId)} target="_blank" rel="noopener noreferrer">
                Watch on YouTube
              </a>
            </p>
          ) : null}
        </Step>
      </ol>
    </div>
  )
}

function StatusCard({ submission, transfer }: { submission: Submission; transfer?: Transfer | null }) {
  const s = SUBMISSION_STATUS[submission.status]
  const moving = transfer ? transferText(transfer) : null
  return (
    <div className={base.file} aria-label="Video submission status" role="group">
      <span>
        <Badge tone={s.tone}>{s.label}</Badge> Version {submission.version}: {submission.fileName}
      </span>
      <span className={base.fileMeta}>
        {formatBytes(submission.sizeBytes)} · spoken language {submission.spokenLanguage} ·{' '}
        {submission.captionSource === 'file' ? 'timed caption file' : 'YouTube automatic captions'}
      </span>
      <p className={styles.muted}>{s.text}</p>
      {moving ? (
        <Banner tone={moving.tone}>
          {moving.text}
        </Banner>
      ) : null}
      {submission.decisionReason && (submission.status === 'changes_requested' || submission.status === 'rejected') ? (
        <Banner tone={submission.status === 'rejected' ? 'danger' : 'warning'}>
          <strong>Reason from AQS:</strong> {submission.decisionReason}
        </Banner>
      ) : null}
    </div>
  )
}

function SubmissionForm({
  course,
  lesson,
  resume,
  replacing,
  onDone,
  onWithdraw,
}: {
  course: AuthoringCourse
  lesson: AuthoringLesson
  resume: Submission | null
  replacing: boolean
  onDone: (message: string) => void
  onWithdraw?: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [fileCheck, setFileCheck] = useState<UploadState>({ phase: 'idle' })
  const [language, setLanguage] = useState(resume?.spokenLanguage ?? '')
  const [captionSource, setCaptionSource] = useState<'youtube_automatic' | 'file'>(resume?.captionSource ?? 'youtube_automatic')
  const [captionFile, setCaptionFile] = useState<File | null>(null)
  const [checked, setChecked] = useState<Partial<Record<RequirementKey, boolean>>>({})
  const [note, setNote] = useState('')
  const [attest, setAttest] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [control, setControl] = useState<UploadControl | null>(null)
  const [paused, setPaused] = useState(false)
  const submit = useAction(async () => {
    setProgress(0)
    try {
      await submitVideo({
        lessonId: lesson.id,
        courseId: course.id,
        file: file as File,
        spokenLanguage: language,
        captionSource,
        captionFile,
        requirements: checked,
        note,
        attest,
        resume: resume ?? undefined,
        onProgress: (sent, total) => setProgress(total > 0 ? Math.round((sent / total) * 100) : 0),
        onControl: setControl,
      })
      release()
      onDone('Video submitted for AQS review.')
    } finally {
      setControl(null)
      setPaused(false)
    }
  })
  // WP-8: a chosen file, or anything typed or ticked, is lost when the page is left before it is submitted.
  const release = useUnsavedChanges(
    Boolean(file || captionFile) || note.trim() !== '' || attest || Object.values(checked).some(Boolean) || language !== (resume?.spokenLanguage ?? ''),
  )
  const languageOk = isLanguageTag(language)
  const allChecked = REQUIREMENT_KEYS.every((k) => checked[k])
  const ready = Boolean(file) && languageOk && (captionSource === 'youtube_automatic' || Boolean(captionFile)) && allChecked && attest
  const id = lesson.id

  return (
    <form
      className={styles.stack}
      aria-label={resume ? 'Resume the video upload' : replacing ? 'Submit a replacement video' : 'Submit a video for review'}
      onSubmit={(event) => {
        event.preventDefault()
        if (ready) void submit.run()
      }}
    >
      {resume ? (
        <Banner tone="info">
          The upload of “{resume.fileName}” did not finish. Choose the same file to resume it, or withdraw it to start again.
        </Banner>
      ) : null}
      <div className={workspace.stackTight}>
        <label className={base.dropzone}>
          {file ? `Selected: ${file.name} (${formatBytes(file.size)})` : resume ? 'Choose the same video file' : replacing ? 'Choose the replacement video file' : 'Choose the video file'}
          <span className={base.dropzoneHint}>MP4 or WebM, up to 500 MB. The upload can be paused and resumed.</span>
          <input
            type="file"
            accept="video/mp4,video/webm"
            className="visually-hidden"
            onChange={(event) => {
              const chosen = event.target.files?.[0] ?? null
              event.target.value = ''
              try {
                if (chosen) checkVideoFile(chosen)
                setFile(chosen)
                setFileCheck({ phase: 'idle' })
              } catch (error) {
                setFile(null)
                setFileCheck({ phase: 'failed', error: toAppError(error) })
              }
            }}
            aria-describedby={`submission-file-${id}`}
          />
        </label>
        <UploadStatus state={fileCheck} id={`submission-file-${id}`} />
      </div>
      <TextField
        id={`lang-${id}`}
        label="Spoken language"
        hint="A language tag, for example en, fr or rw."
        value={language}
        disabled={Boolean(resume)}
        error={language && !languageOk ? 'Use a language tag such as en, fr or rw.' : undefined}
        onChange={(e) => setLanguage(e.target.value)}
      />
      <fieldset className={styles.stack} disabled={Boolean(resume)}>
        <legend className={base.sectionTitle}>Captions</legend>
        <label className={styles.row}>
          <input type="radio" name={`captions-${id}`} checked={captionSource === 'youtube_automatic'} onChange={() => setCaptionSource('youtube_automatic')} />
          <span>YouTube automatic captions (they must be available and suitable for this language)</span>
        </label>
        <label className={styles.row}>
          <input type="radio" name={`captions-${id}`} checked={captionSource === 'file'} onChange={() => setCaptionSource('file')} />
          <span>A timed caption file (.vtt or .srt)</span>
        </label>
      </fieldset>
      {captionSource === 'file' ? (
        <label className={base.dropzone}>
          {captionFile ? `Caption file: ${captionFile.name}` : 'Choose the caption file'}
          <span className={base.dropzoneHint}>.vtt or .srt, up to 2 MB. SRT is converted to WebVTT before upload.</span>
          <input
            type="file"
            accept=".vtt,.srt,text/vtt"
            className="visually-hidden"
            onChange={(event) => {
              setCaptionFile(event.target.files?.[0] ?? null)
              event.target.value = ''
            }}
          />
        </label>
      ) : null}
      <fieldset className={styles.stack}>
        <legend className={base.sectionTitle}>Before you submit (all required)</legend>
        {REQUIREMENT_KEYS.map((key) => (
          <label key={key} className={styles.row}>
            <input type="checkbox" checked={checked[key] === true} onChange={(e) => setChecked((c) => ({ ...c, [key]: e.target.checked }))} />
            <span>{REQUIREMENT_LABELS[key]}</span>
          </label>
        ))}
      </fieldset>
      <TextArea id={`note-${id}`} label="Notes for the reviewer" optional rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      <label className={styles.row}>
        <input type="checkbox" checked={attest} onChange={(e) => setAttest(e.target.checked)} />
        <span>I confirm this course and video contain nothing sensitive, so they may be published on YouTube.</span>
      </label>
      {progress !== null && submit.busy ? <ProgressBar value={progress} label="Upload progress" /> : null}
      <div className={styles.row}>
        <Button type="submit" size="sm" loading={submit.busy && !control} disabled={!ready || submit.busy}>
          {resume ? 'Resume upload' : replacing ? 'Submit replacement' : 'Submit for review'}
        </Button>
        {control ? (
          <Button
            variant="neutral"
            size="sm"
            onClick={() => {
              if (paused) control.resume()
              else control.pause()
              setPaused(!paused)
            }}
          >
            {paused ? 'Resume' : 'Pause'}
          </Button>
        ) : null}
        {onWithdraw && !submit.busy ? (
          <Button variant="text" size="sm" onClick={onWithdraw}>
            Withdraw
          </Button>
        ) : null}
      </div>
      <ActionFeedback error={submit.error} />
      {!ready && !submit.busy ? <p className={styles.muted}>Choose the file, state the language and captions, and tick every item to submit.</p> : null}
    </form>
  )
}

// ---- Organisation-only courses: stored video and its timed caption track ------------------------

function OrganizationVideo({ course, lesson, tracks, editable, confirms, onChanged }: { course: AuthoringCourse; lesson: AuthoringLesson; tracks: Resource<CaptionStatus[]>; editable: boolean; confirms: boolean; onChanged: () => void }) {
  const [language, setLanguage] = useState('')
  const [saved, setSaved] = useState<string | null>(null)
  const { confirm, dialog } = useConfirm()
  const run = useAction(async (work: () => Promise<unknown>, message: string) => {
    setSaved(null)
    await work()
    setSaved(message)
    onChanged()
  })
  // CM3-8: each upload's own status, next to its control, with a cause-specific error.
  const [videoUpload, setVideoUpload] = useState<UploadState>({ phase: 'idle' })
  const [captionUpload, setCaptionUpload] = useState<UploadState>({ phase: 'idle' })
  const track = async (set: (s: UploadState) => void, name: string, work: () => Promise<unknown>, message: string) => {
    set({ phase: 'uploading', name })
    try {
      await work()
      set({ phase: 'done', message })
      onChanged()
    } catch (error) {
      set({ phase: 'failed', error: toAppError(error) })
    }
  }
  useUnsavedChanges(videoUpload.phase === 'uploading' || captionUpload.phase === 'uploading')
  const captionTrack = tracks.state === 'ready' ? (tracks.data.find((t) => t.lessonId === lesson.id) ?? null) : null
  const captionState = !lesson.videoPath ? null : !captionTrack ? 'missing' : captionTrack.confirmed ? 'confirmed' : 'uploaded'

  const hasVideo = Boolean(lesson.videoPath)
  const [replacing, setReplacing] = useState(false)
  // The caption form closes once its file is in; keyboard focus then goes to the result, not nowhere.
  const captionStatus = `caption-upload-${lesson.id}`
  const formShown = !captionTrack || replacing
  useEffect(() => {
    if (captionUpload.phase === 'done' && !formShown && (document.activeElement === document.body || document.activeElement === null)) document.getElementById(captionStatus)?.focus()
  }, [captionUpload.phase, formShown, captionStatus])
  return (
    <div className={styles.stack}>
      {dialog}
      <ActionFeedback error={run.error} success={saved} />
      <ol className={workspace.stepList}>
        <Step number={1} title="Video file" state={hasVideo ? 'done' : editable ? 'now' : 'waiting'}>
          {hasVideo ? null : <p className={styles.muted}>No video yet.</p>}
          <div className={hasVideo ? workspace.fileRow : undefined}>
            {hasVideo ? <span className={workspace.fileRowText}>A video is attached.</span> : null}
            {editable ? (
              <label className={hasVideo ? workspace.fileButton : base.dropzone}>
                {hasVideo ? 'Replace the video' : 'Upload a video file'}
                {hasVideo ? null : <span className={base.dropzoneHint}>MP4 or WebM, up to 500 MB.</span>}
                <input
                  type="file"
                  accept="video/mp4,video/webm"
                  className="visually-hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) void track(setVideoUpload, file.name, () => authoring.uploadVideo(lesson.id, file, hasVideo), captionTrack ? 'Video uploaded. Its captions must be confirmed again.' : 'Video uploaded. Now add its caption file.')
                  }}
                  aria-describedby={`video-upload-${lesson.id}`}
                />
              </label>
            ) : null}
            {editable && hasVideo ? (
              <Button
                needsConnection
                variant="text"
                size="sm"
                onClick={async () => {
                  if (await confirm(highImpact({ title: `Remove the video from “${lesson.title}”?`, happens: 'Learners will have no video for this lesson.', kept: 'The lesson and its text are kept. Captions must be confirmed again after a new upload.', canUndo: false, undo: "This can't be undone, but you can upload a video again.", confirmLabel: 'Remove video' })))
                    void run.run(() => authoring.clearVideo(lesson.id), 'Video removed.')
                }}
              >
                Remove video
              </Button>
            ) : null}
          </div>
          {editable ? <UploadStatus state={videoUpload} id={`video-upload-${lesson.id}`} /> : null}
        </Step>

        <Step number={2} title="Captions" state={captionTrack ? 'done' : hasVideo && editable ? 'now' : 'waiting'}>
          {captionState ? (
            <div role="group" aria-label="Caption status">
              <p className={styles.muted}>
                {captionTrack ? (
                  <>
                    <Badge tone="success">Uploaded</Badge> {languageName(captionTrack.language)}.
                  </>
                ) : (
                  <>
                    <Badge tone="warning">Missing</Badge> Organization-only videos need a timed caption file before publication.
                  </>
                )}
              </p>
            </div>
          ) : (
            <p className={styles.muted}>Add the video first.</p>
          )}
          {editable && hasVideo && captionTrack && !replacing ? (
            <div>
              <Button variant="secondary" size="sm" onClick={() => setReplacing(true)}>
                Replace the captions
              </Button>
            </div>
          ) : null}
          {editable && hasVideo && formShown ? (
            <>
              <TextField
                id={`caption-lang-${lesson.id}`}
                label="Caption language"
                hint="The spoken language of the video, for example en, fr or rw."
                value={language}
                error={language && !isLanguageTag(language) ? 'Use a language tag such as en, fr or rw.' : undefined}
                onChange={(e) => setLanguage(e.target.value)}
              />
              <label className={base.dropzone} aria-disabled={!isLanguageTag(language)}>
                {captionTrack ? 'Replace the caption file' : 'Upload the caption file'}
                <span className={base.dropzoneHint}>.vtt or .srt, up to 2 MB. SRT is converted to WebVTT before upload.</span>
                <input
                  type="file"
                  accept=".vtt,.srt,text/vtt"
                  className="visually-hidden"
                  disabled={!isLanguageTag(language)}
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) void track(setCaptionUpload, file.name, () => uploadLessonCaptions(lesson.id, language, file).then(() => setReplacing(false)), 'Captions uploaded. An Organization Admin must confirm them.')
                  }}
                  aria-describedby={captionStatus}
                />
              </label>
            </>
          ) : null}
          {editable && hasVideo ? <UploadStatus state={captionUpload} id={captionStatus} /> : null}
        </Step>

        <Step
          number={3}
          title="Checked by an Organization Admin"
          state={captionState === 'confirmed' ? 'done' : captionState === 'uploaded' ? 'now' : 'waiting'}
          note={captionState === 'uploaded' && !confirms ? 'Waiting for an admin' : undefined}
        >
          {confirms && hasVideo ? (
            <LessonCaptions key={lesson.videoPath} course={course} lesson={lesson} tracks={tracks} onConfirmed={onChanged} />
          ) : (
            <p className={styles.muted}>
              {captionState === 'confirmed' ? 'A new video or caption file needs a new confirmation.' : 'An admin watches the video with its captions and confirms them before the course is published.'}
            </p>
          )}
        </Step>
      </ol>
    </div>
  )
}
