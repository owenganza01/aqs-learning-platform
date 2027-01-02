import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { PageHeader } from '../../../../components/layout/PageHeader'
import { Badge, ButtonLink, EmptyState, Pagination, ProgressBar, Select, Table, Tabs, TextField, usePagination, type TableColumn } from '../../../../components/ui'
import { isOverdue } from '../../../../lib/format-date'
import { cx } from '../../../../lib/cx'
import { countOf } from '../../../../lib/plural'
import { rpc } from '../../../api'
import { ListPanel } from '../../../components/ListPanel/ListPanel'
import { LiveShell } from '../../../components/LiveShell'
import { Loaded, ReloadFailed } from '../../../components/States'
import { courseQuizzes } from '../../../data/authoring'
import { formatCompletionDate, formatDate, formatDueDate } from '../../../learner-model'
import { instructorShell } from '../../../navigation'
import { useCurrentOrg } from '../../../org-context'
import { useSession } from '../../../session-context'
import { useResource } from '../../../useResource'
import { myTeachCourses } from '../teach-data'
import { learnerState, type LearnerState } from './learner-state'
import styles from './Learners.module.css'

/*
 * Learners at /o/:orgSlug/teach/learners (redesign, 26 December 2026; Figma page 12, K11): choose a course, then see
 * each learner's progress (P8, G2) or the results of one quiz (P9). The course and the view are in the address
 * (?course=, ?tab=results), so a link opens the same thing. Course staff see names, never email addresses (G2);
 * Organization Admins see their organization's members only (G1). Search, filter and pages work on what is loaded.
 */
const PAGE_SIZE = 20

type LearnerRow = {
  user_id: string
  display_name: string
  source: 'self' | 'assigned'
  status: 'active' | 'completed'
  enrolled_at: string
  due_at: string | null
  completed_at: string | null
  lessons_completed: number
  lessons_total: number
}
type ResultRow = { user_id: string; display_name: string; attempts: number; best_score: number | null; passed: boolean; last_submitted_at: string | null }
type QuizResults = { id: string; lesson: string; rows: ResultRow[] }

const nameOf = (r: { display_name: string }) => r.display_name || 'Learner'

export default function LiveTeachLearners() {
  const org = useCurrentOrg()
  const { userId } = useSession()
  const isAdmin = org.roles.includes('org_admin')
  const courses = useResource(() => myTeachCourses(org.id, userId ?? '', !isAdmin), `${org.id}:${userId}`, { keepAs: 'teach-course-names' })
  const [params, setParams] = useSearchParams()

  // Phase 3 (W35, audit E3): published courses first, archived ones last; the picker opens on a published course.
  const taught = courses.state === 'ready' ? courses.data.filter((c) => c.status !== 'draft').sort((a, b) => Number(a.status === 'archived') - Number(b.status === 'archived')) : []
  const selected = taught.find((c) => c.id === params.get('course')) ?? taught[0] ?? null
  const canAssign = isAdmin && selected?.status === 'published'
  // Issue 89: an admin who isn't on the course staff gets current members only (G1), whether or not someone is left out.
  const membersOnly = isAdmin && selected !== null && !selected.staffIds.includes(userId ?? '')

  return (
    <LiveShell shell={instructorShell(org.slug, org.name)}>
      <PageHeader
        title="Learners"
        description="Who takes each course, how far they are, and how they did."
        actions={
          canAssign ? (
            <ButtonLink iconStart="plus" to={`/o/${org.slug}/teach/courses/${selected.id}?tab=access#assign`}>
              Assign learners
            </ButtonLink>
          ) : undefined
        }
      />
      <Loaded resource={courses} label="Loading courses" loading="table">
        {() =>
          selected ? (
            <CourseLearners
              key={selected.id}
              courseId={selected.id}
              canAssign={canAssign}
              membersOnly={membersOnly}
              closed={selected.status === 'archived'}
              picker={
                <Select
                  id="learners-course"
                  label="Course"
                  value={selected.id}
                  onChange={(e) => {
                    const next = new URLSearchParams(params)
                    next.set('course', e.target.value)
                    setParams(next, { replace: true })
                  }}
                  options={taught.map((c) => ({ value: c.id, label: c.status === 'archived' ? `${c.title} (archived)` : c.title }))}
                />
              }
            />
          ) : (
            <EmptyState title="No learners yet" description="Learners appear here once a course is published and they enroll." />
          )
        }
      </Loaded>
    </LiveShell>
  )
}

