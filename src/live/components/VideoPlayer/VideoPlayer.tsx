import { useEffect, useRef, useState } from 'react'
import { Banner, Button } from '../../../components/ui'
import { callFunction, rpc } from '../../api'
import { useAction } from '../../useResource'
import { positionKey, readPosition, savePosition, visitStorage, youtubeEmbedUrl } from './player-model'
import styles from './VideoPlayer.module.css'

/*
 * Learner video player (CM2-4, D39; package part 5).
 *   YouTube (public courses): the privacy-enhanced embed with captions on in the spoken
 *     language, an accessible title, a 16:9 placeholder until the frame has loaded, and a line
 *     telling the learner what to do if it does not play. No IFrame Player API, no tracking.
 *   Stored video (organisation-only courses): a 15-minute signed URL (media-url, refreshed a
 *     minute before it expires) with the timed caption track, also signed and refreshed with it;
 *     Retry instead of "reload the page"; the browser's own controls (speed included); the
 *     position is kept per learner for the visit only (in memory, never browser storage; task 5-6)
 *     and restored when the learner comes back to the lesson during that visit.
 * Unchanged: "Mark as done" (P8) stays on the lesson page.
 */

const RETRY_LINE = 'If the video does not play, tell your course team.'

export function VideoPlayer({
  lessonId,
  userId,
  title,
  videoPath,
  youtubeId,
  className,
  keepPosition = true,
}: {
  lessonId: string
  userId: string
  title: string
  videoPath: string | null
  youtubeId: string | null
  /** The approved 16:9 frame (LessonPage.module.css .video). */
  className: string
  /** False in the staff preview (CM3-3): no position is kept, not even for the visit. */
  keepPosition?: boolean
}) {
  const [language, setLanguage] = useState<{ lessonId: string; value: string | null } | null>(null)
  useEffect(() => {
    if (!youtubeId && !videoPath) return
    let current = true
    // The spoken language (0019 lesson_spoken_language); without it, captions still load.
    rpc<string | null>('lesson_spoken_language', { p_lesson: lessonId }).then(
      (value) => current && setLanguage({ lessonId, value }),
      () => current && setLanguage({ lessonId, value: null }),
    )
    return () => {
      current = false
    }
  }, [lessonId, youtubeId, videoPath])
  const ready = language?.lessonId === lessonId
  const spoken = ready ? language.value : null

  if (youtubeId) {
    if (!ready) return <Placeholder className={className} label="Loading video" />
    return <YouTubeEmbed key={youtubeId} youtubeId={youtubeId} spoken={spoken} title={title} className={className} />
  }
  if (!videoPath) {
    return (
      <div className={className} role="img" aria-label="No video">
        <span aria-hidden="true">This lesson has no video yet.</span>
      </div>
    )
  }
  if (!ready) return <Placeholder className={className} label="Loading video" />
  return <StoredVideo key={`${lessonId}:${videoPath}`} lessonId={lessonId} userId={userId} title={title} spoken={spoken} className={className} keepPosition={keepPosition} />
}

function Placeholder({ className, label }: { className: string; label: string }) {
  return (
    <div className={className} aria-busy="true">
      <span>{label}…</span>
    </div>
  )
}

function YouTubeEmbed({ youtubeId, spoken, title, className }: { youtubeId: string; spoken: string | null; title: string; className: string }) {
  const [loaded, setLoaded] = useState(false)
  const lang = typeof document !== 'undefined' ? document.documentElement.lang || 'en' : 'en'
  return (
    <figure className={styles.figure}>
      <div className={`${className} ${styles.frame}`}>
        {!loaded ? (
          <span className={styles.placeholder} aria-hidden="true">
            Loading video…
          </span>
        ) : null}
        <iframe
          src={youtubeEmbedUrl(youtubeId, spoken, lang)}
          title={`Video: ${title}`}
          allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          referrerPolicy="strict-origin-when-cross-origin"
          className={styles.iframe}
          data-loaded={loaded ? 'true' : 'false'}
          onLoad={() => setLoaded(true)}
        />
      </div>
      <figcaption className={styles.note}>{RETRY_LINE}</figcaption>
    </figure>
  )
}

/** `captionsFailed` (issue 98): the lesson has captions, but they could not be loaded. */
type Signed = { video: string; captions: string | null; captionsFailed: boolean; expiresAt: number }

const signCaptions = (lessonId: string) => callFunction<{ url: string; expiresAt: string }>('media-url', { kind: 'lesson-captions', id: lessonId })

async function signBoth(lessonId: string, withCaptions: boolean): Promise<Signed> {
  const [video, captions] = await Promise.all([
    callFunction<{ url: string; expiresAt: string }>('media-url', { kind: 'video', id: lessonId }),
    withCaptions ? signCaptions(lessonId).catch(() => null) : Promise.resolve(null),
  ])
  return {
    video: video.url,
    captions: captions?.url ?? null,
    captionsFailed: withCaptions && !captions,
    expiresAt: Math.min(new Date(video.expiresAt).getTime(), captions ? new Date(captions.expiresAt).getTime() : Infinity),
  }
}

