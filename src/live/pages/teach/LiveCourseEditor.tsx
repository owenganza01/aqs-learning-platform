import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { PageTrail } from '../../../components/layout/PageTrail'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Banner, Button, ButtonLink, Card, CardHeader, Tabs } from '../../../components/ui'
import base from '../shared/Course.module.css'
import { NotFound } from '../../../pages/NotFound'
import { ErrorBanner, LoadingBlock, ReloadFailed } from '../../components/States'
import { LiveShell } from '../../components/LiveShell'
import { FocusOnOpen } from '../../components/FocusOnOpen'
import { UnsavedChanges } from '../../components/UnsavedChanges'
import { getAuthoringCourse, lastDecline, publicationChecklist, type AuthoringCourse } from '../../data/authoring'
import { captionStatus } from '../../data/video'
import { formatDate } from '../../../lib/format-date'
import { instructorShell, platformShell } from '../../navigation'
import { useCurrentOrgOptional } from '../../org-context'
import { useSession } from '../../session-context'
import { useResource } from '../../useResource'
import { CorrectionsPanel } from './CorrectionsPanel'
import { CaptionConfirmationPanel } from './CaptionConfirmationPanel'
import { CourseFactsPanel } from './CourseFactsPanel'
import { AccessPanel, ArchivePanel, AssignPanel, DetailsPanel, PublicationPanel, StaffPanel, type Decision } from './CoursePanels'
import { CourseDocumentsPanel } from './CourseDocumentsPanel'
import styles from './CourseEditor.module.css'
import { LessonPanel } from './LessonPanel'
import { OutlinePanel } from './OutlinePanel'
import { lessonStatus, type FixTarget } from './publication-checklist'
import { courseStatus } from './teach-data'

/*
 * Course page at /o/:orgSlug/teach/courses/:courseId (and /admin/courses/:courseId for
 * platform courses), from the approved "Instructor [Pending backend]" course builder. Who may
 * do what is decided by the database; the page only hides controls that would be refused:
 *   - course staff edit a draft that is not waiting for approval (P3, Q-07-3);
 *   - approvers (L2, P1, P22) decide publication and previews, never their own proposal;
 *   - published courses take corrections (P4) or are cloned (P5).
 * B.3 (Revision 2 Phase 4): the builder is in three tabs, so each set of controls stands alone:
 * Content (outline, lesson editor with video, captions), Details (details, staff, assignment) and
 * Publish (publication, corrections, clone, then archive set apart). The selected tab is in ?tab=.
 * The selected lesson is in ?lesson= (WP-1), so a refresh or Back returns to it, and unsaved text is
 * protected by <UnsavedChanges>.
 * The same panels, props and calls as before; the same tabs for Platform Admins on platform courses.
 */
const TAB_IDS = ['content', 'details', 'publish'] as const
type TabId = (typeof TAB_IDS)[number]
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
      {data.state === 'loading' ? <LoadingBlock label="Loading course" shape="editor" /> : null}
      {data.state === 'error' ? <ErrorBanner error={data.error} onRetry={data.reload} /> : null}
      {data.state === 'ready' && !data.data ? (
        decided?.courseId === courseId ? <Decided title={decided.title} decision={decided.decision} coursesPath={org ? `/o/${org.slug}/teach/courses` : '/admin/courses'} /> : <NotFound />
      ) : null}
      {data.state === 'ready' && data.data && person ? (
        <UnsavedChanges key={courseId} message="You have changes or files that aren't saved yet. If you leave now, they're lost.">
          {data.reloadError ? <ReloadFailed error={data.reloadError} onRetry={data.reload} /> : null}
          <Editor
            course={data.data}
            userId={userId ?? ''}
            isOrgAdmin={!!org?.roles.includes('org_admin')}
            orgId={org?.id ?? null}
            isPlatformAdmin={person.isPlatformAdmin}
            teachBase={org ? `/o/${org.slug}/teach` : '/admin'}
            onChanged={data.reload}
            onDecided={(decision) => setDecided({ courseId, title: data.data!.title, decision })}
          />
        </UnsavedChanges>
      ) : null}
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
        <p className={styles.muted}>
          {decision === 'approved'
            ? 'The course is now published in its organization. You could open it only while it waited for a decision.'
            : 'The course is a draft again, and its course staff can edit it. You could open it only while it waited for a decision.'}
        </p>
        <ButtonLink to={coursesPath} variant="neutral">
          Back to courses
        </ButtonLink>
        </div>
      </Card>
      <FocusOnOpen target="decided-heading" />
    </>
  )
}

