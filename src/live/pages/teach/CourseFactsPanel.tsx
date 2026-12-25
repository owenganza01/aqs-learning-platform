import { useState } from 'react'
import { Button, Card, CardHeader, Select, TextArea, TextField } from '../../../components/ui'
import { CATEGORY_STYLES } from '../../components/CourseArtwork/course-cover'
import { ActionFeedback } from '../../components/States'
import { COURSE_LEVELS, readingMinutes } from '../../course-presentation'
import { authoring, type AuthoringCourse } from '../../data/authoring'
import { useUnsavedChanges } from '../../unsaved-context'
import { useDraft } from '../../useDraft'
import { useAction } from '../../useResource'
import styles from './CourseEditor.module.css'

/*
 * The line on the card (0039), subject, level, time and outcomes (0046; Figma page 12, screen F). A draft: whoever may edit it. A published
 * course: its Organization Admins (or Platform Admins for platform courses), while everything else stays frozen.
 */
export function CourseFactsPanel({ course, canEdit, isOwnerAdmin, onChanged }: { course: AuthoringCourse; canEdit: boolean; /** Only an admin of the course's owner may set the line on the card (0039). */ isOwnerAdmin: boolean; onChanged: () => void }) {
  const { draft, dirty, edit, markSaved } = useDraft({
    tagline: course.tagline ?? '',
    category: course.category ?? '',
    level: course.level ?? '',
    minutes: course.durationMinutes ? String(course.durationMinutes) : '',
    outcomes: course.outcomes.join('\n'),
  })
  useUnsavedChanges(canEdit && dirty)
  const [saved, setSaved] = useState<string | null>(null)
  const change = (changes: Partial<typeof draft>) => {
    setSaved(null)
    edit(changes)
  }
  const outcomes = draft.outcomes.split('\n').map((line) => line.trim()).filter(Boolean)
  const minutes = draft.minutes.trim() === '' ? null : Number(draft.minutes)
  const minutesError = minutes !== null && !(Number.isInteger(minutes) && minutes >= 1 && minutes <= 6000) ? 'Enter whole minutes, from 1 to 6000.' : undefined
  const outcomesError =
    outcomes.length > 12 ? `You have ${outcomes.length} outcomes. Keep the 12 that matter most.` : outcomes.some((o) => o.length < 3 || o.length > 300) ? 'Each outcome needs 3 to 300 characters.' : undefined
  const save = useAction(async () => {
    await authoring.setFacts(course.id, { category: draft.category, level: draft.level, durationMinutes: minutes, outcomes })
    if (isOwnerAdmin && draft.tagline.trim() !== (course.tagline ?? '')) await authoring.setTagline(course.id, draft.tagline.trim())
    markSaved(draft)
    setSaved('Facts saved.')
    onChanged()
  })
  const words = course.modules.flatMap((m) => m.lessons).reduce((n, l) => n + (l.body.trim() ? l.body.trim().split(/\s+/).length : 0), 0)
  const reading = readingMinutes(words)
  const subjects = Object.keys(CATEGORY_STYLES)
  if (course.category && !subjects.includes(course.category)) subjects.push(course.category)

  return (
    <Card as="section" padding="md" aria-label="Course facts">
      <CardHeader title="Course facts" subtitle="Shown on the course card and page, and used to find the course." headingLevel="h2" size="md" />
      <ActionFeedback error={save.error} success={saved} />
      <form
        className={styles.stack}
        onSubmit={(event) => {
          event.preventDefault()
          if (!minutesError && !outcomesError) void save.run()
        }}
      >
        <TextField id="course-tagline" label="One line about the course" value={draft.tagline} maxLength={160} disabled={!canEdit || !isOwnerAdmin} hint={canEdit && !isOwnerAdmin ? 'Shown under the title. An admin sets it.' : 'Shown under the title. 160 characters at most.'} onChange={(e) => change({ tagline: e.target.value })} />
        <Select id="course-category" label="Subject" value={draft.category} disabled={!canEdit} onChange={(e) => change({ category: e.target.value })} options={[{ value: '', label: 'Not set' }, ...subjects.map((name) => ({ value: name, label: name }))]} />
        <div className={styles.twoFields}>
          <Select id="course-level" label="Level" value={draft.level} disabled={!canEdit} onChange={(e) => change({ level: e.target.value })} options={[{ value: '', label: 'Not set' }, ...COURSE_LEVELS.map((name) => ({ value: name, label: name }))]} />
          <TextField id="course-minutes" label="Time to complete, in minutes" inputMode="numeric" value={draft.minutes} disabled={!canEdit} error={minutesError} onChange={(e) => change({ minutes: e.target.value })} />
        </div>
        {reading > 0 ? (
          <p className={styles.muted}>
            The lesson text takes about {reading === 1 ? '1 minute' : `${reading} minutes`} to read. Add time for videos, activities and the quiz.
          </p>
        ) : null}
        <TextArea id="course-outcomes" label="What learners will be able to do" rows={5} value={draft.outcomes} disabled={!canEdit} error={outcomesError} hint="One outcome per line, 12 at most." onChange={(e) => change({ outcomes: e.target.value })} />
        {canEdit ? (
          <div>
            <Button type="submit" variant="secondary" loading={save.busy} disabled={Boolean(minutesError || outcomesError)}>
              Save facts
            </Button>
          </div>
        ) : null}
      </form>
    </Card>
  )
}
