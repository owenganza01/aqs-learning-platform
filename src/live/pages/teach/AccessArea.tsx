import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Badge, Banner, Button, ChoiceCards, Select, TextField, highImpact, useConfirm } from '../../../components/ui'
import { query, rpc } from '../../api'
import { SaveArea } from '../../components/SaveBar/SaveBar'
import { useSaveable } from '../../components/SaveBar/save-context'
import { ActionFeedback, Loaded } from '../../components/States'
import { authoring, type AuthoringCourse } from '../../data/authoring'
import { dueAtEndOf } from '../../../lib/format-date'
import { countOf } from '../../../lib/plural'
import { collectPages } from '../../paging'
import { useDraft } from '../../useDraft'
import { useAction, useResource } from '../../useResource'
import { accessText } from './course-words'
import styles from './Workspace.module.css'

/*
 * "Access and people" (Figma page 12, J5): who can take the course, who edits it, and who has it. The two
 * separate settings (who can find it, how learners join) are one choice in plain words, because only three of
 * their combinations exist. The database decides what each person may change.
 */

type Member = { user_id: string; full_name: string; email: string; roles: string[] }
type Access = { visibility: 'public' | 'organization'; policy: 'open' | 'assigned' }

const accessKey = (a: Access) => `${a.visibility}:${a.policy}`

/** What the access choice means now: a draft is not published yet, and an archived course takes nobody new. */
function accessMeaning({ status, visibility, enrollmentPolicy }: AuthoringCourse): string {
  if (status === 'archived') return 'This course is closed to new learners. Enrolled learners keep read-only access.'
  const draft = status === 'draft'
  if (visibility === 'organization') return draft ? 'Once it is published, only members of the organization can see that this course exists.' : 'Only members of the organization can see that this course exists.'
  const anyone = draft ? 'Once it is published, anyone' : 'Anyone'
  return enrollmentPolicy === 'open'
    ? `${anyone} who visits AQS can read the course page. They sign in before they start.`
    : `${anyone} who visits AQS can read the course page, but only people it is assigned to can take it.`
}

export function AccessArea({
  course,
  orgName,
  userId,
  editable,
  isOrgAdmin,
  learnersPath,
  canOpen,
  onChanged,
  onReload,
}: {
  course: AuthoringCourse
  orgName: string | null
  userId: string
  editable: boolean
  isOrgAdmin: boolean
  /** Where the progress of the course's learners is shown, or null outside the organization. */
  learnersPath: string | null
  /** 0049 (D48): may open a published course to everyone, or limit it again. */
  canOpen: boolean
  onChanged: () => void
  onReload: () => void
}) {
  const platform = course.ownerType === 'platform'
  return (
    <div className={styles.columns}>
      <SaveArea className={styles.main} barClassName={styles.cardBar} onSaved={onChanged}>
        <section aria-labelledby="who-can-take" className={styles.panel}>
          <h2 id="who-can-take" className={styles.panelTitle}>
            Who can take this course
          </h2>
          {course.status === 'draft' ? <AccessChoice course={course} orgName={orgName} editable={editable} /> : <PublishedAccess course={course} canOpen={canOpen} onChanged={onReload} />}
        </section>
        {platform ? <PlatformStaff course={course} userId={userId} /> : <CourseStaff course={course} userId={userId} isOrgAdmin={isOrgAdmin} editable={course.status !== 'archived'} onChanged={onChanged} />}
        {!platform ? <Learners course={course} userId={userId} isOrgAdmin={isOrgAdmin} learnersPath={learnersPath} /> : null}
      </SaveArea>
      <aside aria-label="About access" className={styles.side}>
        <section>
          <h2 className={styles.asideTitle}>What this means</h2>
          <p className={styles.quiet}>{accessMeaning(course)}</p>
        </section>
        {!platform && course.status !== 'archived' ? (
          <section>
            <h2 className={styles.asideTitle}>Change it later</h2>
            <p className={styles.quiet}>After publication, an Organization Admin can switch between members only and everyone. The lessons stay as they are.</p>
          </section>
        ) : null}
      </aside>
    </div>
  )
}

