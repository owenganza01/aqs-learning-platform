import { useState } from 'react'
import { Badge, Card } from '../../components/ui'
import { PLATFORM_TUTORIALS, type PlatformTutorial } from '../../content/public-site'
import { youtubeEmbedUrl } from '../../live/components/VideoPlayer/player-model'
import styles from './PlatformTutorials.module.css'

/*
 * "Platform tutorials" section of the Courses page (client request, 11 November 2026): two public
 * videos on finding your way around AQS, kept apart from the course list. Open to everyone, signed
 * in or not. A tutorial without an approved video (content/public-site.ts) shows "Coming later" and
 * plays nothing (P21, D24: unavailable features never appear to work).
 */
export function PlatformTutorials({ tutorials = PLATFORM_TUTORIALS }: { tutorials?: PlatformTutorial[] }) {
  return (
    <section className={styles.section} aria-labelledby="tutorials-heading">
      <h2 className={styles.heading} id="tutorials-heading">
        Platform tutorials
      </h2>
      <p className={styles.intro}>Short videos on finding your way around AQS. No sign-in needed.</p>
      <ul className={styles.grid} aria-label="Platform tutorials">
        {tutorials.map((tutorial) => (
          <li key={tutorial.id}>
            <Card as="article" className={styles.card}>
              <TutorialVideo tutorial={tutorial} />
              <div className={styles.body}>
                <div className={styles.titleRow}>
                  <h3 className={styles.title}>{tutorial.title}</h3>
                  {tutorial.youtubeId ? null : <Badge>Coming later</Badge>}
                </div>
                <p className={styles.description}>{tutorial.description}</p>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  )
}

/*
 * Visual Excellence (24 December 2026): an AQS poster shows first, and YouTube loads only when the
 * person presses play, so the Courses page makes no YouTube request until then. The poster carries the
 * tutorial's real title and running time.
 */
function TutorialVideo({ tutorial }: { tutorial: PlatformTutorial }) {
  const [playing, setPlaying] = useState(false)
  if (!tutorial.youtubeId) {
    return (
      <div className={styles.unavailable}>
        <span>Video coming later</span>
      </div>
    )
  }
  if (!playing) {
    return (
      <button
        type="button"
        className={styles.poster}
        onClick={() => setPlaying(true)}
        aria-label={`Play video: ${tutorial.title}${tutorial.duration ? ` (${tutorial.duration})` : ''}`}
        data-tutorial-poster={tutorial.id}
      >
        <svg className={styles.posterArt} viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
          <path d="M 247.9 -48.6 A 130 130 0 1 1 135.2 143.6" fill="none" stroke="#fff" strokeOpacity="0.1" strokeWidth="12" />
          <path d="M 300.4 58.1 A 70 70 0 1 1 210.5 18.6" fill="none" stroke="#fff" strokeOpacity="0.22" strokeWidth="2.5" />
          <circle cx="292" cy="28" r="5" fill="var(--aqs-clay-400)" />
        </svg>
        <span className={styles.posterText} aria-hidden="true">
          <span className={styles.posterEyebrow}>AQS tutorial</span>
          <span className={styles.posterTitle}>{tutorial.title}</span>
        </span>
        <span className={styles.play} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22" focusable="false">
            <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />
          </svg>
        </span>
        {tutorial.duration ? (
          <span className={styles.duration} aria-hidden="true">
            {tutorial.duration}
          </span>
        ) : null}
      </button>
    )
  }
  const lang = typeof document !== 'undefined' ? document.documentElement.lang || 'en' : 'en'
  return (
    <div className={styles.frame}>
      <iframe
        src={`${youtubeEmbedUrl(tutorial.youtubeId, tutorial.spokenLanguage, lang)}&autoplay=1`}
        title={`Video: ${tutorial.title}`}
        allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        referrerPolicy="strict-origin-when-cross-origin"
        className={styles.iframe}
      />
    </div>
  )
}

/*
 * CFI-5 (Revision 2 Phase 7, A.3): until a tutorial video exists, the Courses page shows this one line below
 * the courses instead of two empty video frames above them. When a video ID is set, the page shows the
 * full tutorial cards (PlatformTutorials) again, unchanged.
 */
export function TutorialsComingNotice() {
  return (
    <p className={styles.coming} data-testid="tutorials-coming">
      Short platform tutorials on finding your way around AQS are coming soon.
    </p>
  )
}
