import { Banner, Button, ButtonLink, Icon } from '../../../components/ui'
import { countOf } from '../../../lib/plural'
import type { AuthoringCourse } from '../../data/authoring'
import type { Resource } from '../../useResource'
import styles from './CourseEditor.module.css'
import { describeItem, type ChecklistItem, type FixTarget } from './publication-checklist'

/*
 * WP-4: on the Publish tab, what a draft still needs before it can be proposed, with a way to each
 * place; and, for the approver, what they are about to publish.
 */

export function PublicationChecklist({
  course,
  checklist,
  unjoinable,
  quizPath,
  onFix,
}: {
  course: AuthoringCourse
  /** `null` data: the database has no checklist yet (before migration 0042). */
  checklist: Resource<ChecklistItem[] | null>
  /** Nobody could join the course as it is (Q-08-7); the panel says so below, so never "nothing is missing". */
  unjoinable: boolean
  quizPath: (lessonId: string) => string
  onFix: (target: FixTarget) => void
}) {
  if (checklist.state === 'ready' && checklist.data === null) return null
  const items = checklist.state === 'ready' ? (checklist.data ?? []) : []

  return (
    <section className={styles.stack} aria-labelledby="ready-heading">
      <h3 id="ready-heading" className="text-card-sm">
        Ready to publish
      </h3>
      <div role="status">
        {checklist.state === 'loading' ? <p className={styles.muted}>Checking what is left to do…</p> : null}
        {checklist.state === 'ready' && items.length === 0 && unjoinable ? <p>One thing left to do: change how learners join, as explained below.</p> : null}
        {checklist.state === 'ready' && items.length === 0 && !unjoinable ? (
          <p className={styles.readyLine}>
            <Icon name="checkCircle" size={20} /> Nothing is missing. You can propose this course.
          </p>
        ) : null}
        {items.length > 0 ? <p>{countOf(items.length, 'thing')} left to do before this course can be proposed.</p> : null}
      </div>
      {checklist.state === 'error' ? (
        <Banner
          tone="warning"
          action={
            <Button variant="secondary" size="sm" onClick={checklist.reload}>
              Check again
            </Button>
          }
        >
          We couldn’t check what is left to do. You can still propose the course: you’ll be told if something is missing.
        </Banner>
      ) : null}
      {items.length > 0 ? (
        <ul className={styles.checklist} aria-label="Left to do">
          {items.map((item, index) => {
            const { text, action, about, target } = describeItem(item, course.visibility === 'public')
            const label = (
              <>
                {action}
                {about ? <span className="visually-hidden"> {about}</span> : null}
              </>
            )
            return (
              <li key={`${item.code}:${item.lessonId ?? item.moduleId ?? ''}:${index}`}>
                <span>{text}</span>
                {target?.to === 'quiz' ? (
                  <ButtonLink variant="text" size="sm" to={quizPath(target.lessonId)}>
                    {label}
                  </ButtonLink>
                ) : target ? (
                  <Button variant="text" size="sm" onClick={() => onFix(target)}>
                    {label}
                  </Button>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}
      {course.summary.trim() === '' ? (
        <div className={styles.reminder}>
          <p className={styles.muted}>Optional: add a summary, so learners know what the course covers.</p>
          <Button variant="text" size="sm" onClick={() => onFix({ to: 'details', field: 'summary' })}>
            Add a summary
          </Button>
        </div>
      ) : null}
    </section>
  )
}

/** What the approver is about to publish. `previewPath` only for people who may read the content. */
export function ApprovalSummary({ course, previewPath }: { course: AuthoringCourse; previewPath: string | null }) {
  const lessons = course.modules.flatMap((m) => m.lessons)
  const count = (type: string) => lessons.filter((l) => l.type === type).length
  const kinds = [
    [count('reading'), 'reading'],
    [count('video'), 'video'],
    [count('quiz'), 'quiz', 'quizzes'],
  ] as Array<[number, string, string?]>
  const mix = kinds.filter(([n]) => n > 0).map(([n, one, many]) => countOf(n, one, many)).join(', ')

  return (
    <section className={styles.stack} aria-labelledby="approval-heading">
      <h3 id="approval-heading" className="text-card-sm">
        What you are approving
      </h3>
      <dl className={styles.facts}>
        <div>
          <dt>Modules</dt>
          <dd>{course.modules.length}</dd>
        </div>
        <div>
          <dt>Lessons</dt>
          <dd>
            {lessons.length}
            {mix ? ` (${mix})` : ''}
          </dd>
        </div>
        <div>
          <dt>Who can find it</dt>
          <dd>{course.visibility === 'public' ? 'Everyone, in the public catalog' : 'Organization members only'}</dd>
        </div>
        <div>
          <dt>How learners join</dt>
          <dd>{course.enrollmentPolicy === 'open' ? 'Anyone signed in can enroll' : 'Assigned by an Organization Admin'}</dd>
        </div>
      </dl>
      {previewPath ? (
        <div>
          <ButtonLink to={previewPath} variant="secondary" size="sm">
            Preview as learner
          </ButtonLink>
        </div>
      ) : (
        <p className={styles.muted}>Only the organization’s own admins and course staff can open the lessons.</p>
      )}
    </section>
  )
}
