import { cx } from '../../../lib/cx'
import { coverTheme } from './cover-theme'
import styles from './CourseArtwork.module.css'

/*
 * The picture shown for a course without a thumbnail. Redesign phase 2 (approved Figma "Course cover"
 * component): a tinted panel with a ruler of ticks along the bottom and two arcs with a clay dot, the
 * progress-ring motif of the logo. Four themes (ink, sage, clay, amber); a course always gets the same theme,
 * chosen from its title. Decorative: the course title is always shown next to it.
 */
export function CourseArtwork({ title, tone = 'light', className }: { title: string; tone?: 'light' | 'dark'; className?: string }) {
  const theme = tone === 'dark' ? 'ink' : coverTheme(title)
  const ticks = Array.from({ length: 21 }, (_, i) => i)
  return (
    <div className={cx(styles.artwork, styles[`theme-${theme}`], className)} aria-hidden="true" data-cover-theme={theme}>
      <svg className={styles.cover} viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" focusable="false" data-course-cover>
        {ticks.map((i) => {
          const major = i % 5 === 0
          return <rect key={i} x={24 + i * 13.6} y={major ? 142 : 149} width="1.5" height={major ? 14 : 7} className={styles.ink} opacity={major ? 0.55 : 0.3} />
        })}
        <path
          className={styles.ink}
          opacity="0.22"
          d="M242.792 158.646C222.756 155.472 203.987 146.82 188.561 133.645C173.135 120.47 161.653 103.285 155.384 83.9919C149.115 64.6983 148.304 44.047 153.039 24.321C157.775 4.59506 167.874 -13.4371 182.218 -27.7817C196.563 -42.1264 214.595 -52.2249 234.321 -56.9607C254.047 -61.6965 274.698 -60.8851 293.992 -54.6162C313.285 -48.3474 330.47 -36.8652 343.645 -21.4393C356.82 -6.01333 365.472 12.7555 368.646 32.7922L357.781 34.513C354.925 16.48 347.138 -0.411999 335.28 -14.2953C323.423 -28.1787 307.957 -38.5126 290.593 -44.1546C273.228 -49.7966 254.642 -50.5268 236.889 -46.2646C219.136 -42.0024 202.907 -32.9138 189.996 -20.0036C177.086 -7.09335 167.998 9.13556 163.735 26.8889C159.473 44.6423 160.203 63.2285 165.845 80.5927C171.487 97.9569 181.821 113.423 195.705 125.28C209.588 137.138 226.48 144.925 244.513 147.781L242.792 158.646Z"
        />
        <path
          className={styles.ink}
          opacity="0.55"
          d="M202.937 68.541C199.27 57.255 199.032 45.1349 202.253 33.7136C205.474 22.2922 212.009 12.0826 221.033 4.37564C230.057 -3.33128 241.163 -8.18931 252.948 -9.58411C264.732 -10.9789 276.666 -8.84784 287.239 -3.46039C297.813 1.92706 306.551 10.3289 312.35 20.6827C318.148 31.0365 320.746 42.8773 319.815 54.7076C318.884 66.5378 314.466 77.8264 307.119 87.1456C299.772 96.4649 289.827 103.396 278.541 107.063L275.574 97.9333C285.055 94.8529 293.409 89.0305 299.58 81.2023C305.751 73.3742 309.463 63.8918 310.245 53.9543C311.027 44.0169 308.844 34.0707 303.974 25.3735C299.103 16.6763 291.763 9.61873 282.881 5.09328C273.999 0.567816 263.975 -1.22228 254.076 -0.0506487C244.177 1.12099 234.848 5.20173 227.268 11.6755C219.688 18.1494 214.198 26.7255 211.492 36.3194C208.786 45.9133 208.986 56.0942 212.067 65.5745L202.937 68.541Z"
        />
        <circle cx="260" cy="50" r="5" className={styles.dot} />
      </svg>
    </div>
  )
}