function Editor({
  course,
  userId,
  isOrgAdmin,
  orgId,
  isPlatformAdmin,
  teachBase,
  onChanged: reloadCourse,
  onDecided,
}: {
  course: AuthoringCourse
  userId: string
  isOrgAdmin: boolean
  orgId: string | null
  isPlatformAdmin: boolean
  teachBase: string
  onChanged: () => void
  onDecided: (decision: Decision) => void
}) {
  const lessons = course.modules.flatMap((m) => m.lessons)
  const [params, setParams] = useSearchParams()
  const selectedId = params.get('lesson')
  // Without a (valid) lesson in the address the first one opens, and stays open by ID: reordering or adding
  // lessons must not swap the lesson someone is typing in.
  const [openedId, setOpenedId] = useState(lessons[0]?.id ?? null)
  const opened = lessons.find((l) => l.id === openedId) ?? lessons[0] ?? null
  if (opened && opened.id !== openedId) setOpenedId(opened.id)
  const selected = lessons.find((l) => l.id === selectedId) ?? opened
  const [adding, setAdding] = useState<string | null>(null)
  const [justAdded, setJustAdded] = useState<string | null>(null)
  const isStaff = course.staff.some((s) => s.userId === userId)
  const editable = isStaff && course.status === 'draft' && course.publicationRequestedAt === null
  const platform = course.ownerType === 'platform'
  // WP-4: what is left before the course can be proposed; asked again after every change and when a tab opens.
  const checklist = useResource(() => (editable ? publicationChecklist(course.id) : Promise.resolve(null)), `${course.id}:${editable}`)
  // A failure here only leaves the notice out.
  const declined = useResource(() => (editable ? lastDecline(course.id).catch(() => null) : Promise.resolve(null)), `${course.id}:${editable}`)
  const unmet = editable && checklist.state === 'ready' ? (checklist.data ?? []) : []
  // Shared by the lesson's caption status and the confirmation panel, so neither shows an older answer than the
  // other. Read only where it is shown, and only once a video is stored: captions belong to one.
  // D39 #7: the owning organization's admins confirm the captions of organization-only videos.
  const confirmsCaptions = !platform && isOrgAdmin && orgId === course.orgId && course.visibility === 'organization' && course.status === 'draft'
  const showsCaptions = course.visibility === 'organization' && (confirmsCaptions ? lessons.some((l) => l.videoPath) : Boolean(selected?.videoPath))
  const captions = useResource(() => (showsCaptions ? captionStatus(course.id) : Promise.resolve([])), `${course.id}:${showsCaptions}`, { keepOnReloadError: true })
  const onChanged = () => {
    reloadCourse()
    checklist.reload()
    captions.reload()
  }
  // L2, P1, P22: who may approve publication of this course.
  const canApprove = platform ? isPlatformAdmin : isOrgAdmin || isPlatformAdmin
  // Q-P4-1: who may decide corrections (never Platform Admins for organization courses, L11 P3).
  const canDecideCorrections = platform ? isPlatformAdmin : isOrgAdmin
  // Q-07-10: organization courses are archived only by an Organization Admin of the owning
  // organization. A Platform Admin does not qualify merely by being a Platform Admin; they
  // qualify only if they independently hold Organization Admin there. Platform courses are
  // archived by Platform Admins.
  const canArchive = platform ? isPlatformAdmin : isOrgAdmin && orgId !== null && orgId === course.orgId
  const status = courseStatus(course)
  const coursesPath = platform ? '/admin/courses' : `${teachBase}/courses`
  const requested = params.get('tab')
  const tab: TabId = TAB_IDS.includes(requested as TabId) ? (requested as TabId) : 'content'
  // A copy, never the current object: a navigation that is held must leave the address as it was.
  const setParam = (changes: { tab?: TabId; lesson?: string }) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        for (const [name, value] of Object.entries(changes)) next.set(name, value)
        return next
      },
      { replace: true },
    )
  // WP-4: from a checklist item to the place that settles it, with focus there.
  const [focusOn, setFocusOn] = useState<string | null>(null)
  const goToFix = (target: FixTarget) => {
    switch (target.to) {
      case 'first-lesson':
      case 'module': {
        const moduleId = target.to === 'module' ? target.moduleId : (course.modules[0]?.id ?? null)
        // The module's "Add lesson" form takes the focus itself when it opens.
        setAdding(moduleId)
        setFocusOn(moduleId ? null : 'new-module')
        setParam({ tab: 'content' })
        break
      }
      case 'lesson':
        setJustAdded(null)
        setFocusOn(`${target.part}-${target.lessonId}`)
        setParam({ tab: 'content', lesson: target.lessonId })
        break
      case 'details':
        setFocusOn({ cover: 'cover-image-heading', visibility: 'course-visibility', documents: `course-documents-${course.id}`, summary: 'course-summary' }[target.field])
        setParam({ tab: 'details' })
        break
      case 'quiz':
        break // A link: the quiz builder is a page of its own.
    }
  }
  const focusHere = focusOn ? <FocusOnOpen target={focusOn} onDone={() => setFocusOn(null)} /> : null

  return (
    <>
      <PageTrail
        trail={[
          { label: 'Courses', to: coursesPath },
          { label: course.title },
        ]}
      />

      <PageHeader
        title={
          <>
            {course.title} <Badge tone={status.tone}>{status.label}</Badge>
          </>
        }
        description="Course builder"
        actions={
          isStaff ? (
            // CM3-3 (G13): see the course as a learner does; nothing is recorded.
            <ButtonLink to={`${coursesPath}/${course.id}/preview`} variant="secondary" size="sm">
              Preview as learner
            </ButtonLink>
          ) : undefined
        }
      />

      {declined.data ? (
        <Banner tone="warning" icon="alert" live={false}>
          <strong>Not approved on {formatDate(declined.data.declinedAt)}.</strong> The approver wrote: “{declined.data.reason}” Make the changes, then propose the course again.
        </Banner>
      ) : null}

      <Tabs
        label="Course builder sections"
        value={tab}
        onChange={(id) => {
          if (id === tab) return
          setFocusOn(null)
          setParam({ tab: id as TabId })
          checklist.reload()
        }}
        items={[
          {
            id: 'content',
            label: 'Content',
            content: (
              <div className={styles.tabBody}>
                {course.modules.length > 0 || editable ? (
                  <div className={base.layout}>
                    <OutlinePanel course={course} editable={editable} isStaff={isStaff} outlineOnly={!isStaff && !canArchive} selectedId={selected?.id ?? null} statusOf={(id) => lessonStatus(unmet, id, course.visibility === 'public')} adding={adding} onAdding={setAdding} onSelect={(id) => {
                      setJustAdded(null)
                      if (id !== selected?.id) setParam({ lesson: id })
                    }} onLessonAdded={(id) => {
                      setJustAdded(id)
                      setParam({ lesson: id })
                    }} onChanged={onChanged} />
                    {selected ? (
                      <LessonPanel
                        key={selected.id}
                        course={course}
                        lesson={selected}
                        captions={captions}
                        editable={editable}
                        quizPath={`${platform ? '/admin/courses' : `${teachBase}/courses`}/${course.id}/quizzes/${selected.id}`}
                        justAdded={selected.id === justAdded}
                        onOpened={() => setJustAdded(null)}
                        onChanged={onChanged}
                      />
                    ) : editable ? (
                      <FirstSteps firstModule={course.modules[0] ?? null} onAddLesson={setAdding} />
                    ) : (
                      <p className={styles.muted}>This course has no lessons.</p>
                    )}
                  </div>
                ) : (
                  <p className={styles.muted}>This course has no lessons.</p>
                )}
                {confirmsCaptions ? (
                  <CaptionConfirmationPanel course={course} tracks={captions} onConfirmed={onChanged} />
                ) : null}
                {focusHere}
              </div>
            ),
          },
          {
            id: 'details',
            label: 'Details',
            content: (
              <div className={styles.panelGrid}>
                <DetailsPanel course={course} editable={editable} onChanged={onChanged} />
                <CourseFactsPanel course={course} canEdit={editable || (course.status === 'published' && canArchive)} isOwnerAdmin={canArchive} onChanged={onChanged} />
                {course.status === 'published' && !platform && canArchive ? <AccessPanel course={course} onChanged={reloadCourse} /> : null}
                {isStaff ? <CourseDocumentsPanel course={course} editable={editable} /> : null}
                {!platform ? <StaffPanel course={course} isOrgAdmin={isOrgAdmin} editable={course.status === 'draft'} onChanged={onChanged} /> : null}
                {course.status === 'published' && !platform && isOrgAdmin ? <AssignPanel course={course} /> : null}
                {focusHere}
              </div>
            ),
          },
          {
            id: 'publish',
            label: 'Publish',
            count: unmet.length || undefined,
            countLabel: 'left to do',
            content: (
              <div className={styles.panelGrid}>
                <PublicationPanel course={course} userId={userId} isStaff={isStaff} canApprove={canApprove} canPreview={isStaff || canArchive} canAssign={!platform && isOrgAdmin} checklist={checklist} onFix={goToFix} teachBase={teachBase} onChanged={onChanged} onDecided={onDecided} />
                {course.status === 'published' && (isStaff || canDecideCorrections) ? (
                  <CorrectionsPanel
                    key={selected?.id ?? 'course'}
                    course={course}
                    lesson={selected}
                    canDecide={canDecideCorrections}
                    canPropose={isStaff || canDecideCorrections}
                  />
                ) : null}
                {(course.status === 'published' || (course.status === 'draft' && !course.publicationRequestedAt)) && canArchive ? <ArchivePanel course={course} onChanged={reloadCourse} /> : null}
              </div>
            ),
          },
        ]}
      />
    </>
  )
}

/** WP-4: what to do next in a draft that has no lessons yet. The new lesson then opens by itself. */
function FirstSteps({ firstModule, onAddLesson }: { firstModule: { id: string; title: string } | null; onAddLesson: (moduleId: string) => void }) {
  return (
    <Card as="section" padding="md" aria-label="First steps" className={base.editor}>
      <CardHeader title={firstModule ? 'Add your first lesson' : 'Add your first module'} subtitle={firstModule ? 'Step 2 of 2' : 'Step 1 of 2'} headingLevel="h2" size="md" />
      <div className={styles.stack}>
        <p>
          {firstModule
            ? 'A lesson is something to read, a video or a quiz. It goes inside a module, and opens here as soon as you add it.'
            : 'A module is a group of lessons, such as a topic or a week. Every lesson belongs to one.'}
        </p>
        <div>
          <Button
            variant="secondary"
            onClick={() => {
              if (firstModule) onAddLesson(firstModule.id)
              else document.getElementById('new-module')?.focus()
            }}
          >
            {firstModule ? `Add a lesson to ${firstModule.title}` : 'Name your first module'}
          </Button>
        </div>
      </div>
    </Card>
  )
}
