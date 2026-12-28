import { useState } from 'react'
import { useLocation, useParams, useSearchParams } from 'react-router'
import { PageTrail } from '../../../components/layout/PageTrail'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Banner, ButtonLink, Card, Tabs } from '../../../components/ui'
import { formatDate } from '../../../lib/format-date'
import { NotFound } from '../../../pages/NotFound'
import { FocusOnOpen } from '../../components/FocusOnOpen'
import { LiveShell } from '../../components/LiveShell'
import { ErrorBanner, LoadingBlock, ReloadFailed } from '../../components/States'
import { UnsavedChanges } from '../../components/UnsavedChanges'
import { getAuthoringCourse, lastDecline, publicationChecklist, type AuthoringCourse } from '../../data/authoring'
import { captionStatus } from '../../data/video'
import { instructorShell, platformShell } from '../../navigation'
import { useCurrentOrgOptional } from '../../org-context'
import { useSession } from '../../session-context'
import { useResource } from '../../useResource'
import { AccessArea } from './AccessArea'
import { CoursePageArea } from './CoursePageArea'
import { LessonView, type LessonPlace } from './LessonView'
import { FirstSteps, Outline } from './Outline'
import { lessonItems, lessonStatus, type FixTarget } from './publication-checklist'
import { ReviewArea, type Decision } from './ReviewArea'
import { courseStatus } from './teach-data'
import styles from './Workspace.module.css'

/*
 * The course workspace at /o/:orgSlug/teach/courses/:courseId (and /admin/courses/:courseId for platform
 * courses). Design and research: docs/redesign/course-workspace.md; Figma page 12, screens J1 to J12.
 * Four areas, in any order: Content, Course page, Access and people, Review and publish. The area is in ?tab=
 * and the open lesson in ?lesson= (WP-1), so a refresh or Back returns to it, and unsaved text is protected by
 * <UnsavedChanges>. The menu folds away, so the work has the whole width (shell-for.ts, isWide).
 *
 * Who may do what is decided by the database; the page only leaves out what would be refused:
 *   - course staff edit a draft that is not waiting for approval (P3, Q-07-3);
 *   - approvers (L2, P1, P22) decide publication and free samples, never their own proposal;
 *   - published courses take corrections (P4) or are copied into a new draft (P5).
 */
const AREAS = ['content', 'page', 'access', 'review'] as const
type Area = (typeof AREAS)[number]
/** The names used before the workspace: links in emails, bookmarks and older pages still arrive. */
const OLD_AREAS: Record<string, Area> = { details: 'page', publish: 'review' }
const areaOf = (tab: string | null, hash: string): Area => (hash === '#assign' && tab === 'details' ? 'access' : AREAS.includes(tab as Area) ? (tab as Area) : (OLD_AREAS[tab ?? ''] ?? 'content'))
const onPhone = () => window.matchMedia('(max-width: 767px)').matches

export default function LiveCourseEditor() {
  const { courseId = '' } = useParams()
  const org = useCurrentOrgOptional()
  const { me, userId } = useSession()
  const data = useResource(() => getAuthoringCourse(courseId), courseId, { keepOnReloadError: true })
  const person = me.state === 'ready' ? me.data : null
  // A Platform Admin reads another organization's draft only while it waits (P22), so the decision outlives the course here.
  const [decided, setDecided] = useState<{ courseId: string; title: string; decision: Decision } | null>(null)
  const shell = org ? instructorShell(org.slug, org.name) : platformShell()

  return (
    <LiveShell shell={shell}>
      {data.state === 'ready' && data.data && person ? (
        <UnsavedChanges key={courseId} message="You have changes or files that aren't saved yet. If you leave now, they're lost.">
          <Workspace
            course={data.data}
            reloadError={data.reloadError ? <ReloadFailed error={data.reloadError} onRetry={data.reload} /> : null}
            userId={userId ?? ''}
            isOrgAdmin={!!org?.roles.includes('org_admin')}
            org={org ? { id: org.id, name: org.name } : null}
            isPlatformAdmin={person.isPlatformAdmin}
            teachBase={org ? `/o/${org.slug}/teach` : '/admin'}
            onChanged={data.reload}
            onDecided={(decision) => setDecided({ courseId, title: data.data!.title, decision })}
          />
        </UnsavedChanges>
      ) : (
        <div className={styles.apart}>
          {data.state === 'loading' ? <LoadingBlock label="Loading course" shape="editor" /> : null}
          {data.state === 'error' ? <ErrorBanner error={data.error} onRetry={data.reload} /> : null}
          {data.state === 'ready' && !data.data ? (
            decided?.courseId === courseId ? <Decided title={decided.title} decision={decided.decision} coursesPath={org ? `/o/${org.slug}/teach/courses` : '/admin/courses'} /> : <NotFound />
          ) : null}
        </div>
      )}
    </LiveShell>
  )
}

