import { useEffect, useState } from 'react'
import { Badge, Button, Card, CardHeader, Icon, Select, TextField, highImpact, useConfirm, useTextPrompt } from '../../../components/ui'
import { countOf } from '../../../lib/plural'
import base from '../../../pages/InstructorCoursePage.module.css'
import { FocusOnOpen } from '../../components/FocusOnOpen'
import { ActionFeedback } from '../../components/States'
import { authoring, type AuthoringCourse } from '../../data/authoring'
import type { LessonType } from '../../data/learning'
import { LESSON_TYPE_LABEL } from '../../learner-model'
import { useUnsavedChanges } from '../../unsaved-context'
import { useAction } from '../../useResource'
import styles from './CourseEditor.module.css'

/*
 * Course outline (the "Modules" card of the approved course builder). Reordering uses Move up
 * and Move down buttons, which work by keyboard and screen reader; the design's drag handles
 * would need a pointer. Every change is a checked database function; the list reloads after it.
 *
 * UAT-D03 (audit of 24 December 2026): a move keeps keyboard focus on the moved item. The arrows are
 * no longer disabled while a move is saved (a disabled button drops focus to the page, and the next
 * key went to the hidden menu button); a second press waits instead. Once the reloaded outline shows
 * the new order, focus returns to the same arrow, or to the item's other arrow at the top or bottom,
 * and the outline's polite status message (ActionFeedback) says where the item now is.
 */

type Moved = { kind: 'module' | 'lesson'; id: string; to: number; by: -1 | 1; before: AuthoringCourse }

const arrowId = (id: string, dir: 'up' | 'down') => `outline-move-${id}-${dir}`

function move<T>(list: T[], index: number, by: -1 | 1): T[] {
  const next = list.slice()
  const [item] = next.splice(index, 1)
  next.splice(index + by, 0, item)
  return next
}

