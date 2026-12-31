import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router'
import { PublicLayout } from '../../../components/layout/PublicLayout'
import { Button, EmptyState, Pagination, Select, Skeleton, TextField } from '../../../components/ui'
import { useAuth } from '../../../lib/auth-context'
import { countOf } from '../../../lib/plural'
import styles from './Catalog.module.css'
import { PageHeader } from '../../../components/layout/PageHeader'
import { LiveShell } from '../../components/LiveShell'
import { Loaded } from '../../components/States'
import { COURSE_LEVELS } from '../../course-presentation'
import { CATALOG_PAGE_SIZE, listCatalogCategories, listCatalogPage } from '../../data/learning'
import { learnerShell } from '../../navigation'
import { useListAddress } from '../../useListAddress'
import { useResource } from '../../useResource'
import { CourseCard } from '../../components/CourseCard/CourseCard'
import { PLATFORM_TUTORIALS } from '../../../content/public-site'
import { PlatformTutorials, TutorialsComingNotice } from '../../../pages/catalog/PlatformTutorials'

/*
 * Course catalog at /catalog. Signed-out visitors see the public courses (F1, L8) in the public
 * layout; signed-in people also see their organizations' courses (row rules decide) in the
 * learner shell. Layout from the catalog design draft (CatalogPage.tsx).
 * I7: search by topic or title (case-insensitive, on the courses already allowed by the row rules).
 * CM3-2 (G30): the database pages the list (12 per page, `count: 'exact'`) and runs the search,
 * so only one page is fetched; a new search or filter starts again at page 1. Subject and level (0046) are
 * offered once courses have them, and only the subjects this person can see.
 * Client request (11 November 2026): the page is called Courses and starts with the public platform
 * tutorials, kept apart from the course list under its own heading.
 */
/** A.3: the full tutorial cards show once any tutorial has an approved video; until then, one line below the courses. */
const TUTORIAL_VIDEOS = PLATFORM_TUTORIALS.some((tutorial) => Boolean(tutorial.youtubeId))