/** After a decision on a course that this person can no longer open. */
function Decided({ title, decision, coursesPath }: { title: string; decision: Decision; coursesPath: string }) {
  return (
    <>
      <PageHeader title={title} />
      <Card as="section" padding="lg" aria-labelledby="decided-heading">
        <div className={styles.stack}>
          <h2 id="decided-heading" tabIndex={-1} className="text-card-md">
            {decision === 'approved' ? 'Course published' : 'Request declined'}
          </h2>
          <p className={styles.quiet}>
            {decision === 'approved'
              ? 'The course is now published in its organization. You could open it only while it waited for a decision.'
              : 'The course is a draft again, and its course staff can edit it. You could open it only while it waited for a decision.'}
          </p>
          <div>
            <ButtonLink to={coursesPath} variant="neutral">
              Back to courses
            </ButtonLink>
          </div>
        </div>
      </Card>
      <FocusOnOpen target="decided-heading" />
    </>
  )
}

/** Why the outline can't be changed, or null. */
function lockedReason(course: AuthoringCourse, editable: boolean, isStaff: boolean, readable: boolean): string | null {
  if (editable) return null
  if (!readable) return "You can see this course's outline, but not its lesson text or files."
  if (course.status === 'published') return 'The outline is fixed because this course is published.'
  if (course.status === 'archived') return 'The outline is fixed because this course is archived.'
  if (!isStaff) return 'You can’t edit this course because you aren’t one of its course staff.'
  return 'The outline is locked while the course waits for approval.'
}

