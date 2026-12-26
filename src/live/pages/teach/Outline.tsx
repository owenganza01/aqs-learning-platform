import { useEffect, useState, type DragEvent } from 'react'
import { ActionMenu, Button, FormDialog, Icon, TextField, highImpact, useConfirm, useTextPrompt } from '../../../components/ui'
import { cx } from '../../../lib/cx'
import { countOf } from '../../../lib/plural'
import { ActionFeedback } from '../../components/States'
import { authoring, type AuthoringCourse, type AuthoringLesson, type AuthoringModule } from '../../data/authoring'
import type { LessonType } from '../../data/learning'
import { LESSON_TYPE_LABEL } from '../../learner-model'
import { useUnsavedChanges } from '../../unsaved-context'
import { useAction } from '../../useResource'
import { LESSON_ICON } from './course-words'
import styles from './Workspace.module.css'

/*
 * The course outline (Figma page 12, J1, J8, J9 and J10): one line for each lesson with its kind and what it
 * still needs, and one menu for each module and lesson. Items can be dragged; every move is also in the menu, so
 * nothing needs a pointer (WCAG 2.5.7). After a move the outline says where the item is, and focus stays on its
 * menu button, also when the lesson went to another module. Every change is a checked database function.
 */

const menuId = (id: string) => `outline-menu-${id}`
/** Above this many lessons, only the module being worked on starts open. */
const SHOW_ALL = 12