export default function LiveCatalog() {
  const { session } = useAuth()
  // The search runs in the database: `term` waits for a pause in typing before asking again.
  const { params, term, page, text, setText, change } = useListAddress()
  const person = session?.user.id ?? 'anon'
  // The filters are a help, not the page: if their list fails, the courses still show.
  const subjects = useResource(() => listCatalogCategories(), `subjects:${person}`, { keepAs: 'catalog-subjects' })
  // Only what the boxes below can show is asked for, so an old or mistyped address never hides courses unseen.
  const subject = params.get('subject') ?? ''
  const category = subjects.state === 'loading' || subjects.data?.includes(subject) ? subject : ''
  const level = subjects.state === 'loading' || subjects.data?.length ? (COURSE_LEVELS.find((name) => name === params.get('level')) ?? '') : ''
  const catalog = useResource(() => listCatalogPage(page, { search: term, category, level }), `catalog:${person}:${term}|${category}|${level}:${page}`, { keepAs: 'catalog' })
  const filtered = Boolean(term || category || level)
  const pageCount = catalog.state === 'ready' ? Math.max(1, Math.ceil(catalog.data.total / CATALOG_PAGE_SIZE)) : page
  // A page that no longer exists: open the last one, or the first when the database did not say how many there are.
  const gone = page > pageCount
  useEffect(() => {
    // After this effect: the address changes at once, which React does not allow inside one.
    if (gone) queueMicrotask(() => change({ page: pageCount > 1 ? String(pageCount) : '' }))
  }, [gone, pageCount, change])
  const loading = catalog.state === 'loading' || gone
  /** From a search that found nothing: back to every course, with the cursor in the search box again. */
  function showAll() {
    setText('')
    change({ q: '', subject: '', level: '', page: '' })
    filtersRef.current?.querySelector('input')?.focus()
  }
  // On a phone the keyboard covers the lower part of the screen, and for visitors the tutorials come first. When a
  // search starts and its results would begin in the lower half, bring the search box to the top, results below it.
  const filtersRef = useRef<HTMLDivElement>(null)
  const resultsRef = useRef<HTMLDivElement>(null)
  // A search the page was opened with (Back, reload) has not just started.
  const arrivedWith = useRef<string | null>(term)
  useEffect(() => {
    if (term === arrivedWith.current) return
    arrivedWith.current = null
    if (!term || !resultsRef.current) return
    const visible = window.visualViewport?.height ?? window.innerHeight
    if (resultsRef.current.getBoundingClientRect().top > visible / 2) filtersRef.current?.scrollIntoView({ block: 'start' })
  }, [term])

  const body: ReactNode = (
    <>
      {session ? (
        <PageHeader title="Find courses" description="Courses from your organizations, and courses open to everyone." />
      ) : (
      <header className={styles.header}>
        <h1 className={styles.title}>Courses</h1>
        <p className={styles.intro}>Browse the courses that are open to everyone. You only need to sign in to enroll.</p>
        {/* Which courses are public can change (D48), so this says where the others are, not which ones they are. */}
        <p className={styles.intro}>
          If your organization uses AQS, <Link to="/sign-in">sign in</Link> to see its own courses too. To train your staff,{' '}
          <Link to="/request-workspace">request a workspace</Link>.
        </p>
      </header>
      )}
      {TUTORIAL_VIDEOS && !session ? <PlatformTutorials /> : null}
      {session ? null : (
        <h2 className={styles.sectionTitle} id="catalog-courses-heading">
          Public courses
        </h2>
      )}
      {filtered || loading || (catalog.state === 'ready' && catalog.data.total > 0) ? (
        <div className={styles.filters} ref={filtersRef}>
          <div className={styles.search}>
            <TextField label="Search courses" type="search" placeholder="Search by topic or title" value={text} onChange={(event) => setText(event.target.value)} />
          </div>
          {subjects.data && subjects.data.length > 0 ? (
            <>
              <div className={styles.subject}>
                <Select id="catalog-subject" label="Subject" value={category} onChange={(event) => change({ subject: event.target.value, page: '' })} options={[{ value: '', label: 'All subjects' }, ...subjects.data.map((name) => ({ value: name, label: name }))]} />
              </div>
              <div className={styles.level}>
                <Select id="catalog-level" label="Level" value={level} onChange={(event) => change({ level: event.target.value, page: '' })} options={[{ value: '', label: 'Any level' }, ...COURSE_LEVELS.map((name) => ({ value: name, label: name }))]} />
              </div>
            </>
          ) : null}
          <p className={styles.count} role="status">
            {catalog.state === 'ready' && !gone ? (catalog.data.closest ? `${catalog.data.total} close ${catalog.data.total === 1 ? 'match' : 'matches'}` : filtered ? `${countOf(catalog.data.total, 'course')} match` : countOf(catalog.data.total, 'course')) : ''}
          </p>
        </div>
      ) : null}
      {/* CM3-8: course-card-shaped skeletons while a page of the catalog loads. */}
      <div ref={resultsRef}>
      {loading ? (
        <CatalogSkeleton />
      ) : (
      <Loaded resource={catalog} label="Loading courses">
        {({ courses, total, closest }) => {
          if (total === 0 && !filtered) {
            return <EmptyState illustration="no-courses" title={session ? 'No courses yet' : 'No public courses yet'} description="New courses will appear here when they are published." />
          }
          const start = total === 0 ? 0 : (page - 1) * CATALOG_PAGE_SIZE + 1
          return (
            <>
              {courses.length === 0 ? (
                <EmptyState illustration="no-results" title="No matching courses" description={category || level ? 'No course fits this search and these filters. Try another subject or level.' : `No course matches "${term}". Try another word.`} action={<Button variant="secondary" onClick={showAll}>Show all courses</Button>} />
              ) : (
                <>
                  {closest ? <p className={styles.closest}>No course has all of these words. These are the closest.</p> : null}
                  <ul className={styles.grid} {...(session ? { 'aria-label': 'Courses' } : { 'aria-labelledby': 'catalog-courses-heading' })}>
                    {courses.map((course) => (
                      <li key={course.id}>
                        <CourseCard course={course} headingLevel={session ? 'h2' : 'h3'} />
                      </li>
                    ))}
                  </ul>
                  <Pagination
                    page={page}
                    pageCount={pageCount}
                    start={start}
                    end={start + courses.length - 1}
                    total={total}
                    onPageChange={(next) => {
                      change({ page: next > 1 ? String(next) : '' })
                      window.scrollTo({ top: 0 })
                    }}
                    noun="courses"
                    singular="course"
                    label="Course catalog"
                  />
                </>
              )}
            </>
          )
        }}
      </Loaded>
      )}
      </div>
      {/* Someone who is signed in came for a course; the tutorials follow the list. */}
      {TUTORIAL_VIDEOS && session ? (
        <div className={styles.tutorialsAfter}>
          <PlatformTutorials />
        </div>
      ) : null}
      {TUTORIAL_VIDEOS ? null : <TutorialsComingNotice />}
    </>
  )

  if (!session) {
    return (
      <PublicLayout>
        <div className={styles.page}>{body}</div>
      </PublicLayout>
    )
  }
  return <LiveShell shell={learnerShell()}>{body}</LiveShell>
}

/** CM3-8: six course-card-shaped placeholders, in the catalog grid. */
function CatalogSkeleton() {
  return (
    <div aria-busy="true" role="status">
      <span className="visually-hidden">Loading courses</span>
      <ul className={styles.grid} aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i}>
            <article className={styles.placeholder}>
              <Skeleton height={190} width="100%" />
              <Skeleton shape="text" width="75%" height={20} />
              <Skeleton shape="text" width="45%" />
            </article>
          </li>
        ))}
      </ul>
    </div>
  )
}