function Workspace({
  course,
  reloadError,
  userId,
  isOrgAdmin,
  org,
  isPlatformAdmin,
  teachBase,
  onChanged: reloadCourse,
  onDecided,
}: {
  course: AuthoringCourse
  reloadError: React.ReactNode
  userId: string
  isOrgAdmin: boolean
  org: { id: string; name: string } | null
  isPlatformAdmin: boolean
  teachBase: string
  onChanged: () => void
  onDecided: (decision: Decision) => void
}) {
  const lessons = course.modules.flatMap((m) => m.lessons)
  const [params, setParams] = useSearchParams()
  const { hash } = useLocation()
  const selectedId = params.get('lesson')
  // Without a (valid) lesson in the address the first one opens, and stays open by ID: reordering or adding
  // lessons must not swap the lesson someone is typing in.
  const [openedId, setOpenedId] = useState(lessons[0]?.id ?? null)
  const opened = lessons.find((l) => l.id === openedId) ?? lessons[0] ?? null
  if (opened && opened.id !== openedId) setOpenedId(opened.id)
  const selected = lessons.find((l) => l.id === selectedId) ?? opened
  const [adding, setAdding] = useState<string | null>(null)
  const [justAdded, setJustAdded] = useState<string | null>(null)

  const platform = course.ownerType === 'platform'
  const isStaff = course.staff.some((s) => s.userId === userId)
  const editable = isStaff && course.status === 'draft' && course.publicationRequestedAt === null
  // L2, P1, P22: who may approve publication of this course.
  const canApprove = platform ? isPlatformAdmin : isOrgAdmin || isPlatformAdmin
  // Q-P4-1: who may decide corrections (never Platform Admins for organization courses, L11 P3).
  const canDecideCorrections = platform ? isPlatformAdmin : isOrgAdmin
  // Q-07-10: organization courses are archived only by an Organization Admin of the owning organization. A
  // Platform Admin qualifies only if they independently hold that role there. Platform courses are archived by
  // Platform Admins. The same people may read the lessons and change a published course's facts and access.
  const ownerAdmin = platform ? isPlatformAdmin : isOrgAdmin && org !== null && org.id === course.orgId
  const readable = isStaff || ownerAdmin
  // D39 #7: the owning organization's admins confirm the captions of organization-only videos.
  const confirmsCaptions = !platform && ownerAdmin && course.visibility === 'organization' && course.status === 'draft'

  // What is left before the course can be proposed (WP-4); asked again after every change and when an area opens.
  const checklist = useResource(() => (editable ? publicationChecklist(course.id) : Promise.resolve(null)), `${course.id}:${editable}`)
  // A failure here only leaves the notice out.
  const declined = useResource(() => (editable ? lastDecline(course.id).catch(() => null) : Promise.resolve(null)), `${course.id}:${editable}`)
  const unmet = editable && checklist.state === 'ready' ? (checklist.data ?? []) : []
  // One answer for the lesson's steps, the outline and the review area. Read only once a video is stored.
  const showsCaptions = course.visibility === 'organization' && (confirmsCaptions ? lessons.some((l) => l.videoPath) : Boolean(selected?.videoPath))
  const captions = useResource(() => (showsCaptions ? captionStatus(course.id) : Promise.resolve([])), `${course.id}:${showsCaptions}`, { keepOnReloadError: true })
  const onChanged = () => {
    reloadCourse()
    checklist.reload()
    captions.reload()
  }

  const status = courseStatus(course)
  const coursesPath = `${teachBase}/courses`
  const coursePath = `${coursesPath}/${course.id}`
  const area = areaOf(params.get('tab'), hash)
  // A copy, never the current object: a navigation that is held must leave the address as it was.
  const setAddress = (changes: { tab?: Area; lesson?: string | null }, replace = true) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        for (const [name, value] of Object.entries(changes)) {
          if (value === null) next.delete(name)
          else next.set(name, value)
        }
        return next
      },
      { replace },
    )
  // On a phone the outline and the lesson are two views, so Back returns to the outline and focus follows.
  const [focusOn, setFocusOn] = useState<string | null>(null)
  const openLesson = (id: string) => {
    setJustAdded(null)
    if (onPhone()) setFocusOn('lesson-place')
    if (id !== selectedId || area !== 'content') setAddress({ tab: 'content', lesson: id }, !(onPhone() && !selectedId))
  }
  // WP-4: from a checklist item to the place that settles it, with focus there.
  const goToFix = (target: FixTarget) => {
    switch (target.to) {
      case 'first-lesson':
      case 'module': {
        const moduleId = target.to === 'module' ? target.moduleId : (course.modules[0]?.id ?? null)
        // The "Add a lesson" dialog takes the focus itself.
        setAdding(moduleId)
        setFocusOn(moduleId ? null : 'new-module')
        setAddress({ tab: 'content' })
        break
      }
      case 'lesson':
        setJustAdded(null)
        setFocusOn(`${target.part}-${target.lessonId}`)
        setAddress({ tab: 'content', lesson: target.lessonId })
        break
      case 'page':
        setFocusOn({ cover: 'cover-image-heading', documents: `course-documents-${course.id}`, summary: 'course-summary' }[target.field])
        setAddress({ tab: 'page' })
        break
      case 'access':
        setFocusOn('course-access')
        setAddress({ tab: 'access' })
        break
    }
  }
  const focusHere = focusOn ? <FocusOnOpen target={focusOn} onDone={() => setFocusOn(null)} /> : null

  const placeOf = (id: string): LessonPlace => {
    const at = lessons.findIndex((l) => l.id === id)
    const moduleIndex = course.modules.findIndex((m) => m.lessons.some((l) => l.id === id))
    return { module: course.modules[moduleIndex], moduleNumber: moduleIndex + 1, number: at + 1, total: lessons.length, previous: lessons[at - 1] ?? null, next: lessons[at + 1] ?? null }
  }
  const toConfirm = (id: string) => confirmsCaptions && captions.state === 'ready' && captions.data.some((t) => t.lessonId === id && !t.confirmed)
  const left = unmet.length + (editable && platform && course.enrollmentPolicy === 'assigned' ? 1 : 0)

  return (
    <div className={styles.workspace}>
      <header className={styles.top}>
        <div className={styles.titleRow}>
          <PageTrail trail={[{ label: 'Courses', to: coursesPath }, { label: course.title }]} />
          <h1 className={styles.title}>
            {course.title} <Badge tone={status.tone}>{status.label}</Badge>
          </h1>
          {readable ? (
            // CM3-3 (G13): see the course as a learner does; nothing is recorded.
            <ButtonLink to={`${coursePath}/preview`} variant="secondary" size="sm">
              Preview as learner
            </ButtonLink>
          ) : null}
        </div>
        {reloadError}
        {declined.data ? (
          <Banner tone="warning" icon="alert" live={false}>
            <strong>Not approved on {formatDate(declined.data.declinedAt)}.</strong> The approver wrote: “{declined.data.reason}” Make the changes, then propose the course again.
          </Banner>
        ) : null}
      </header>

      <Tabs
        label="Course areas"
        listClassName={styles.areas}
        panelClassName={styles.area}
        value={area}
        onChange={(id) => {
          if (id === area) return
          setFocusOn(null)
          setAddress({ tab: id as Area })
          checklist.reload()
        }}
        items={[
          {
            id: 'content',
            label: 'Content',
            content: (
              <div className={styles.content} data-view={selectedId && selected ? 'lesson' : 'outline'}>
                <Outline
                  course={course}
                  editable={editable}
                  lockedReason={lockedReason(course, editable, isStaff, readable)}
                  selectedId={selected?.id ?? null}
                  statusOf={(id) => lessonStatus(unmet, id, course.visibility === 'public') ?? (toConfirm(id) ? 'Captions to check' : null)}
                  adding={adding}
                  onAdding={setAdding}
                  onSelect={openLesson}
                  onLessonAdded={(id) => {
                    setJustAdded(id)
                    setAddress({ lesson: id })
                  }}
                  onChanged={onChanged}
                />
                {selected ? (
                  <LessonView
                    key={selected.id}
                    course={course}
                    lesson={selected}
                    place={placeOf(selected.id)}
                    captions={captions}
                    editable={editable}
                    readable={readable}
                    confirmsCaptions={confirmsCaptions}
                    items={lessonItems(unmet, selected.id)}
                    justAdded={selected.id === justAdded}
                    onOpened={() => setJustAdded(null)}
                    onOpen={openLesson}
                    onOutline={() => setAddress({ lesson: null })}
                    onReview={editable && checklist.state === 'ready' && checklist.data && left === 0 ? () => setAddress({ tab: 'review' }) : undefined}
                    onChanged={onChanged}
                  />
                ) : (
                  <div className={styles.empty}>
                    {editable ? <FirstSteps course={course} onAdding={setAdding} onChanged={onChanged} /> : <p className={styles.quiet}>This course has no lessons.</p>}
                  </div>
                )}
                {focusHere}
              </div>
            ),
          },
          {
            id: 'page',
            label: 'Course page',
            content: (
              <>
                <CoursePageArea course={course} editable={editable} canEditFacts={editable || (course.status === 'published' && ownerAdmin)} isOwnerAdmin={ownerAdmin} isStaff={isStaff} onChanged={onChanged} />
                {focusHere}
              </>
            ),
          },
          {
            id: 'access',
            label: 'Access and people',
            content: (
              <>
                <AccessArea course={course} orgName={org && org.id === course.orgId ? org.name : null} userId={userId} editable={editable} isOrgAdmin={isOrgAdmin} learnersPath={org && org.id === course.orgId ? `${teachBase}/learners?course=${course.id}` : null} canOpen={course.status === 'published' && !platform && ownerAdmin} onChanged={onChanged} onReload={reloadCourse} />
                {focusHere}
              </>
            ),
          },
          {
            id: 'review',
            label: 'Review and publish',
            count: left > 0 ? `${left} left` : undefined,
            countLabel: 'to do',
            countTone: 'warning',
            content: (
              <ReviewArea
                course={course}
                userId={userId}
                isStaff={isStaff}
                canApprove={canApprove}
                canPreview={readable}
                canAssign={!platform && isOrgAdmin}
                canArchive={ownerAdmin}
                canDecideCorrections={canDecideCorrections}
                confirmsCaptions={confirmsCaptions}
                captions={captions}
                checklist={checklist}
                lesson={selectedId ? selected : null}
                coursePath={coursePath}
                onFix={goToFix}
                onOpenLesson={openLesson}
                onChanged={onChanged}
                onReload={reloadCourse}
                onDecided={onDecided}
              />
            ),
          },
        ]}
      />
    </div>
  )
}