function AccessChoice({ course, orgName, editable }: { course: AuthoringCourse; orgName: string | null; editable: boolean }) {
  const platform = course.ownerType === 'platform'
  const { draft, dirty, edit, markSaved, discard } = useDraft<Access>({ visibility: course.visibility, policy: course.enrollmentPolicy })
  useSaveable({
    label: 'Save access',
    done: 'Access saved.',
    dirty: editable && dirty,
    discard,
    save: async () => {
      await authoring.updateDetails(course.id, { visibility: draft.visibility, enrollmentPolicy: draft.policy })
      markSaved(draft)
    },
  })
  const options: Array<Access & { label: string; text: string }> = [
    ...(platform ? [] : [{ visibility: 'organization' as const, policy: 'assigned' as const, label: 'Members only, assigned by an admin', text: `Only members of ${orgName ?? 'the organization'} can find it. An Organization Admin assigns it.` }]),
    {
      visibility: 'public',
      policy: 'assigned',
      label: 'Everyone can find it, an admin assigns it',
      // Q-08-7 (D38 #13): nobody can assign a platform course (Q-08-4).
      text: platform ? 'Platform courses can’t be assigned, so nobody could take it. Choose the next one.' : 'It appears in the public catalog. People can’t join on their own.',
    },
    { visibility: 'public', policy: 'open', label: 'Everyone can find it and join', text: 'It appears in the public catalog. Anyone signed in can enroll.' },
  ]
  return (
    <>
      <p className={styles.panelText}>{editable ? 'Choose one. It takes effect when the course is published.' : 'It takes effect when the course is published.'}</p>
      <ChoiceCards
        id="course-access"
        legend="Who can take this course"
        hideLegend
        options={options.map((o) => ({ value: accessKey(o), label: o.label, text: o.text }))}
        value={accessKey(draft)}
        onChange={(key) => {
          const next = options.find((o) => accessKey(o) === key)
          if (next) edit({ visibility: next.visibility, policy: next.policy })
        }}
        disabled={!editable}
      />
    </>
  )
}