/** `closed`: the course is archived. It can no longer be finished, so nobody is late with it. `membersOnly`: suspended and former members are left out. */
function CourseLearners({ courseId, canAssign, membersOnly, closed, picker }: { courseId: string; canAssign: boolean; membersOnly: boolean; closed: boolean; picker: ReactNode }) {
  const [params, setParams] = useSearchParams()
  const view = params.get('tab') === 'results' ? 'results' : 'progress'
  const data = useResource(async () => {
    const [learners, quizzes] = await Promise.all([rpc<LearnerRow[]>('course_learners', { p_course: courseId }), courseQuizzes(courseId)])
    const results = await Promise.all(quizzes.map(async ({ quizId, lesson }) => ({ id: quizId, lesson, rows: await rpc<ResultRow[]>('quiz_results', { p_quiz: quizId }) })))
    const now = Date.now()
    // A quiz can be tried before any lesson is done; that is a start too.
    const tried = new Set(results.flatMap((quiz) => quiz.rows.filter((r) => r.attempts > 0).map((r) => r.user_id)))
    const people = learners.map((r) => ({
      ...r,
      state: learnerState({ completed: r.status === 'completed', overdue: isOverdue(r.due_at, closed || r.status === 'completed', now), started: r.lessons_completed > 0 || tried.has(r.user_id) }),
    }))
    return { people, results }
    // `closed` is in the key: the remembered course list can say "published" until the refreshed one says otherwise.
  }, `${courseId}:${closed}`, { keepOnReloadError: true })

  const people = data.state === 'ready' ? data.data.people : null
  const completed = people?.filter((p) => p.state === 'completed').length ?? 0
  const overdue = people?.filter((p) => p.state === 'overdue').length ?? 0

  return (
    <>
      <div className={styles.course}>
        <div className={styles.picker}>{picker}</div>
        {people && people.length > 0 ? (
          <p className={styles.summary}>
            {countOf(people.length, 'learner')}. {completed} completed.{overdue > 0 ? ` ${overdue} overdue.` : ''}
          </p>
        ) : null}
      </div>
      {membersOnly ? <p className={cx(styles.quiet, styles.note)}>This page shows your current members only. Records of suspended and former members are kept.</p> : null}
      {data.state === 'ready' && data.reloadError ? <ReloadFailed error={data.reloadError} onRetry={data.reload} /> : null}
      <Loaded resource={data} label="Loading learners" loading="table">
        {({ people: rows, results }) => (
          <Tabs
            label="Learners"
            value={view}
            onChange={(id) => {
              const next = new URLSearchParams(params)
              if (id === 'results') next.set('tab', 'results')
              else next.delete('tab')
              setParams(next, { replace: true })
            }}
            items={[
              { id: 'progress', label: 'Progress', count: rows.length, content: <Progress people={rows} canAssign={canAssign} membersOnly={membersOnly} /> },
              { id: 'results', label: 'Quiz results', count: results.length, countLabel: results.length === 1 ? 'quiz' : 'quizzes', content: <Results quizzes={results} membersOnly={membersOnly} /> },
            ]}
          />
        )}
      </Loaded>
    </>
  )
}

type Person = LearnerRow & { state: LearnerState }

