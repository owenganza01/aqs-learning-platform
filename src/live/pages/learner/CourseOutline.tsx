import { useId, useState } from 'react'
import { Link } from 'react-router'
import { Button, Icon, type IconName } from '../../../components/ui'
import { cx } from '../../../lib/cx'
import { countOf } from '../../../lib/plural'
import { LessonText } from '../../components/LessonText'
import type { LessonType, OutlineModule } from '../../data/learning'
import { LESSON_TYPE_LABEL, lessonHref } from '../../learner-model'
import styles from './CourseOutline.module.css'

const LESSON_ICON: Record<LessonType, IconName> = { reading: 'reading', video: 'video', quiz: 'quiz' }

/*
 * The course's modules and lessons on the course page (Figma page 12, L1 and L2). Several modules can be
 * open at once. For a learner of the course every lesson is a link that shows its state, and the module
 * with the next lesson is the one that starts open; for everyone else it is a plain list, with a preview
 * where the author allows one.
 */
export function CourseOutline({
  courseId,
  modules,
  mine,
  previews = new Map(),
}: {
  courseId: string
  modules: OutlineModule[]
  mine?: { done: ReadonlySet<string>; nextId: string | null }
  previews?: Map<string, string>
}) {
  const baseId = useId()
  const [openIds, setOpenIds] = useState<string[]>(() => {
    const start = modules.find((m) => m.lessons.some((l) => l.id === mine?.nextId)) ?? modules[0]
    return start ? [start.id] : []
  })
  const [openPreview, setOpenPreview] = useState<string | null>(null)
  const allOpen = modules.every((m) => openIds.includes(m.id))

  return (
    <section aria-labelledby={`${baseId}-heading`}>
      <div className={styles.head}>
        <h2 className={styles.heading} id={`${baseId}-heading`}>
          Course content
        </h2>
        {modules.length > 1 ? (
          <Button variant="text" size="sm" onClick={() => setOpenIds(allOpen ? [] : modules.map((m) => m.id))}>
            {allOpen ? 'Collapse all' : 'Expand all'}
          </Button>
        ) : null}
      </div>
      <ol className={styles.modules}>
        {modules.map((module, index) => {
          const isOpen = openIds.includes(module.id)
          const panelId = `${baseId}-${module.id}`
          const total = module.lessons.length
          const finished = mine ? module.lessons.filter((l) => mine.done.has(l.id)).length : 0
          return (
            <li key={module.id}>
              <h3 className={styles.moduleHeading}>
                <button
                  type="button"
                  className={styles.moduleButton}
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => setOpenIds((ids) => (isOpen ? ids.filter((id) => id !== module.id) : [...ids, module.id]))}
                >
                  <Icon name={isOpen ? 'chevronUp' : 'chevronDown'} size={20} className={styles.chevron} />
                  <span className={styles.moduleText}>
                    <span className={styles.moduleTitle}>
                      <span className="visually-hidden">Module </span>
                      {index + 1}. {module.title}
                    </span>
                    <span className={styles.moduleMeta}>{mine ? `${finished} of ${countOf(total, 'lesson')} done` : countOf(total, 'lesson')}</span>
                  </span>
                  {mine && total > 0 && finished === total ? <DoneMark /> : null}
                </button>
              </h3>
              <ul id={panelId} className={styles.lessons} hidden={!isOpen}>
                {module.lessons.map((lesson) => {
                  const preview = previews.get(lesson.id)
                  const isNext = lesson.id === mine?.nextId
                  return (
                    <li key={lesson.id} className={cx(styles.lesson, isNext && styles.lessonNext)}>
                      {mine ? (
                        mine.done.has(lesson.id) ? <DoneMark label="Completed" /> : <span className={styles.ring} aria-hidden="true" />
                      ) : (
                        <Icon name={LESSON_ICON[lesson.type]} size={18} className={styles.kindIcon} />
                      )}
                      <span className={styles.lessonTitle}>
                        {mine ? <Link to={lessonHref(courseId, lesson)}>{lesson.title}</Link> : lesson.title}
                      </span>
                      {isNext ? <span className={styles.next}>Up next</span> : null}
                      {preview !== undefined ? (
                        <Button variant="text" size="sm" aria-expanded={openPreview === lesson.id} onClick={() => setOpenPreview(openPreview === lesson.id ? null : lesson.id)}>
                          Preview
                          <span className="visually-hidden"> {lesson.title}</span>
                        </Button>
                      ) : null}
                      <span className={styles.kind}>{LESSON_TYPE_LABEL[lesson.type]}</span>
                      {preview !== undefined && openPreview === lesson.id ? (
                        <div className={styles.preview}>
                          <LessonText body={preview} />
                        </div>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function DoneMark({ label }: { label?: string }) {
  return (
    <span className={styles.done}>
      <Icon name="check" size={14} strokeWidth={2.5} label={label} />
    </span>
  )
}