/** 0049 (D48): an Organization Admin opens a published course to everyone, or limits it to members again. */
function PublishedAccess({ course, canOpen, onChanged }: { course: AuthoringCourse; canOpen: boolean; onChanged: () => void }) {
  const open = course.visibility === 'public' && course.enrollmentPolicy === 'open'
  const [message, setMessage] = useState<string | null>(null)
  const { confirm, dialog } = useConfirm()
  const run = useAction(async (isPublic: boolean) => {
    setMessage(null)
    await authoring.setPublishedAccess(course.id, isPublic)
    setMessage(isPublic ? 'Everyone can find this course now.' : 'Only members of your organization can find this course now.')
    onChanged()
  })
  const label = open ? 'Limit to members' : 'Open to everyone'
  return (
    <>
      {dialog}
      <p>
        <strong>{accessText(course)}</strong>
      </p>
      <p className={styles.panelText}>
        {course.status === 'archived'
          ? 'The course is archived, so nobody new can take it.'
          : open
            ? 'It appears in the public catalog. Anyone signed in can enroll.'
            : course.visibility === 'public'
              ? 'It appears in the public catalog, but an Organization Admin assigns it.'
              : 'Only members of the organization can find it, and an Organization Admin assigns it.'}
      </p>
      <ActionFeedback error={run.error} success={message} />
      {canOpen ? (
        <div>
          <Button
            variant="secondary"
            size="sm"
            needsConnection
            loading={run.busy}
            onClick={async () => {
              const ok = await confirm(
                open
                  ? highImpact({
                      title: `Limit “${course.title}” to members?`,
                      happens: 'Only members of your organization can find this course, and an Organization Admin assigns it.',
                      kept: 'Learners you assigned it to keep it. This is refused if anyone has already joined on their own.',
                      canUndo: true,
                      undo: 'You can open it to everyone again.',
                      confirmLabel: label,
                      tone: 'default',
                    })
                  : highImpact({
                      title: `Open “${course.title}” to everyone?`,
                      happens: 'Anyone can find this course, and anyone signed in can enroll, including people outside your organization.',
                      kept: 'The lessons and your learners’ progress stay as they are.',
                      canUndo: true,
                      undo: 'You can limit it to members again until someone joins on their own.',
                      confirmLabel: label,
                      tone: 'default',
                    }),
              )
              if (ok) void run.run(!open)
            }}
          >
            {label}
          </Button>
        </div>
      ) : null}
    </>
  )
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('')

/** Course staff (P3). Organization Admins add and remove staff; names come from P7's member list. */
function CourseStaff({ course, userId, isOrgAdmin, editable, onChanged }: { course: AuthoringCourse; userId: string; isOrgAdmin: boolean; editable: boolean; onChanged: () => void }) {
  const members = useResource(() => {
    const orgId = course.orgId
    // Every page: one request stops at 1,000 members, which would leave people out of the picker.
    return isOrgAdmin && orgId
      ? collectPages((from, to) => query<Member[]>((db) => db.rpc('organization_members', { p_org: orgId }).order('user_id').range(from, to)))
      : Promise.resolve([] as Member[])
  }, `${course.orgId}:${isOrgAdmin}`)
  const [adding, setAdding] = useState(false)
  const [choice, setChoice] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const run = useAction(async (work: () => Promise<unknown>, done: string) => {
    setMessage(null)
    await work()
    setMessage(done)
    onChanged()
  })
  const staffIds = new Set(course.staff.map((s) => s.userId))
  const manages = isOrgAdmin && editable

  return (
    <section aria-labelledby="course-staff" className={styles.panel}>
      <h2 id="course-staff" className={styles.panelTitle}>
        Course staff
      </h2>
      <p className={styles.panelText}>
        {course.status === 'draft'
          ? 'Course staff write the lessons and propose the course. They can’t approve their own proposal.'
          : course.status === 'published'
            ? 'Course staff propose corrections, and see every learner’s progress and quiz results. They can’t approve their own proposals.'
            : 'The course is archived, so its staff can’t be changed.'}
      </p>
      <ActionFeedback error={run.error} success={message} />
      <Loaded resource={members} label="Loading staff" loading="rows">
        {(list) => {
          const known = new Map(list.map((m) => [m.user_id, m]))
          const nameOf = (id: string) => known.get(id)?.full_name || known.get(id)?.email || (id === userId ? 'You' : 'Course staff member')
          const candidates = list.filter((m) => !staffIds.has(m.user_id) && (m.roles.includes('instructor') || m.roles.includes('org_admin')))
          return (
            <>
              <ul className={styles.people}>
                {course.staff.map((s) => (
                  <li key={s.userId}>
                    <span className={styles.initials} aria-hidden="true">
                      {initials(nameOf(s.userId))}
                    </span>
                    <span className={styles.fileText}>
                      <span className={styles.fileName}>
                        {nameOf(s.userId)}
                        {s.userId === userId && known.has(s.userId) ? ' (you)' : ''}
                      </span>
                      {known.has(s.userId) ? <span className={styles.quiet}>{known.get(s.userId)!.roles.includes('org_admin') ? 'Organization Admin' : 'Instructor'}</span> : null}
                    </span>
                    {manages && course.staff.length > 1 ? (
                      <Button variant="text" size="sm" disabled={run.busy} onClick={() => run.run(() => authoring.removeStaff(course.id, s.userId), `${nameOf(s.userId)} is no longer on the course staff.`)}>
                        Remove<span className="visually-hidden"> {nameOf(s.userId)}</span>
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
              {manages && course.staff.length === 1 ? <p className={styles.quiet}>To remove this person, add someone else first.</p> : null}
              {!isOrgAdmin && editable ? <p className={styles.quiet}>An Organization Admin adds and removes course staff.</p> : null}
              {manages && !adding ? (
                <div>
                  <Button variant="secondary" size="sm" disabled={candidates.length === 0} onClick={() => setAdding(true)}>
                    Add a person
                  </Button>
                  {candidates.length === 0 ? <p className={styles.quiet}>Every instructor and admin of the organization is already on this course.</p> : null}
                </div>
              ) : null}
              {manages && adding ? (
                <form
                  className={styles.inlineForm}
                  onSubmit={async (event) => {
                    event.preventDefault()
                    if (choice && (await run.run(() => authoring.addStaff(course.id, choice), `${nameOf(choice)} is now on the course staff.`)).ok) {
                      setChoice('')
                      setAdding(false)
                    }
                  }}
                >
                  <Select
                    id="add-staff"
                    label="Person"
                    autoFocus
                    value={choice}
                    onChange={(e) => setChoice(e.target.value)}
                    options={[{ value: '', label: 'Choose a person' }, ...candidates.map((m) => ({ value: m.user_id, label: m.full_name || m.email }))]}
                  />
                  <div className={styles.row}>
                    <Button type="submit" size="sm" disabled={!choice} loading={run.busy}>
                      Add to the course
                    </Button>
                    <Button variant="text" size="sm" onClick={() => setAdding(false)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : null}
            </>
          )
        }}
      </Loaded>
    </section>
  )
}

/** The staff of a platform course: how many, and whether you are one of them. The page has no names to show. */
function PlatformStaff({ course, userId }: { course: AuthoringCourse; userId: string }) {
  const others = course.staff.filter((s) => s.userId !== userId).length
  const people = countOf(others, 'other person', 'other people')
  const are = others === 1 ? 'is' : 'are'
  const text =
    others === course.staff.length
      ? `You aren’t on the course staff. ${people} ${are}. Names aren’t shown here.`
      : others === 0
        ? 'You are the only person on the course staff.'
        : `You and ${people} are on the course staff. Names aren’t shown here.`
  return (
    <section aria-labelledby="course-staff" className={styles.panel}>
      <h2 id="course-staff" className={styles.panelTitle}>
        Course staff
      </h2>
      {course.status === 'draft' ? (
        <p className={styles.panelText}>Course staff write the lessons and propose the course. They can’t approve their own proposal.</p>
      ) : course.status === 'published' ? (
        <p className={styles.panelText}>Course staff propose corrections. They can’t approve their own proposals.</p>
      ) : null}
      <p>{text}</p>
    </section>
  )
}

function Learners({ course, userId, isOrgAdmin, learnersPath }: { course: AuthoringCourse; userId: string; isOrgAdmin: boolean; learnersPath: string | null }) {
  return (
    <section aria-labelledby="course-learners" id="assign" className={styles.panel}>
      <h2 id="course-learners" className={styles.panelTitle}>
        Learners
      </h2>
      {course.status === 'draft' ? (
        <p className={styles.panelText}>An Organization Admin can assign this course once it is published.</p>
      ) : course.status === 'archived' ? (
        <p className={styles.panelText}>The course is archived. Enrolled learners keep read-only access, and nobody new can be added.</p>
      ) : isOrgAdmin ? (
        <AssignForm course={course} userId={userId} learnersPath={learnersPath} />
      ) : (
        <p className={styles.panelText}>An Organization Admin assigns this course to members.</p>
      )}
    </section>
  )
}

/** L5: an Organization Admin assigns a published organization course to members, with an optional due date. */
function AssignForm({ course, userId, learnersPath }: { course: AuthoringCourse; userId: string; learnersPath: string | null }) {
  // Issue 89: an admin who isn't on the course staff gets current members only (G1), so the number says so.
  const membersOnly = !course.staff.some((s) => s.userId === userId)
  const data = useResource(async () => {
    const [members, learners] = await Promise.all([rpc<Member[]>('organization_members', { p_org: course.orgId }), rpc<Array<{ user_id: string }>>('course_learners', { p_course: course.id })])
    const enrolled = new Set(learners.map((l) => l.user_id))
    // Courses are assigned to learners of the organisation only (Q-08-4; assign_course refuses anyone else),
    // so staff without the learner role are not offered.
    return { candidates: members.filter((m) => m.roles.includes('learner') && !enrolled.has(m.user_id)), enrolledCount: enrolled.size }
  }, course.id)
  const [person, setPerson] = useState('')
  const [due, setDue] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  // From "Assign learners" (#assign): bring this form into view, ready to choose a person. Once only.
  const { hash } = useLocation()
  const arrived = useRef(false)
  const ready = data.state === 'ready'
  useEffect(() => {
    if (!ready || arrived.current || hash !== '#assign') return
    arrived.current = true
    document.getElementById('assign-person')?.focus({ preventScroll: true })
    document.getElementById('assign')?.scrollIntoView({ block: 'center' })
  }, [ready, hash])
  const assign = useAction(() => rpc('assign_course', { p_course: course.id, p_user: person, p_due_at: dueAtEndOf(due) }))

  return (
    <>
      <p className={styles.panelText}>Members you assign see the course in My courses. You can’t undo an assignment.</p>
      <ActionFeedback error={assign.error} success={message} />
      <Loaded resource={data} label="Loading members" loading="form">
        {({ candidates, enrolledCount }) => (
          <form
            className={styles.stack}
            onSubmit={async (event) => {
              event.preventDefault()
              setMessage(null)
              if ((await assign.run()).ok) {
                const name = candidates.find((c) => c.user_id === person)
                setMessage(`Assigned to ${name?.full_name || name?.email}.`)
                setPerson('')
                data.reload()
              }
            }}
          >
            <p>
              <Badge>{enrolledCount === 0 ? (membersOnly ? 'No current members enrolled' : 'Nobody enrolled yet') : `${countOf(enrolledCount, membersOnly ? 'current member' : 'learner')} enrolled`}</Badge> {enrolledCount > 0 && learnersPath ? <Link to={learnersPath}>See their progress</Link> : null}
            </p>
            {candidates.length === 0 ? <Banner tone="info">Every learner of the organization already has this course.</Banner> : null}
            <div className={styles.two}>
              <Select
                id="assign-person"
                label="Member"
                value={person}
                onChange={(e) => setPerson(e.target.value)}
                options={[{ value: '', label: candidates.length ? 'Choose a member' : 'Everyone is already enrolled' }, ...candidates.map((m) => ({ value: m.user_id, label: `${m.full_name || m.email} (${m.email})` }))]}
              />
              <TextField id="assign-due" label="Due date" hint="You can’t add, change or remove it later." type="date" optional value={due} onChange={(e) => setDue(e.target.value)} />
            </div>
            <div>
              <Button type="submit" disabled={!person} loading={assign.busy}>
                Assign course
              </Button>
            </div>
          </form>
        )}
      </Loaded>
    </>
  )
}