const FILTERS: Array<{ value: LearnerState | ''; label: string }> = [
  { value: '', label: 'Everyone' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'not_started', label: 'Not started' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
]

function StateBadge({ person }: { person: Person }) {
  if (person.state === 'completed') return <Badge tone="success">Completed {formatCompletionDate(person.completed_at)}</Badge>
  if (person.state === 'overdue') return <Badge tone="danger">Overdue</Badge>
  return person.state === 'in_progress' ? <Badge tone="info">In progress</Badge> : <Badge>Not started</Badge>
}

const PROGRESS_COLUMNS: Array<TableColumn<Person>> = [
  {
    key: 'name',
    header: 'Learner',
    render: (r) => (
      <div className={styles.person}>
        <span className={styles.name}>{nameOf(r)}</span>
        <span className={styles.quiet}>{r.source === 'assigned' ? 'Assigned' : 'Enrolled on their own'}</span>
      </div>
    ),
  },
  {
    key: 'progress',
    header: 'Progress',
    render: (r) => {
      const share = r.lessons_total ? Math.floor((r.lessons_completed / r.lessons_total) * 100) : 0
      return (
        <div className={styles.progress}>
          <ProgressBar value={share} label={`${nameOf(r)} progress: ${r.lessons_completed} of ${countOf(r.lessons_total, 'lesson')}`} hideLabel />
          <span>{share}%</span>
        </div>
      )
    },
  },
  { key: 'due', header: 'Due', render: (r) => formatDueDate(r.due_at) },
  { key: 'status', header: 'Status', render: (r) => <StateBadge person={r} /> },
]

function Progress({ people, canAssign, membersOnly }: { people: Person[]; canAssign: boolean; membersOnly: boolean }) {
  const [query, setQuery] = useState('')
  const [show, setShow] = useState<LearnerState | ''>('')
  const needle = query.trim().toLowerCase()
  const visible = people.filter((p) => (show === '' || p.state === show) && (needle === '' || nameOf(p).toLowerCase().includes(needle)))
  const paged = usePagination(visible, PAGE_SIZE, `${needle}|${show}`)
  const countIn = (state: LearnerState | '') => (state === '' ? people.length : people.filter((p) => p.state === state).length)
  return (
    <ListPanel
      label="Learner progress"
      toolbar={
        people.length > 0 ? (
          <>
            <TextField id="learner-search" label="Search by name" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
            <Select id="learner-state" label="Show" value={show} onChange={(e) => setShow(e.target.value as LearnerState | '')} options={FILTERS.map((f) => ({ value: f.value, label: `${f.label} (${countIn(f.value)})` }))} />
          </>
        ) : undefined
      }
    >
      <Table
        caption="Learner progress"
        columns={PROGRESS_COLUMNS}
        rows={paged.items}
        getRowKey={(r) => r.user_id}
        emptyMessage={
          people.length === 0 ? (
            <EmptyState title={membersOnly ? 'No current members are enrolled' : 'No one is enrolled yet'} description={canAssign ? 'Use Assign learners to give this course to your members.' : 'Learners appear here when they enroll, or when an Organization Admin assigns the course.'} />
          ) : (
            <EmptyState title="No learners match" description="Try another name, or show everyone." />
          )
        }
      />
      <Pagination label="Learner progress" noun="learners" singular="learner" page={paged.page} pageCount={paged.pageCount} start={paged.start} end={paged.end} total={paged.total} onPageChange={paged.setPage} />
    </ListPanel>
  )
}

const RESULT_COLUMNS: Array<TableColumn<ResultRow>> = [
  { key: 'name', header: 'Learner', render: (r) => <span className={styles.name}>{nameOf(r)}</span> },
  { key: 'attempts', header: 'Attempts', align: 'right', render: (r) => r.attempts },
  { key: 'best', header: 'Best score', align: 'right', render: (r) => (r.best_score === null ? '—' : `${r.best_score}%`) },
  { key: 'passed', header: 'Result', render: (r) => (r.passed ? <Badge tone="success">Passed</Badge> : <Badge>Not passed</Badge>) },
  { key: 'last', header: 'Last attempt', render: (r) => formatDate(r.last_submitted_at) },
]

function Results({ quizzes, membersOnly }: { quizzes: QuizResults[]; membersOnly: boolean }) {
  const [chosen, setChosen] = useState('')
  const [query, setQuery] = useState('')
  const quiz = quizzes.find((q) => q.id === chosen) ?? quizzes[0] ?? null
  const needle = query.trim().toLowerCase()
  const visible = quiz?.rows.filter((r) => needle === '' || nameOf(r).toLowerCase().includes(needle)) ?? []
  const paged = usePagination(visible, PAGE_SIZE, `${quiz?.id}|${needle}`)
  if (!quiz) return <EmptyState title="This course has no quizzes" description="Results appear here for courses with a quiz." />
  const passed = quiz.rows.filter((r) => r.passed).length
  return (
    <div className={styles.results}>
      <ListPanel
        label={`Quiz results: ${quiz.lesson}`}
        toolbar={
          quizzes.length > 1 || quiz.rows.length > 0 ? (
            <>
              <TextField id="result-search" label="Search by name" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
              {quizzes.length > 1 ? <Select id="result-quiz" label="Quiz" value={quiz.id} onChange={(e) => setChosen(e.target.value)} options={quizzes.map((q) => ({ value: q.id, label: q.lesson }))} /> : null}
            </>
          ) : undefined
        }
      >
        <Table
          caption={`Quiz results: ${quiz.lesson}`}
          columns={RESULT_COLUMNS}
          rows={paged.items}
          getRowKey={(r) => r.user_id}
          emptyMessage={
            quiz.rows.length === 0 ? (
              <EmptyState title={membersOnly ? 'No attempts by current members' : 'No attempts yet'} description={`Results appear here after ${membersOnly ? 'they' : 'learners'} submit this quiz.`} />
            ) : (
              <EmptyState title="No learners match" description="Try another name." />
            )
          }
        />
        <Pagination label="Quiz results" noun="learners" singular="learner" page={paged.page} pageCount={paged.pageCount} start={paged.start} end={paged.end} total={paged.total} onPageChange={paged.setPage} />
      </ListPanel>
      {quiz.rows.length > 0 ? (
        <p className={styles.quiet}>
          {quiz.lesson}: {passed} of {countOf(quiz.rows.length, 'learner')} passed.
        </p>
      ) : null}
    </div>
  )
}
