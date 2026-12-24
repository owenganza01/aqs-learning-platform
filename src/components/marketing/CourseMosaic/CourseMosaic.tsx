import { CourseArtwork } from '../../../live/components/CourseArtwork/CourseArtwork'
import type { CourseGlyph } from '../../../live/components/CourseArtwork/course-cover'
import styles from './CourseMosaic.module.css'

/*
 * The landing hero picture (Visual Excellence Direction A, Figma page 11 board P1, 24 December 2026):
 * six course covers in two offset columns. Each tile shows a category and a subject mark only, never a
 * course title, so nothing private is shown in the public hero. Decorative.
 */
const TILES: Array<{ category: string; glyph: CourseGlyph }> = [
  { category: 'Environment, Risk & Resilience', glyph: 'continuity' },
  { category: 'Compliance & Digital Responsibility', glyph: 'cybersecurity' },
  { category: 'Occupational Health & Safety', glyph: 'safety' },
  { category: 'Leadership & Human Resources', glyph: 'leadership' },
  { category: 'Quality & Operational Excellence', glyph: 'quality' },
  { category: 'Business & Professional Development', glyph: 'project' },
]

export function CourseMosaic() {
  return (
    <div className={styles.mosaic} aria-hidden="true" data-course-mosaic>
      {TILES.map((tile, index) => (
        <div key={tile.category} className={styles.tile} data-tile={index}>
          <CourseArtwork title="" summary={`Category: ${tile.category} · Level: - · About 1 hour.`} glyph={tile.glyph} />
        </div>
      ))}
    </div>
  )
}