export function OutlinePanel({
  course,
  editable,
  isStaff = true,
  outlineOnly = false,
  selectedId,
  statusOf,
  adding,
  onAdding,
  onSelect,
  onLessonAdded,
  onChanged,
}: {
  course: AuthoringCourse
  editable: boolean
  /** Phase 3 (W32): says why the outline is locked. */
  isStaff?: boolean
  /** Sees the outline while the course waits for a decision, never the lessons themselves (L11 P3). */
  outlineOnly?: boolean
  selectedId: string | null
  /** WP-4: what a lesson still needs before the course can be proposed, or null. */
  statusOf: (lessonId: string) => string | null
  /** The module whose "Add lesson" form is open. */
  adding: string | null
  onAdding: (moduleId: string | null) => void
  onSelect: (lessonId: string) => void
  /** WP-4: a new lesson opens at once. */
  onLessonAdded: (lessonId: string) => void
  onChanged: () => void
}) {
  const [moduleTitle, setModuleTitle] = useState('')
  const [lessonTitle, setLessonTitle] = useState('')
  const [lessonType, setLessonType] = useState<LessonType>('reading')
  // CM3-1 (G16): one accessible confirmation instead of window.confirm.
  const { confirm, dialog } = useConfirm()
  const { ask, dialog: renameDialog } = useTextPrompt()
  const run = useAction(async (work: () => Promise<unknown>) => {
    await work()
    onChanged()
  })
  // WP-8: half-typed names are work too. The outline stays on screen while the open lesson changes.
  useUnsavedChanges(editable && (moduleTitle.trim() !== '' || (adding !== null && lessonTitle.trim() !== '')), 'lesson')
  const lessonCount = course.modules.reduce((n, m) => n + m.lessons.length, 0)
  const [moved, setMoved] = useState<Moved | null>(null)
  const [announcement, setAnnouncement] = useState('')

  async function reorder(kind: Moved['kind'], id: string, from: number, by: -1 | 1, save: () => Promise<unknown>) {
    if (run.busy || moved) return
    setAnnouncement('')
    setMoved({ kind, id, to: from + by, by, before: course })
    const done = await run.run(save)
    if (!done.ok) setMoved(null) // refused: the order is unchanged and focus never left the arrow
  }

  // Once the reloaded outline shows the new order (or a different one: changed elsewhere meanwhile),
  // announce where the item is and ask for focus. Adjusted during render, as React recommends for
  // state that follows a prop; the effect below only moves focus.
  const [focusTo, setFocusTo] = useState<{ id: string; dir: 'up' | 'down'; n: number } | null>(null)
  if (moved) {
    const parent = moved.kind === 'lesson' ? course.modules.find((m) => m.lessons.some((l) => l.id === moved.id)) : null
    const list: Array<{ id: string; title: string }> = moved.kind === 'module' ? course.modules : (parent?.lessons ?? [])
    const index = list.findIndex((item) => item.id === moved.id)
    if (index === -1) {
      setMoved(null) // the item is gone (changed elsewhere): nothing to return to
    } else if (index === moved.to || course !== moved.before) {
      setMoved(null)
      setAnnouncement(`${list[index].title} moved to position ${index + 1} of ${list.length}${parent ? ` in ${parent.title}` : ''}.`)
      setFocusTo((f) => ({ id: moved.id, dir: moved.by === -1 ? 'up' : 'down', n: (f?.n ?? 0) + 1 }))
    }
  }
  useEffect(() => {
    if (!focusTo) return
    // The same arrow, or the item's other arrow once it is first or last (a disabled button cannot hold focus).
    const preferred = document.getElementById(arrowId(focusTo.id, focusTo.dir)) as HTMLButtonElement | null
    const other = document.getElementById(arrowId(focusTo.id, focusTo.dir === 'up' ? 'down' : 'up')) as HTMLButtonElement | null
    ;(preferred && !preferred.disabled ? preferred : other)?.focus()
  }, [focusTo])
  const moving = run.busy || moved !== null

  return (
    <Card as="section" padding="md" aria-label="Course modules" className={base.outline}>
      {dialog}
      {renameDialog}
      <CardHeader
        title="Modules"
        subtitle={
          editable
            ? 'Use the arrows to reorder modules and lessons.'
            : outlineOnly
              ? "You can see this course's outline, but not its lesson text or files."
              : !isStaff
                ? 'You can’t edit this course because you aren’t one of its course staff.'
                : course.status !== 'draft'
                  ? 'The outline is locked because this course is no longer a draft.'
                  : 'The outline is locked while the course is not an editable draft.'
        }
        headingLevel="h2"
        size="md"
      />
      <p className={base.outlineCount}>{countOf(course.modules.length, 'module')}</p>
      <ActionFeedback error={run.error} success={announcement || null} />

      <ol className={base.moduleList}>
        {course.modules.map((module, moduleIndex) => (
          <li key={module.id}>
            <div className={styles.moduleRow}>
              <div className={`${base.moduleButton} ${styles.staticModule}`}>
                <span>{module.title}</span>
                <span className={base.moduleMeta}>{countOf(module.lessons.length, 'lesson')}</span>
              </div>
              {editable ? (
                <>
                  <button
                    type="button"
                    id={arrowId(module.id, 'up')}
                    className={styles.iconButton}
                    disabled={moduleIndex === 0}
                    aria-disabled={moving || undefined}
                    onClick={() => reorder('module', module.id, moduleIndex, -1, () => authoring.reorderModules(course.id, move(course.modules, moduleIndex, -1).map((m) => m.id)))}
                  >
                    <Icon name="chevronUp" size={16} label={`Move ${module.title} up`} />
                  </button>
                  <button
                    type="button"
                    id={arrowId(module.id, 'down')}
                    className={styles.iconButton}
                    disabled={moduleIndex === course.modules.length - 1}
                    aria-disabled={moving || undefined}
                    onClick={() => reorder('module', module.id, moduleIndex, 1, () => authoring.reorderModules(course.id, move(course.modules, moduleIndex, 1).map((m) => m.id)))}
                  >
                    <Icon name="chevronDown" size={16} label={`Move ${module.title} down`} />
                  </button>
                  <button
                    type="button"
                    className={styles.iconButton}
                    disabled={run.busy}
                    onClick={async () => {
                      const title = await ask({ title: 'Rename module', label: 'Module title', initial: module.title, confirmLabel: 'Rename', maxLength: 200 })
                      if (title && title !== module.title) void run.run(() => authoring.renameModule(module.id, title))
                    }}
                  >
                    <span aria-hidden="true">✎</span>
                    <span className="visually-hidden">Rename {module.title}</span>
                  </button>
                  <button
                    type="button"
                    className={styles.iconButton}
                    disabled={run.busy}
                    onClick={async () => {
                      const ok = await confirm(
                        highImpact({
                          title: `Delete the module “${module.title}”?`,
                          happens: 'Its lessons are deleted with it, with their content, files and quizzes.',
                          kept: 'The other modules and lessons are kept.',
                          canUndo: false,
                          confirmLabel: 'Delete module',
                        }),
                      )
                      if (ok) void run.run(() => authoring.deleteModule(module.id))
                    }}
                  >
                    <Icon name="close" size={16} label={`Delete ${module.title}`} />
                  </button>
                </>
              ) : null}
            </div>

            <ul className={base.lessonList}>
              {module.lessons.map((lesson, lessonIndex) => (
                <li key={lesson.id} className={styles.lessonRow}>
                  <button
                    type="button"
                    className={base.lessonButton}
                    aria-current={lesson.id === selectedId ? 'true' : undefined}
                    onClick={() => onSelect(lesson.id)}
                  >
                    <span className={base.lessonTitle}>{lesson.title}</span>
                    <span className={base.lessonMeta}>
                      {LESSON_TYPE_LABEL[lesson.type]}
                      {lesson.isPreview ? ' · Preview' : lesson.previewRequested ? ' · Preview requested' : ''}
                    </span>
                    {statusOf(lesson.id) ? (
                      <span>
                        <Badge tone="warning">{statusOf(lesson.id)}</Badge>
                      </span>
                    ) : null}
                  </button>
                  {editable ? (
                    <>
                      <button
                        type="button"
                        id={arrowId(lesson.id, 'up')}
                        className={styles.iconButton}
                        disabled={lessonIndex === 0}
                        aria-disabled={moving || undefined}
                        onClick={() => reorder('lesson', lesson.id, lessonIndex, -1, () => authoring.reorderLessons(module.id, move(module.lessons, lessonIndex, -1).map((l) => l.id)))}
                      >
                        <Icon name="chevronUp" size={16} label={`Move ${lesson.title} up`} />
                      </button>
                      <button
                        type="button"
                        id={arrowId(lesson.id, 'down')}
                        className={styles.iconButton}
                        disabled={lessonIndex === module.lessons.length - 1}
                        aria-disabled={moving || undefined}
                        onClick={() => reorder('lesson', lesson.id, lessonIndex, 1, () => authoring.reorderLessons(module.id, move(module.lessons, lessonIndex, 1).map((l) => l.id)))}
                      >
                        <Icon name="chevronDown" size={16} label={`Move ${lesson.title} down`} />
                      </button>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>

            {editable ? (
              adding === module.id ? (
                <form
                  className={styles.addForm}
                  onSubmit={async (event) => {
                    event.preventDefault()
                    await run.run(async () => {
                      const id = await authoring.addLesson(module.id, lessonTitle.trim(), lessonType)
                      setLessonTitle('')
                      onAdding(null)
                      onLessonAdded(id)
                    })
                  }}
                >
                  <FocusOnOpen target={`new-lesson-${module.id}`} />
                  <TextField id={`new-lesson-${module.id}`} label="Lesson title" value={lessonTitle} required maxLength={200} onChange={(e) => setLessonTitle(e.target.value)} />
                  <Select
                    id={`new-lesson-type-${module.id}`}
                    label="Lesson type"
                    value={lessonType}
                    onChange={(e) => setLessonType(e.target.value as LessonType)}
                    options={[
                      { value: 'reading', label: 'Reading' },
                      { value: 'video', label: 'Video' },
                      { value: 'quiz', label: 'Quiz' },
                    ]}
                  />
                  <div className={styles.row}>
                    <Button type="submit" size="sm" loading={run.busy}>
                      Add lesson
                    </Button>
                    <Button variant="text" size="sm" onClick={() => {
                      setLessonTitle('')
                      onAdding(null)
                    }}>
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <Button variant="text" size="sm" iconStart="plus" onClick={() => onAdding(module.id)}>
                  Add lesson<span className="visually-hidden"> to {module.title}</span>
                </Button>
              )
            ) : null}
          </li>
        ))}
      </ol>

      {editable ? (
        <form
          className={styles.addForm}
          onSubmit={async (event) => {
            event.preventDefault()
            const first = course.modules.length === 0
            await run.run(async () => {
              const id = await authoring.addModule(course.id, moduleTitle.trim())
              setModuleTitle('')
              if (first) onAdding(id)
            })
          }}
        >
          <TextField id="new-module" label="New module title" value={moduleTitle} required maxLength={200} onChange={(e) => setModuleTitle(e.target.value)} />
          <div>
            <Button type="submit" variant="neutral" size="sm" loading={run.busy}>
              Add module
            </Button>
          </div>
        </form>
      ) : null}
      <p className={base.outlineFooter}>{countOf(lessonCount, 'lesson')}</p>
    </Card>
  )
}
