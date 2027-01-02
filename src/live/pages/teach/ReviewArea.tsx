import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Banner, Button, ButtonLink, FormDialog, Icon, TextArea, TextField } from '../../../components/ui'
import { formatDate } from '../../../lib/format-date'
import { countOf } from '../../../lib/plural'
import { query } from '../../api'
import { ActionFeedback } from '../../components/States'
import { authoring, type AuthoringCourse, type AuthoringLesson } from '../../data/authoring'
import type { CaptionStatus } from '../../data/video'
import { useUnsavedChanges } from '../../unsaved-context'
import { useAction, useResource, type Resource } from '../../useResource'
import { CorrectionsPanel } from './CorrectionsPanel'
import { accessText } from './course-words'
import { describeItem, type ChecklistItem, type FixTarget } from './publication-checklist'
import styles from './Workspace.module.css'

/*
 * "Review and publish" (Figma page 12, J6, J7 and J12): where the course is, what is left with a way to each
 * place, then one main action. Staff propose; another approver approves or declines (L2, P1, P22, Q-07-3);
 * free samples are approved with it (P2). A published course takes corrections (P4), can be copied into a new
 * draft (P5) or archived (Q-07-10). Proposing stays possible while things are left: the database decides.
 */

/** What an approver decided about a proposal. */
export type Decision = 'approved' | 'declined'

const lessonsOf = (course: AuthoringCourse) => course.modules.flatMap((m) => m.lessons)

function lessonMix(course: AuthoringCourse): string {
  const count = (type: string) => lessonsOf(course).filter((l) => l.type === type).length
  const kinds: Array<[number, string, string?]> = [
    [count('reading'), 'reading'],
    [count('video'), 'video'],
    [count('quiz'), 'quiz', 'quizzes'],
  ]
  return kinds.filter(([n]) => n > 0).map(([n, one, many]) => countOf(n, one, many)).join(', ')
}