function moved<T>(list: T[], from: number, to: number): T[] {
  const next = list.slice()
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

type Dragged = { kind: 'module' | 'lesson'; id: string }
/** Where a dragged item would go: before `index` in the list as it is now. */
type DropAt = { moduleId: string | null; index: number }

export function Outline({
  course,
  editable,
  lockedReason,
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
  /** Why nothing here can be changed, or null. */
  lockedReason: string | null
  selectedId: string | null
  /** What a lesson still needs before the course can be proposed, or null. */
  statusOf: (lessonId: string) => string | null
  /** The module a lesson is being added to. */
  adding: string | null
  onAdding: (moduleId: string | null) => void
  onSelect: (lessonId: string) => void
  /** A new lesson opens at once. */
  onLessonAdded: (lessonId: string) => void
  onChanged: () => void
}) {
  const { confirm, dialog } = useConfirm()
  const { ask, dialog: nameDialog } = useTextPrompt()
  const [moving, setMoving] = useState<{ lesson: AuthoringLesson; from: AuthoringModule } | null>(null)
  const run = useAction(async (work: () => Promise<unknown>) => {
    await work()
    onChanged()
  })
  const lessonCount = course.modules.reduce((n, m) => n + m.lessons.length, 0)
  const addingTo = course.modules.find((m) => m.id === adding) ?? null

  // Which modules are open: what the person chose, or by default all of them in a short course and the one
  // being worked on in a long one. Opening a lesson always shows its module.
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const current = course.modules.find((m) => m.lessons.some((l) => l.id === selectedId))?.id ?? course.modules[0]?.id
  const isOpen = (id: string) => toggled[id] ?? (lessonCount <= SHOW_ALL || id === current)
  const [shownFor, setShownFor] = useState(selectedId)
  if (shownFor !== selectedId) {
    setShownFor(selectedId)
    if (current && toggled[current] === false) setToggled((t) => ({ ...t, [current]: true }))
  }

  // ---- Moves -----------------------------------------------------------------------------------------------
  const [pending, setPending] = useState<{ id: string; before: AuthoringCourse; focus: boolean } | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [focusTo, setFocusTo] = useState<{ id: string } | null>(null)
  const busy = run.busy || pending !== null

  async function saveMove(id: string, focus: boolean, work: () => Promise<unknown>) {
    if (busy) return
    setAnnouncement('')
    setPending({ id, before: course, focus })
    if (!(await run.run(work)).ok) setPending(null) // refused: the order is as it was
  }
  // Said once the reloaded outline shows the result. Adjusted during render, as React recommends for state
  // that follows a prop; the effect below only moves focus.
  if (pending && course !== pending.before) {
    const parent = course.modules.find((m) => m.lessons.some((l) => l.id === pending.id))
    const list: Array<{ id: string; title: string }> = parent ? parent.lessons : course.modules
    const index = list.findIndex((item) => item.id === pending.id)
    setPending(null)
    if (index >= 0) {
      setAnnouncement(`${list[index].title} moved to position ${index + 1} of ${list.length}${parent ? ` in ${parent.title}` : ''}.`)
      if (parent && !isOpen(parent.id)) setToggled((t) => ({ ...t, [parent.id]: true }))
      if (pending.focus) setFocusTo({ id: pending.id })
    }
  }
  useEffect(() => {
    if (focusTo) document.getElementById(menuId(focusTo.id))?.focus()
  }, [focusTo])

  const moveModule = (from: number, to: number, focus: boolean) =>
    saveMove(course.modules[from].id, focus, () => authoring.reorderModules(course.id, moved(course.modules, from, to).map((m) => m.id)))
  const moveLesson = (module: AuthoringModule, from: number, to: number, focus: boolean) =>
    saveMove(module.lessons[from].id, focus, () => authoring.reorderLessons(module.id, moved(module.lessons, from, to).map((l) => l.id)))
  const moveTo = (lessonId: string, target: AuthoringModule, index: number, focus: boolean) =>
    saveMove(lessonId, focus, async () => {
      await authoring.moveLesson(lessonId, target.id)
      if (index >= target.lessons.length) return
      const ids = target.lessons.map((l) => l.id)
      ids.splice(index, 0, lessonId)
      await authoring.reorderLessons(target.id, ids)
    })

  // ---- Dragging --------------------------------------------------------------------------------------------
  const [dragged, setDragged] = useState<Dragged | null>(null)
  const [dropAt, setDropAt] = useState<DropAt | null>(null)
  const endDrag = () => {
    setDragged(null)
    setDropAt(null)
  }
  const source = (kind: Dragged['kind'], id: string) =>
    editable
      ? {
          draggable: true,
          onDragStart: (event: DragEvent) => {
            event.stopPropagation()
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('text/plain', id)
            setDragged({ kind, id })
          },
          onDragEnd: endDrag,
        }
      : {}
  const target = (kind: Dragged['kind'], at: (event: DragEvent) => DropAt) =>
    dragged?.kind === kind && !busy
      ? {
          onDragOver: (event: DragEvent) => {
            event.preventDefault()
            event.stopPropagation()
            event.dataTransfer.dropEffect = 'move'
            const next = at(event)
            if (next.moduleId !== dropAt?.moduleId || next.index !== dropAt?.index) setDropAt(next)
          },
          onDrop: (event: DragEvent) => {
            event.preventDefault()
            event.stopPropagation()
            drop(at(event))
          },
        }
      : {}
  const half = (event: DragEvent, index: number) => {
    const box = event.currentTarget.getBoundingClientRect()
    return event.clientY > box.top + box.height / 2 ? index + 1 : index
  }
  function drop(at: DropAt) {
    const item = dragged
    endDrag()
    if (!item) return
    if (item.kind === 'module') {
      const from = course.modules.findIndex((m) => m.id === item.id)
      const to = at.index > from ? at.index - 1 : at.index
      if (from >= 0 && to !== from) void moveModule(from, to, false)
      return
    }
    const module = course.modules.find((m) => m.id === at.moduleId)
    if (!module) return
    const from = module.lessons.findIndex((l) => l.id === item.id)
    if (from === -1) return void moveTo(item.id, module, at.index, false)
    const to = at.index > from ? at.index - 1 : at.index
    if (to !== from) void moveLesson(module, from, to, false)
  }

  // ---- Adding ----------------------------------------------------------------------------------------------
  async function addModule() {
    const first = course.modules.length === 0
    const title = await ask({ title: 'Add a module', label: 'Module title', confirmLabel: 'Add module', maxLength: 200 })
    if (!title) return
    await run.run(async () => {
      const id = await authoring.addModule(course.id, title)
      setToggled((t) => ({ ...t, [id]: true }))
      if (first) onAdding(id)
    })
  }

  return (
    <>
      {/* Outside the outline: a phone hides it while the first steps or a lesson are shown, and a dialog in it too. */}
      {dialog}
      {nameDialog}
      {addingTo && editable ? (
        <AddLessonDialog
          module={addingTo}
          onCancel={() => onAdding(null)}
          onAdded={(id) => {
            onAdding(null)
            setToggled((t) => ({ ...t, [addingTo.id]: true }))
            onLessonAdded(id)
            onChanged()
          }}
        />
      ) : null}
      {moving ? (
        <MoveLessonDialog
          lesson={moving.lesson}
          modules={course.modules.filter((m) => m.id !== moving.from.id)}
          onCancel={() => setMoving(null)}
          onMove={(module) => {
            setMoving(null)
            void moveTo(moving.lesson.id, module, module.lessons.length, true)
          }}
        />
      ) : null}
      <section aria-label="Course modules" className={styles.outline}>
        <div className={styles.outlineTop}>
          <h2 className={styles.outlineTitle}>Outline</h2>
          <p className={styles.quiet}>{`${countOf(course.modules.length, 'module')}, ${countOf(lessonCount, 'lesson')}`}</p>
        </div>
        {lockedReason ? <p className={styles.locked}>{lockedReason}</p> : null}
        <ActionFeedback error={run.error} />
        <p role="status" aria-atomic="true" className="visually-hidden">
          {announcement}
        </p>

        {course.modules.length === 0 ? <p className={cx(styles.quiet, styles.outlineEmpty)}>Your modules and lessons appear here.</p> : null}
        <ol className={styles.modules}>
          {course.modules.map((module, moduleIndex) => {
            const open = isOpen(module.id)
            const waiting = module.lessons.filter((l) => statusOf(l.id)).length
            return (
              <li
                key={module.id}
                className={styles.module}
                data-drop={dragged?.kind === 'module' && dropAt?.index === moduleIndex ? 'before' : dragged?.kind === 'module' && dropAt?.index === moduleIndex + 1 && moduleIndex === course.modules.length - 1 ? 'after' : undefined}
                {...target('module', (event) => ({ moduleId: null, index: half(event, moduleIndex) }))}
              >
                <div className={styles.moduleRow} data-dragged={dragged?.id === module.id || undefined} {...source('module', module.id)} {...target('lesson', () => ({ moduleId: module.id, index: 0 }))}>
                  <button type="button" className={styles.moduleToggle} aria-expanded={open} aria-controls={`module-lessons-${module.id}`} onClick={() => setToggled((t) => ({ ...t, [module.id]: !open }))}>
                    <Icon name={open ? 'chevronDown' : 'chevronRight'} size={16} />
                    <span className={styles.moduleName}>
                      {moduleIndex + 1}. {module.title}
                      {!open && waiting > 0 ? <span className={styles.state}>{countOf(waiting, 'lesson')} not finished</span> : null}
                    </span>
                  </button>
                  {editable ? (
                    <ActionMenu
                      id={menuId(module.id)}
                      label={`Actions for the module ${module.title}`}
                      items={[
                        { label: 'Add a lesson', onSelect: () => onAdding(module.id) },
                        {
                          label: 'Rename',
                          onSelect: async () => {
                            const title = await ask({ title: 'Rename module', label: 'Module title', initial: module.title, confirmLabel: 'Rename', maxLength: 200 })
                            if (title && title !== module.title) void run.run(() => authoring.renameModule(module.id, title))
                          },
                        },
                        { label: 'Move up', disabled: moduleIndex === 0, reason: 'It is the first module.', onSelect: () => void moveModule(moduleIndex, moduleIndex - 1, true) },
                        { label: 'Move down', disabled: moduleIndex === course.modules.length - 1, reason: 'It is the last module.', onSelect: () => void moveModule(moduleIndex, moduleIndex + 1, true) },
                        {
                          label: 'Delete module…',
                          tone: 'danger',
                          onSelect: async () => {
                            const ok = await confirm(
                              highImpact({
                                title: `Delete the module “${module.title}”?`,
                                happens: module.lessons.length > 0 ? `Its ${countOf(module.lessons.length, 'lesson')} ${module.lessons.length === 1 ? 'is' : 'are'} deleted with it, with their content, files and quizzes.` : 'It has no lessons.',
                                kept: 'The other modules and lessons are kept.',
                                canUndo: false,
                                confirmLabel: 'Delete module',
                              }),
                            )
                            if (ok) void run.run(() => authoring.deleteModule(module.id))
                          },
                        },
                      ]}
                    />
                  ) : null}
                </div>

                <div id={`module-lessons-${module.id}`} hidden={!open}>
                  <ul className={styles.lessons}>
                    {module.lessons.map((lesson, lessonIndex) => {
                      const status = statusOf(lesson.id)
                      const sample = lesson.isPreview ? 'Free sample' : lesson.previewRequested ? 'Free sample requested' : null
                      const here = dragged?.kind === 'lesson' && dropAt?.moduleId === module.id
                      return (
                        <li
                          key={lesson.id}
                          className={styles.lessonRow}
                          data-current={lesson.id === selectedId || undefined}
                          data-dragged={dragged?.id === lesson.id || undefined}
                          data-drop={here && dropAt.index === lessonIndex ? 'before' : here && dropAt.index === lessonIndex + 1 && lessonIndex === module.lessons.length - 1 ? 'after' : undefined}
                          {...source('lesson', lesson.id)}
                          {...target('lesson', (event) => ({ moduleId: module.id, index: half(event, lessonIndex) }))}
                        >
                          <button type="button" className={styles.lessonButton} aria-current={lesson.id === selectedId ? 'true' : undefined} onClick={() => onSelect(lesson.id)}>
                            <Icon name={LESSON_ICON[lesson.type]} size={16} />
                            <span className={styles.lessonName}>
                              {lesson.title}
                              <span className="visually-hidden">, {LESSON_TYPE_LABEL[lesson.type].toLowerCase()}</span>
                              {status ? <span className={styles.state}>{status}</span> : null}
                              {sample ? <span className={styles.sample}>{sample}</span> : null}
                            </span>
                          </button>
                          {editable ? (
                            <ActionMenu
                              id={menuId(lesson.id)}
                              label={`Actions for ${lesson.title}`}
                              items={[
                                {
                                  label: 'Rename',
                                  onSelect: async () => {
                                    const title = await ask({ title: 'Rename lesson', label: 'Lesson title', initial: lesson.title, confirmLabel: 'Rename', maxLength: 200 })
                                    if (title && title !== lesson.title) void run.run(() => authoring.renameLesson(lesson.id, title))
                                  },
                                },
                                { label: 'Move up', disabled: lessonIndex === 0, reason: 'It is the first in its module.', onSelect: () => void moveLesson(module, lessonIndex, lessonIndex - 1, true) },
                                { label: 'Move down', disabled: lessonIndex === module.lessons.length - 1, reason: 'It is the last in its module.', onSelect: () => void moveLesson(module, lessonIndex, lessonIndex + 1, true) },
                                { label: 'Move to another module…', disabled: course.modules.length < 2, reason: 'The course has one module.', onSelect: () => setMoving({ lesson, from: module }) },
                                {
                                  label: 'Delete lesson…',
                                  tone: 'danger',
                                  onSelect: async () => {
                                    const ok = await confirm(
                                      highImpact({
                                        title: `Delete the lesson “${lesson.title}”?`,
                                        happens: 'It is removed from the course with its content, files and quiz.',
                                        kept: 'The rest of the course is kept.',
                                        canUndo: false,
                                        confirmLabel: 'Delete lesson',
                                      }),
                                    )
                                    if (ok) void run.run(() => authoring.deleteLesson(lesson.id))
                                  },
                                },
                              ]}
                            />
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                  {editable ? (
                    <button type="button" id={`add-lesson-${module.id}`} className={styles.addLesson} onClick={() => onAdding(module.id)} {...target('lesson', () => ({ moduleId: module.id, index: module.lessons.length }))}>
                      <Icon name="plus" size={16} />
                      Add lesson<span className="visually-hidden"> to {module.title}</span>
                    </button>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ol>

        {editable && course.modules.length > 0 ? (
          <button type="button" id="add-module" className={styles.addModule} onClick={() => void addModule()}>
            <Icon name="plus" size={16} />
            Add module
          </button>
        ) : null}
      </section>
    </>
  )
}

const KINDS: Array<{ value: LessonType; label: string; text: string }> = [
  { value: 'reading', label: 'Reading', text: 'Text to read, with files if you need them.' },
  { value: 'video', label: 'Video', text: 'A video with captions and a short description.' },
  { value: 'quiz', label: 'Quiz', text: 'Questions with a pass mark.' },
]

function AddLessonDialog({ module, onCancel, onAdded }: { module: AuthoringModule; onCancel: () => void; onAdded: (id: string) => void }) {
  const [kind, setKind] = useState<LessonType>('reading')
  const [title, setTitle] = useState('')
  // The dialog can't be left by a link, but Back and a refresh still discard a typed title.
  const release = useUnsavedChanges(title.trim() !== '')
  const add = useAction(async () => {
    const id = await authoring.addLesson(module.id, title.trim(), kind)
    release() // Saved: opening the new lesson must not ask about this title.
    onAdded(id)
  })
  return (
    <FormDialog title={`Add a lesson to “${module.title}”`} submitLabel="Add lesson" busy={add.busy} disabled={!title.trim()} onSubmit={() => void add.run()} onCancel={onCancel}>
      <fieldset className={styles.choices}>
        <legend className={styles.legend}>What kind of lesson?</legend>
        {KINDS.map((option) => (
          <label key={option.value} className={styles.choice}>
            <input type="radio" name="lesson-kind" value={option.value} checked={kind === option.value} autoFocus={option.value === 'reading'} onChange={() => setKind(option.value)} />
            <Icon name={LESSON_ICON[option.value]} size={20} />
            <span>
              <strong>{option.label}</strong>
              <span className={styles.quiet}>{option.text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <TextField id="new-lesson-title" label="Lesson title" value={title} maxLength={200} required onChange={(e) => setTitle(e.target.value)} />
      <ActionFeedback error={add.error} />
    </FormDialog>
  )
}

function MoveLessonDialog({ lesson, modules, onCancel, onMove }: { lesson: AuthoringLesson; modules: AuthoringModule[]; onCancel: () => void; onMove: (module: AuthoringModule) => void }) {
  const [chosen, setChosen] = useState(modules[0]?.id ?? '')
  return (
    <FormDialog
      title={`Move “${lesson.title}”`}
      description="It goes to the end of the module you choose, with everything in it."
      submitLabel="Move lesson"
      disabled={!chosen}
      onSubmit={() => {
        const module = modules.find((m) => m.id === chosen)
        if (module) onMove(module)
      }}
      onCancel={onCancel}
    >
      <fieldset className={styles.choices}>
        <legend className={styles.legend}>Move to</legend>
        {modules.map((module, index) => (
          <label key={module.id} className={styles.choice}>
            <input type="radio" name="move-to" value={module.id} checked={chosen === module.id} autoFocus={index === 0} onChange={() => setChosen(module.id)} />
            <span>
              <strong>{module.title}</strong>
              <span className={styles.quiet}>{countOf(module.lessons.length, 'lesson')}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </FormDialog>
  )
}

/** A draft without lessons (J8): one next step. The new lesson then opens by itself. */
export function FirstSteps({ course, onAdding, onChanged }: { course: AuthoringCourse; onAdding: (moduleId: string) => void; onChanged: () => void }) {
  const [title, setTitle] = useState('')
  useUnsavedChanges(title.trim() !== '', 'lesson')
  const first = course.modules[0] ?? null
  const add = useAction(async () => {
    const id = await authoring.addModule(course.id, title.trim())
    setTitle('')
    onAdding(id)
    onChanged()
  })
  return (
    <section aria-label="First steps" className={cx(styles.panel, styles.firstSteps)}>
      <p className={styles.quiet}>{first ? 'Step 2 of 2' : 'Step 1 of 2'}</p>
      <h2 className={styles.panelTitle}>{first ? 'Add your first lesson' : 'Start with a module'}</h2>
      <p className={styles.panelText}>
        {first ? 'A lesson is something to read, a video or a quiz. It opens here as soon as you add it.' : 'A module groups lessons, such as a topic or a week. You can rename, move or delete it later.'}
      </p>
      {first ? (
        <div>
          <Button iconStart="plus" onClick={() => onAdding(first.id)}>
            Add a lesson to {first.title}
          </Button>
        </div>
      ) : (
        <form
          className={styles.stack}
          onSubmit={(event) => {
            event.preventDefault()
            if (title.trim()) void add.run()
          }}
        >
          <TextField id="new-module" label="Module title" hint="For example: Everyday threats" value={title} required maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          <ActionFeedback error={add.error} />
          <div>
            <Button type="submit" loading={add.busy}>
              Add module
            </Button>
          </div>
        </form>
      )}
    </section>
  )
}
