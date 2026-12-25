import { useId } from 'react'
import { cx } from '../../../lib/cx'
import { courseCover, glyphUrl, labelLines, type CourseGlyph } from './course-cover'
import styles from './CourseArtwork.module.css'

/*
 * The picture shown for a course without an uploaded thumbnail (an uploaded thumbnail always comes first;
 * callers show it instead of this). Visual Excellence Direction A, "Subject marks" (approved 24 December
 * 2026, Figma page 02 "Course cover"): the course category's tint, the AQS progress ring with its clay dot,
 * a ruler of ticks, the category name, and the course's subject mark.
 *
 * Below 96px wide (or with variant="compact") it shows the subject mark alone on the tint, so it stays
 * readable as a list thumbnail. Decorative: the course title is always shown next to it.
 */
type Variant = 'auto' | 'compact'

const VIEW_W = 320
const RING_CX = 260
const RING_CY = 78

function arc(radius: number, from: number, to: number): string {
  const point = (angle: number) => `${(RING_CX + radius * Math.cos(angle)).toFixed(2)} ${(RING_CY + radius * Math.sin(angle)).toFixed(2)}`
  const large = to - from > Math.PI ? 1 : 0
  return `M ${point(from)} A ${radius} ${radius} 0 ${large} 1 ${point(to)}`
}

const OUTER_ARC = arc(93, -0.95 * Math.PI, 0.6 * Math.PI)
const INNER_ARC = arc(68.78, -0.15 * Math.PI, 1.15 * Math.PI)
const TICKS = Array.from({ length: 13 }, (_, i) => i)

export function CourseArtwork({
  title,
  summary,
  category,
  variant = 'auto',
  glyph: glyphOverride,
  className,
}: {
  title: string
  /** Only read when there is no category: its "Category:" label then sets the cover. */
  summary?: string | null
  /** Sets the cover colour and default mark. */
  category?: string | null
  variant?: Variant
  /** Only for artwork that stands for a category rather than a course (the landing mosaic). */
  glyph?: CourseGlyph
  className?: string
}) {
  const found = courseCover({ title, summary, category })
  const cover = glyphOverride ? { ...found, glyph: glyphOverride } : found
  const maskId = `cover-mark-${useId().replace(/:/g, '')}`
  const glyph = cover.glyph ? glyphUrl(cover.glyph) : null
  const lines = cover.category ? labelLines(cover.category) : []
  return (
    <div
      className={cx(styles.artwork, styles[`theme-${cover.theme}`], variant === 'compact' && styles.forceCompact, className)}
      aria-hidden="true"
      data-cover-theme={cover.theme}
      data-cover-glyph={cover.glyph ?? 'none'}
    >
      <svg className={styles.cover} viewBox={`0 0 ${VIEW_W} 180`} preserveAspectRatio="xMidYMid meet" focusable="false" data-course-cover>
        {glyph ? (
          <defs>
            <mask id={maskId} maskUnits="userSpaceOnUse" x="214" y="32" width="92" height="92" style={{ maskType: 'alpha' }}>
              <image href={glyph} x="214" y="32" width="92" height="92" />
            </mask>
          </defs>
        ) : null}
        <path d={OUTER_ARC} className={styles.ring} strokeWidth="14" opacity="0.13" />
        <path d={INNER_ARC} className={styles.ring} strokeWidth="2.45" opacity="0.45" />
        {glyph ? <rect x="214" y="32" width="92" height="92" className={styles.ink} mask={`url(#${maskId})`} /> : null}
        <circle cx="305" cy="25" r="5" className={styles.dot} />
        {TICKS.map((i) => {
          const major = i % 4 === 0
          return <rect key={i} x={24 + i * 9} y={major ? 148 : 154} width="1.5" height={major ? 12 : 6} className={styles.ink} opacity={major ? 0.6 : 0.35} />
        })}
        {lines.length ? (
          <text className={styles.label} x="24" y="31">
            {lines.map((line, index) => (
              <tspan key={line} x="24" dy={index === 0 ? 0 : 13}>
                {line}
              </tspan>
            ))}
          </text>
        ) : null}
      </svg>
      {glyph ? (
        <span className={styles.compactMark} style={{ ['--cover-glyph' as string]: `url("${glyph}")` }} />
      ) : (
        <span className={cx(styles.compactMark, styles.compactDot)} />
      )}
    </div>
  )
}