export function ReviewArea({
  course,
  userId,
  isStaff,
  canApprove,
  canPreview,
  canAssign,
  canArchive,
  canDecideCorrections,
  confirmsCaptions,
  captions,
  checklist,
  lesson,
  coursePath,
  onFix,
  onOpenLesson,
  onChanged,
  onReload,
  onDecided,
}: {
  course: AuthoringCourse
  userId: string
  isStaff: boolean
  canApprove: boolean
  /** May open the lessons, not only the outline (L11 P3). */
  canPreview: boolean
  canAssign: boolean
  canArchive: boolean
  canDecideCorrections: boolean
  confirmsCaptions: boolean
  captions: Resource<CaptionStatus[]>
  checklist: Resource<ChecklistItem[] | null>
  /** The lesson that was open, so a correction starts there. */
  lesson: AuthoringLesson | null
  coursePath: string
  onFix: (target: FixTarget) => void
  onOpenLesson: (lessonId: string) => void
  onChanged: () => void
  onReload: () => void
  /** Called once an approval or refusal is saved, before the course is read again. */
  onDecided: (decision: Decision) => void
}) {
  const [message, setMessage] = useState<string | null>(null)
  const run = useAction(async (work: () => Promise<unknown>, done: string) => {
    setMessage(null)
    await work()
    setMessage(done)
    onChanged()
  })
  const pending = course.status === 'draft' && course.publicationRequestedAt !== null
  const proposer = course.publicationRequestedBy === userId
  const deciding = pending && canApprove && !proposer
  // Approving a course is not writing it: a Platform Admin may do only the first for an organization's course.
  const canChange = isStaff || canDecideCorrections
  // Proposing or withdrawing replaces the button that was pressed; keyboard focus goes to its result instead of nowhere.
  const result = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (message && (document.activeElement === document.body || document.activeElement === null)) result.current?.focus()
  }, [message, pending])
  const uncertain = confirmsCaptions && captions.state === 'ready' ? lessonsOf(course).filter((l) => l.videoPath && captions.data.some((t) => t.lessonId === l.id && !t.confirmed)) : []
  const archivable = canArchive && (course.status === 'published' || (course.status === 'draft' && !pending))

  return (
    <div className={styles.columns}>
      <div className={styles.main}>
        <Stages course={course} pending={pending} />
        <div ref={result} tabIndex={-1} className={styles.result}>
          <ActionFeedback error={run.error} success={message} />
        </div>

        {uncertain.length > 0 ? (
          <section aria-labelledby="captions-to-check" className={styles.panel}>
            <h2 id="captions-to-check" className={styles.panelTitle}>
              {countOf(uncertain.length, 'video')} with captions to check
            </h2>
            <p className={styles.panelText}>Watch each one with its captions, then confirm them in the lesson.</p>
            <ul className={styles.tasks}>
              {uncertain.map((l) => (
                <li key={l.id}>
                  <Icon name="video" size={18} />
                  <span className={styles.fileText}>
                    <span className={styles.fileName}>{l.title}</span>
                  </span>
                  <Button variant="secondary" size="sm" onClick={() => onOpenLesson(l.id)}>
                    Check captions<span className="visually-hidden"> of {l.title}</span>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {course.status === 'draft' && !pending && isStaff ? <LeftToDo course={course} checklist={checklist} busy={run.busy} onFix={onFix} onPropose={() => void run.run(() => authoring.requestPublication(course.id), 'Proposed. Another approver decides.')} /> : null}
        {course.status === 'draft' && !pending && !isStaff ? (
          <section className={styles.panel}>
            <h2 className={styles.panelTitle}>Not waiting for a decision</h2>
            <p className={styles.panelText}>The course staff are working on this course. It appears here for a decision when they propose it.</p>
          </section>
        ) : null}

        {pending && !deciding ? (
          <section aria-labelledby="waiting" className={styles.panel}>
            <h2 id="waiting" className={styles.panelTitle}>
              Waiting for a decision
            </h2>
            <p className={styles.panelText}>The course is locked until it is approved, declined or withdrawn.</p>
            {canApprove && proposer ? <Banner tone="info">You proposed this course, so another approver must decide.</Banner> : null}
            {isStaff ? (
              <div>
                <Button variant="secondary" loading={run.busy} onClick={() => run.run(() => authoring.withdrawPublication(course.id), 'Request withdrawn. You can edit again.')}>
                  Withdraw the request
                </Button>
              </div>
            ) : null}
          </section>
        ) : null}

        {deciding ? <CheckBeforeDeciding course={course} seesNames={canAssign} previewPath={canPreview ? `${coursePath}/preview` : null} busy={run.busy} onApproveSample={(l) => void run.run(() => authoring.approvePreview(l.id), 'Free sample approved.')} /> : null}

        {course.status === 'published' ? (
          <section aria-labelledby="published" className={styles.panel}>
            <h2 id="published" className={styles.panelTitle}>
              Learners can take this course
            </h2>
            <p className={styles.panelText}>
              Its lessons are fixed, so everyone learns the same thing. {canChange ? 'Small mistakes are corrected below; larger changes need a new version.' : 'Only the organization’s own admins and course staff can correct it or make a new version.'}
            </p>
            {canAssign ? (
              <div>
                <ButtonLink to={`${coursePath}?tab=access#assign`}>Assign learners</ButtonLink>
              </div>
            ) : null}
          </section>
        ) : null}
        {course.status === 'archived' ? (
          <section aria-labelledby="archived" className={styles.panel}>
            <h2 id="archived" className={styles.panelTitle}>
              This course is archived
            </h2>
            <p className={styles.panelText}>It is closed to new learners. Enrolled learners keep read-only access.{canChange ? ' To use it again, make a new version.' : ''}</p>
          </section>
        ) : null}
        {course.status === 'published' && canChange ? <CorrectionsPanel course={course} lesson={lesson} isStaff={isStaff} canDecide={canDecideCorrections} canPropose={canChange} onApplied={onReload} /> : null}
        {course.status !== 'draft' && canChange ? <NewVersion course={course} coursePath={coursePath} /> : null}
      </div>

      <aside aria-label="Summary and other actions" className={styles.side}>
        {deciding ? (
          <Decide
            busy={run.busy}
            onApprove={() => run.run(() => authoring.approvePublication(course.id).then(() => onDecided('approved')), 'Course published.')}
            onDecline={(reason) => run.run(() => authoring.declinePublication(course.id, reason).then(() => onDecided('declined')), 'Request declined.')}
          />
        ) : (
          <section aria-labelledby="at-a-glance" className={styles.sideCard}>
            <h2 id="at-a-glance" className={styles.asideTitle}>
              At a glance
            </h2>
            <dl className={styles.glance}>
              <dt>Content</dt>
              <dd>
                {countOf(course.modules.length, 'module')}, {countOf(lessonsOf(course).length, 'lesson')}
              </dd>
              {lessonMix(course) ? (
                <>
                  <dt>Kinds of lesson</dt>
                  <dd>{lessonMix(course)}</dd>
                </>
              ) : null}
              <dt>Who can take it</dt>
              <dd>{accessText(course)}</dd>
            </dl>
          </section>
        )}
        {archivable ? <Archive course={course} onChanged={onReload} /> : null}
      </aside>
    </div>
  )
}

function Stages({ course, pending }: { course: AuthoringCourse; pending: boolean }) {
  const at = course.status === 'draft' ? (pending ? 1 : 0) : 2
  const stages = [
    { title: 'Draft', text: 'Course staff write it' },
    { title: 'Awaiting approval', text: 'Another approver checks it' },
    course.status === 'archived' ? { title: 'Archived', text: 'Closed to new learners' } : { title: 'Published', text: 'Learners can take it' },
  ]
  return (
    <ol className={styles.stages} aria-label="Where the course is">
      {stages.map((stage, index) => (
        <li key={stage.title} data-state={index < at ? 'done' : index === at ? 'now' : 'later'} aria-current={index === at ? 'step' : undefined}>
          <span className={styles.stepMark} aria-hidden="true">
            {index < at ? <Icon name="check" size={16} /> : index + 1}
          </span>
          <span className={styles.fileText}>
            <strong>{stage.title}</strong>
            <span className={styles.quiet}>{index === at ? 'It is here now' : stage.text}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}

function LeftToDo({ course, checklist, busy, onFix, onPropose }: { course: AuthoringCourse; checklist: Resource<ChecklistItem[] | null>; busy: boolean; onFix: (target: FixTarget) => void; onPropose: () => void }) {
  // `null`: the database has no checklist yet (before migration 0042).
  const items = checklist.state === 'ready' ? (checklist.data ?? []) : []
  // Q-08-7 (D38 #13): nobody can assign a platform course (Q-08-4), so with the "assigned" policy it could be
  // published but never taken. Staff open it first.
  const unjoinable = course.ownerType === 'platform' && course.enrollmentPolicy === 'assigned'
  const left = items.length + (unjoinable ? 1 : 0)
  const known = checklist.state === 'ready' && checklist.data !== null
  return (
    <>
      <section aria-labelledby="left-to-do" className={styles.panel}>
        <div role="status">
          <h2 id="left-to-do" className={styles.panelTitle}>
            {checklist.state === 'loading' ? 'Checking what is left…' : left > 0 ? `${countOf(left, 'thing')} left to do` : known ? 'Ready to propose' : 'Propose the course'}
          </h2>
          <p className={styles.panelText}>{left > 0 ? 'Finish these before the course can be approved.' : known ? 'Nothing is missing.' : 'The course is checked when you propose it.'}</p>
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
        {left > 0 ? (
          <ul className={styles.tasks} data-kind="todo" aria-label="Left to do">
            {unjoinable ? (
              <li>
                <Icon name="alert" size={18} />
                <span className={styles.fileText}>
                  <span className={styles.fileName}>Who can take it</span>
                  <span className={styles.quiet}>Platform courses can’t be assigned, so nobody could take this one. Let everyone join.</span>
                </span>
                <Button variant="secondary" size="sm" onClick={() => onFix({ to: 'access' })}>
                  Open access
                </Button>
              </li>
            ) : null}
            {items.map((item, index) => {
              const { subject, text, action, about, target } = describeItem(item, course.visibility === 'public')
              return (
                <li key={`${item.code}:${item.lessonId ?? item.moduleId ?? ''}:${index}`}>
                  <Icon name="alert" size={18} />
                  <span className={styles.fileText}>
                    <span className={styles.fileName}>{subject}</span>
                    <span className={styles.quiet}>{text}</span>
                  </span>
                  {target ? (
                    <Button variant="secondary" size="sm" onClick={() => onFix(target)}>
                      {action}
                      {about ? <span className="visually-hidden"> {about}</span> : null}
                    </Button>
                  ) : null}
                </li>
              )
            })}
          </ul>
        ) : null}
        <div className={styles.stackTight}>
          <div>
            <Button onClick={onPropose} loading={busy} disabled={unjoinable}>
              Propose for approval
            </Button>
          </div>
          <p className={styles.quiet}>Another approver publishes the course. You can’t approve your own.</p>
        </div>
      </section>
      {course.summary.trim() === '' ? (
        <section aria-labelledby="worth-doing" className={styles.panel}>
          <h2 id="worth-doing" className={styles.panelTitle}>
            Worth doing
          </h2>
          <ul className={styles.tasks}>
            <li>
              <Icon name="info" size={18} />
              <span className={styles.fileText}>
                <span className={styles.fileName}>Add a summary</span>
                <span className={styles.quiet}>Optional. It tells learners what the course covers.</span>
              </span>
              <Button variant="secondary" size="sm" onClick={() => onFix({ to: 'page', field: 'summary' })}>
                Open course page<span className="visually-hidden"> to add a summary</span>
              </Button>
            </li>
          </ul>
        </section>
      ) : null}
    </>
  )
}

/** What the approver is about to publish. `previewPath` only for people who may read the content. */
function CheckBeforeDeciding({
  course,
  seesNames,
  previewPath,
  busy,
  onApproveSample,
}: {
  course: AuthoringCourse
  /** The organization's own admins see who proposed it; AQS is not shown the names of an organization's people. */
  seesNames: boolean
  previewPath: string | null
  busy: boolean
  onApproveSample: (lesson: AuthoringLesson) => void
}) {
  const proposedBy = course.publicationRequestedBy
  // Without the name (no answer yet, or the person has left) the date still says when.
  const proposer = useResource(async () => {
    if (!seesNames || !course.orgId || !proposedBy) return null
    const org = course.orgId
    const [person] = await query<Array<{ full_name: string; email: string }>>((db) => db.rpc('organization_members', { p_org: org }).eq('user_id', proposedBy).limit(1))
    return person ? person.full_name || person.email : null
  }, `${course.id}:${proposedBy}:${seesNames}`)
  const samples = lessonsOf(course).filter((l) => l.previewRequested && !l.isPreview)
  const mix = lessonMix(course)
  return (
    <section aria-labelledby="check-first" className={styles.panel}>
      <h2 id="check-first" className={styles.panelTitle}>
        Check the course before you decide
      </h2>
      <p className={styles.panelText}>{previewPath ? 'Open it as a learner would, then approve or decline.' : 'Only the organization’s own admins and course staff can open the lessons.'}</p>
      <dl className={styles.facts}>
        {course.publicationRequestedAt ? (
          <div>
            <dt>Proposed</dt>
            <dd>
              {proposer.state === 'ready' && proposer.data ? `By ${proposer.data}, ` : ''}
              {formatDate(course.publicationRequestedAt)}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Content</dt>
          <dd>
            {countOf(course.modules.length, 'module')}, {countOf(lessonsOf(course).length, 'lesson')}
            {mix ? ` (${mix})` : ''}
          </dd>
        </div>
        <div>
          <dt>Who can take it</dt>
          <dd>{accessText(course)}</dd>
        </div>
      </dl>
      {previewPath ? (
        <div>
          <ButtonLink to={previewPath} variant="secondary" size="sm">
            Open as a learner
          </ButtonLink>
        </div>
      ) : null}
      {samples.length > 0 ? (
        <ul className={styles.tasks} aria-label="Free samples to approve">
          {samples.map((l) => (
            <li key={l.id}>
              <Icon name="reading" size={18} />
              <span className={styles.fileText}>
                <span className={styles.fileName}>{l.title}</span>
                <span className={styles.quiet}>Free sample requested: anyone could read this lesson without enrolling.</span>
              </span>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => onApproveSample(l)}>
                Approve free sample<span className="visually-hidden"> {l.title}</span>
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

function Decide({ busy, onApprove, onDecline }: { busy: boolean; onApprove: () => void; onDecline: (reason: string) => Promise<{ ok: boolean }> }) {
  const [declining, setDeclining] = useState(false)
  const [reason, setReason] = useState('')
  useUnsavedChanges(declining && reason.trim() !== '')
  return (
    <section aria-labelledby="your-decision" className={styles.sideCard}>
      <h2 id="your-decision" className={styles.panelTitle}>
        Your decision
      </h2>
      <p className={styles.quiet}>Approving publishes the course at once. Its lessons can then change only through corrections.</p>
      <div>
        <Button onClick={onApprove} loading={busy && !declining}>
          Approve and publish
        </Button>
      </div>
      <hr className={styles.rule} />
      <p className={styles.quiet}>Not ready? Say what must change. The course staff see your reason.</p>
      <div>
        <Button variant="secondary" disabled={busy} onClick={() => setDeclining(true)}>
          Decline with a reason
        </Button>
      </div>
      {declining ? (
        <FormDialog
          title="Decline this course?"
          description="It becomes a draft again, and its course staff can edit it. Nothing is deleted."
          submitLabel="Decline"
          tone="danger"
          busy={busy}
          disabled={!reason.trim()}
          onSubmit={async () => {
            await onDecline(reason.trim())
            setDeclining(false)
          }}
          onCancel={() => setDeclining(false)}
        >
          <TextArea id="decline-reason" label="What must change" rows={4} value={reason} maxLength={1000} autoFocus onChange={(e) => setReason(e.target.value)} />
        </FormDialog>
      ) : null}
    </section>
  )
}

/** P5: a published course is changed by copying it into a new draft, then publishing that. */
function NewVersion({ course, coursePath }: { course: AuthoringCourse; coursePath: string }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState(`${course.title} (new version)`)
  const clone = useAction(() => authoring.clone(course.id, title.trim()))
  return (
    <section aria-labelledby="new-version" className={styles.panel}>
      <h2 id="new-version" className={styles.panelTitle}>
        Make a new version
      </h2>
      <ul className={styles.tasks}>
        <li>
          <Icon name="fileText" size={18} />
          <span className={styles.fileText}>
            <span className={styles.fileName}>Copy the course into a new draft</span>
            <span className={styles.quiet}>For larger changes. The copy has the outline, lesson texts and quizzes, but no files. This course stays as it is.</span>
          </span>
          <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
            Copy to a new draft
          </Button>
        </li>
      </ul>
      {open ? (
        <FormDialog
          title="Copy to a new draft"
          description={
            <>
              <p>You edit the copy, then propose it as a new course. At first, only you are on its course staff.</p>
              <p>Files, videos, captions, the cover image, the short line and free samples aren’t copied, so add them again.</p>
            </>
          }
          submitLabel="Make the copy"
          busy={clone.busy}
          disabled={title.trim().length < 2}
          onSubmit={async () => {
            const result = await clone.run()
            if (result.ok) navigate(coursePath.replace(/[^/]+$/, result.value))
          }}
          onCancel={() => setOpen(false)}
        >
          <TextField id="clone-title" label="Title of the new draft" value={title} maxLength={200} autoFocus onChange={(e) => setTitle(e.target.value)} />
          <ActionFeedback error={clone.error} />
        </FormDialog>
      ) : null}
    </section>
  )
}

/** Archiving comes last and says what it does before it asks (B.4). Who is offered it: Q-07-10. */
function Archive({ course, onChanged }: { course: AuthoringCourse; onChanged: () => void }) {
  // 0046: a draft nobody will finish can be archived too; no learner has ever seen it.
  const isDraft = course.status === 'draft'
  const label = isDraft ? 'Archive draft' : 'Archive course'
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const run = useAction(async () => {
    await authoring.archive(course.id, reason.trim())
    setOpen(false)
    onChanged()
  })
  return (
    <section aria-labelledby="archive" className={styles.stackTight}>
      <h2 id="archive" className={styles.asideTitle}>
        {isDraft ? 'Won’t finish it?' : 'No longer taught?'}
      </h2>
      <p className={styles.quiet}>{isDraft ? 'Archiving takes the draft out of your course list.' : 'Archiving closes the course to new learners.'} This can’t be undone.</p>
      <div>
        <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
          {label}
        </Button>
      </div>
      {open ? (
        <FormDialog
          title={`Archive “${course.title}”?`}
          description={
            <>
              <p>{isDraft ? 'The draft leaves your course list and can no longer be edited or published.' : 'The course closes to new learners and can no longer be changed or assigned.'}</p>
              <p>{isDraft ? 'Its lessons and files are kept. No learner has seen it.' : 'Enrolled learners keep read-only access, and their progress and results are kept.'}</p>
              <p>This can’t be undone. To use it again, you copy it to a new draft.</p>
            </>
          }
          submitLabel={label}
          tone="danger"
          busy={run.busy}
          disabled={!reason.trim()}
          onSubmit={() => void run.run()}
          onCancel={() => setOpen(false)}
        >
          <TextField id="archive-reason" label="Reason for archiving" value={reason} maxLength={1000} autoFocus onChange={(e) => setReason(e.target.value)} />
          <ActionFeedback error={run.error} />
        </FormDialog>
      ) : null}
    </section>
  )
}