function StoredVideo({ lessonId, userId, title, spoken, className, keepPosition }: { lessonId: string; userId: string; title: string; spoken: string | null; className: string; keepPosition: boolean }) {
  const [source, setSource] = useState<Signed | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const videoRef = useRef<HTMLVideoElement>(null)
  const key = positionKey(userId, lessonId)
  const storage = () => (keepPosition ? visitStorage() : null)
  // Where to continue after a URL refresh, and whether the video was playing.
  // (A first load reads the saved position when the media is ready: the learner's ID may arrive after the first render.)
  const resume = useRef({ time: 0, playing: false, captionsOff: false })
  const remember = (video: HTMLVideoElement) => {
    // Only a loaded element knows where playback is; before that, keep the saved position.
    if (video.readyState > 0) resume.current = { time: video.currentTime, playing: !video.paused, captionsOff: video.textTracks[0]?.mode === 'disabled' }
  }
  const lastSave = useRef(0)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let worksUntil = 0
    const fetchUrls = async () => {
      try {
        const signed = await signBoth(lessonId, spoken !== null)
        if (cancelled) return
        if (videoRef.current) remember(videoRef.current)
        setSource(signed)
        setFailed(false)
        worksUntil = signed.expiresAt
        timer = setTimeout(fetchUrls, Math.max(30_000, signed.expiresAt - Date.now() - 60_000))
      } catch {
        if (cancelled) return
        // Issue 102: while the present address works, the video stays and the renewal is tried again.
        if (Date.now() < worksUntil) timer = setTimeout(fetchUrls, 10_000)
        else setFailed(true)
      }
    }
    void fetchUrls()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [lessonId, spoken, attempt])

  const retry = () => {
    setFailed(false)
    setSource(null)
    setAttempt((n) => n + 1)
  }

  // Only the captions: the video keeps its address, so it goes on playing. The button goes away, so the video takes its focus.
  const captionsAgain = useAction(async () => {
    const { url } = await signCaptions(lessonId)
    setSource((now) => now && { ...now, captions: url, captionsFailed: false })
    videoRef.current?.focus()
  })

  if (failed) {
    return (
      <div className={`${className} ${styles.failed}`} role="alert">
        <span>The video could not be loaded.</span>
        <Button variant="secondary" size="sm" onClick={retry}>
          Retry
        </Button>
      </div>
    )
  }
  if (!source) return <Placeholder className={className} label="Loading video" />
  return (
    <figure className={styles.figure}>
      <div className={`${className} ${styles.filled}`}>
        {/* Keeps the playback position when the URLs are refreshed: the element is reused. */}
        <video
          ref={videoRef}
          src={source.video}
          crossOrigin="anonymous"
          aria-label={`Video: ${title}`}
          onLoadedMetadata={(event) => {
            const { playing, captionsOff } = resume.current
            const time = resume.current.time || readPosition(storage(), key)
            if (time > 0 && time < event.currentTarget.duration) event.currentTarget.currentTime = time
            if (captionsOff && event.currentTarget.textTracks[0]) event.currentTarget.textTracks[0].mode = 'disabled'
            if (playing) void event.currentTarget.play().catch(() => undefined)
          }}
          onTimeUpdate={(event) => {
            remember(event.currentTarget)
            const now = Date.now()
            if (now - lastSave.current < 5000) return
            lastSave.current = now
            savePosition(storage(), key, event.currentTarget.currentTime, event.currentTarget.duration)
          }}
          onPause={(event) => {
            remember(event.currentTarget)
            savePosition(storage(), key, event.currentTarget.currentTime, event.currentTarget.duration)
          }}
          onEnded={(event) => savePosition(storage(), key, event.currentTarget.duration, event.currentTarget.duration)}
          controls
          controlsList="nodownload"
          preload="metadata"
          className={styles.media}
          onError={() => setFailed(true)}
        >
          {source.captions && spoken ? (
            <track
              kind="captions"
              src={source.captions}
              srcLang={spoken}
              label={`Captions (${spoken})`}
              default
              // React calls a plain onError only for the tags it knows to fail, and a track isn't one of them.
              onErrorCapture={() => setSource((now) => now && { ...now, captions: null, captionsFailed: true })}
            />
          ) : null}
          Your browser cannot play this video.
        </video>
      </div>
      {source.captionsFailed ? (
        <div className={styles.captionsFailed}>
          <Banner
            tone="warning"
            action={
              <Button variant="secondary" size="sm" loading={captionsAgain.busy} onClick={() => void captionsAgain.run()}>
                Try again
              </Button>
            }
          >
            The captions could not be loaded.
          </Banner>
        </div>
      ) : null}
      <figcaption className={styles.note}>{RETRY_LINE}</figcaption>
    </figure>
  )
}
