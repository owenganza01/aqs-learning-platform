import { AppError, callFunction, client, query, rpc, rpcIfPresent, toAppError } from '../api'
import { anyOfContains, closestFirst, likePattern, searchWords, tellingWords } from './search-filter'

/*
 * Learner data: catalog, course outline, enrolment, lessons, files and progress. Every query
 * runs with the person's own token, so the row rules decide what comes back (F1, L8, P11,
 * L13); a course the person may not see simply is not returned.
 */

export type LessonType = 'reading' | 'video' | 'quiz'

export interface CourseSummary {
  id: string
  title: string
  slug: string
  summary: string
  /** 0039 (Phase 3): one-line tagline, or null. Course data behind the course row rules. */
  tagline: string | null
  /** 0046: subject area, level, time in minutes and outcomes; null or empty when not set. */
  category: string | null
  level: string | null
  durationMinutes: number | null
  outcomes: string[]
  thumbnailPath: string | null
  visibility: 'public' | 'organization'
  enrollmentPolicy: 'open' | 'assigned'
  ownerType: 'platform' | 'organization'
  orgId: string | null
  status: 'draft' | 'published' | 'archived'
  moduleCount: number
  lessonCount: number
}

export interface OutlineLesson {
  id: string
  title: string
  type: LessonType
  position: number
  isPreview: boolean
}

export interface OutlineModule {
  id: string
  title: string
  position: number
  lessons: OutlineLesson[]
}

export interface Enrollment {
  id: string
  courseId: string
  status: 'active' | 'completed'
  source: 'self' | 'assigned'
  enrolledAt: string
  dueAt: string | null
  completedAt: string | null
}

type CourseRow = {
  id: string
  title: string
  slug: string
  summary: string
  tagline?: string | null
  category?: string | null
  level?: string | null
  duration_minutes?: number | null
  outcomes?: string[] | null
  thumbnail_path: string | null
  visibility: CourseSummary['visibility']
  enrollment_policy: CourseSummary['enrollmentPolicy']
  owner_type: CourseSummary['ownerType']
  org_id: string | null
  status: CourseSummary['status']
  course_modules?: Array<{
    id: string
    title: string
    position: number
    lessons: Array<{ id: string; title: string; type: LessonType; position: number; is_preview: boolean }> | null
  }> | null
}

const COURSE_COLUMNS = 'id, title, slug, summary, tagline, category, level, duration_minutes, outcomes, thumbnail_path, visibility, enrollment_policy, owner_type, org_id, status'
const OUTLINE = 'course_modules(id, title, position, lessons(id, title, type, position, is_preview))'

function outlineOf(row: CourseRow): OutlineModule[] {
  return (row.course_modules ?? [])
    .map((m) => ({
      id: m.id,
      title: m.title,
      position: m.position,
      lessons: (m.lessons ?? [])
        .map((l) => ({ id: l.id, title: l.title, type: l.type, position: l.position, isPreview: l.is_preview }))
        .sort((a, b) => a.position - b.position),
    }))
    .sort((a, b) => a.position - b.position)
}

function summaryOf(row: CourseRow): CourseSummary {
  const outline = outlineOf(row)
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    summary: row.summary,
    tagline: row.tagline ?? null,
    category: row.category ?? null,
    level: row.level ?? null,
    durationMinutes: row.duration_minutes ?? null,
    outcomes: row.outcomes ?? [],
    thumbnailPath: row.thumbnail_path,
    visibility: row.visibility,
    enrollmentPolicy: row.enrollment_policy,
    ownerType: row.owner_type,
    orgId: row.org_id,
    status: row.status,
    moduleCount: outline.length,
    lessonCount: outline.reduce((n, m) => n + m.lessons.length, 0),
  }
}

function enrollmentOf(row: {
  id: string
  course_id: string
  status: Enrollment['status']
  source: Enrollment['source']
  enrolled_at: string
  due_at: string | null
  completed_at: string | null
}): Enrollment {
  return {
    id: row.id,
    courseId: row.course_id,
    status: row.status,
    source: row.source,
    enrolledAt: row.enrolled_at,
    dueAt: row.due_at,
    completedAt: row.completed_at,
  }
}

export type CourseWithOutline = CourseSummary & { outline: OutlineModule[] }

/** Published courses this person (or a signed-out visitor) may see, with their outlines. */
export async function listCatalog(): Promise<CourseWithOutline[]> {
  const rows = await query<CourseRow[]>((db) =>
    db.from('courses').select(`${COURSE_COLUMNS}, ${OUTLINE}`).eq('status', 'published').order('title'),
  )
  return rows.map((row) => ({ ...summaryOf(row), outline: outlineOf(row) }))
}

/**
 * Featured courses on the landing page (CM3-7, G10): real published PUBLIC courses only, newest
 * first, at most `limit`. No invented courses; the section hides itself when there are none.
 */
export async function featuredCourses(limit = 6): Promise<CourseSummary[]> {
  const rows = await query<CourseRow[]>((db) =>
    db
      .from('courses')
      .select(`${COURSE_COLUMNS}, ${OUTLINE}`)
      .eq('status', 'published')
      .eq('visibility', 'public')
      .order('published_at', { ascending: false })
      .limit(limit),
  )
  return rows.map(summaryOf)
}

export const CATALOG_PAGE_SIZE = 12

/**
 * The part of a search that looks in lesson titles, which everyone who can see a course can read in its outline.
 * It names its columns because a visitor may read only some of them (an empty embed is refused). Each word needs its
 * own, so that two words may be found in two different lessons.
 */
const foundInLessons = (name: string) => `${name}:course_modules(id,lessons!inner(id))`

export interface CatalogFilter {
  search: string
  category?: string
  level?: string
}

const SEARCH_COLUMNS = ['title', 'tagline', 'summary']

export interface CatalogPage {
  courses: CourseSummary[]
  total: number
  /** No course has every word that was searched for; these have some of them. */
  closest?: boolean
}

/** The published courses that fit the filter, with every word somewhere in the course, or with any of them. */
async function searchCatalog(words: string[], need: 'all' | 'any', { category, level }: CatalogFilter, from: number, size: number): Promise<{ rows: CourseRow[]; total: number }> {
  const terms = words.map((word, i) => ({ word, found: `found${i}` }))
  let result
  try {
    let q = client().from('courses').select(`${COURSE_COLUMNS}, ${[OUTLINE, ...terms.map(({ found }) => foundInLessons(found))].join(', ')}`, { count: 'exact' }).eq('status', 'published')
    const conditions = terms.map(({ word, found }) => `${anyOfContains(SEARCH_COLUMNS, word)},${found}.not.is.null`)
    for (const { word, found } of terms) q = q.ilike(`${found}.lessons.title`, likePattern(word))
    // Several or() conditions on one request must all hold.
    for (const condition of need === 'all' ? conditions : [conditions.join(',')]) q = q.or(condition)
    if (category) q = q.eq('category', category)
    if (level) q = q.eq('level', level)
    result = await q.order('title').order('id').range(from, from + size - 1)
  } catch (error) {
    throw toAppError(error)
  }
  // Beyond the last course the database refuses the page and gives no total: nothing from here on.
  if (result.error?.code === 'PGRST103') return { rows: [], total: 0 }
  if (result.error) throw toAppError(result.error)
  const rows = (result.data ?? []) as unknown as CourseRow[]
  // The client reports NaN (not null) when the server sends no total; fall back to what was fetched.
  const total = typeof result.count === 'number' && Number.isFinite(result.count) ? result.count : from + rows.length
  return { rows, total }
}

/** Enough to rank the closest courses; only the first page of them is shown. */
const CLOSEST_FETCHED = 50

/**
 * One page of the catalog (CM3-2, G30): the database pages and counts (`count: 'exact'`), and the
 * search runs there too, so only one page of courses is fetched. It looks in the title, the short line, the
 * summary and the lesson titles, and every word must be in one of them. When no course has them all ("scam
 * emails"), it gives the closest instead: those with most of the words. Row rules still decide which courses
 * the person may see (F1, L8).
 */
export async function listCatalogPage(page: number, filter: CatalogFilter, pageSize = CATALOG_PAGE_SIZE): Promise<CatalogPage> {
  const words = searchWords(filter.search)
  const { rows, total } = await searchCatalog(words, 'all', filter, Math.max(0, (page - 1) * pageSize), pageSize)
  const telling = tellingWords(words)
  if (total > 0 || words.length < 2 || telling.length === 0) return { courses: rows.map(summaryOf), total }
  const some = await searchCatalog(telling, 'any', filter, 0, CLOSEST_FETCHED)
  const text = (row: CourseRow) => [row.title, row.tagline, row.summary, ...outlineOf(row).flatMap((m) => m.lessons.map((l) => l.title))].join(' ')
  const courses = closestFirst(some.rows, text, telling).slice(0, pageSize).map(summaryOf)
  return { courses, total: courses.length, closest: courses.length > 0 }
}

/** The subjects of the published courses this person may see, A to Z (0046). */
export async function listCatalogCategories(): Promise<string[]> {
  const rows = await query<Array<{ category: string | null }>>((db) => db.from('courses').select('category').eq('status', 'published').not('category', 'is', null))
  return [...new Set(rows.map((r) => r.category).filter((c): c is string => Boolean(c)))].sort((a, b) => a.localeCompare(b))
}

/** Courses by ID with their outlines (any status the person may see, e.g. archived, L13). */
export async function listCoursesWithOutline(ids: string[]): Promise<CourseWithOutline[]> {
  if (ids.length === 0) return []
  const rows = await query<CourseRow[]>((db) => db.from('courses').select(`${COURSE_COLUMNS}, ${OUTLINE}`).in('id', ids))
  return rows.map((row) => ({ ...summaryOf(row), outline: outlineOf(row) }))
}

export interface CourseDetail {
  course: CourseSummary
  outline: OutlineModule[]
  instructors: string[]
}

export async function getCourseDetail(courseId: string): Promise<CourseDetail | null> {
  const [row, instructors] = await Promise.all([
    query<CourseRow | null>((db) =>
      db.from('courses').select(`${COURSE_COLUMNS}, ${OUTLINE}`).eq('id', courseId).maybeSingle(),
    ),
    query<Array<{ display_name: string }>>((db) =>
      db.from('course_instructor_names').select('display_name').eq('course_id', courseId),
    ),
  ])
  if (!row) return null
  return { course: summaryOf(row), outline: outlineOf(row), instructors: instructors.map((i) => i.display_name) }
}

export async function myEnrollments(userId: string): Promise<Enrollment[]> {
  const rows = await query<Parameters<typeof enrollmentOf>[0][]>((db) =>
    db
      .from('enrollments')
      .select('id, course_id, status, source, enrolled_at, due_at, completed_at')
      .eq('user_id', userId)
      .order('enrolled_at', { ascending: false }),
  )
  return rows.map(enrollmentOf)
}

export async function myEnrollmentFor(userId: string, courseId: string): Promise<Enrollment | null> {
  const row = await query<Parameters<typeof enrollmentOf>[0] | null>((db) =>
    db
      .from('enrollments')
      .select('id, course_id, status, source, enrolled_at, due_at, completed_at')
      .eq('user_id', userId)
      .eq('course_id', courseId)
      .maybeSingle(),
  )
  return row ? enrollmentOf(row) : null
}

/** IDs of the lessons this person has completed, per course. */
export async function myCompletedLessons(userId: string, courseIds?: string[]): Promise<Map<string, Set<string>>> {
  const rows = await query<Array<{ course_id: string; lesson_id: string }>>((db) => {
    let q = db.from('lesson_progress').select('course_id, lesson_id').eq('user_id', userId)
    if (courseIds && courseIds.length > 0) q = q.in('course_id', courseIds)
    return q
  })
  const byCourse = new Map<string, Set<string>>()
  for (const row of rows) {
    const set = byCourse.get(row.course_id) ?? new Set<string>()
    set.add(row.lesson_id)
    byCourse.set(row.course_id, set)
  }
  return byCourse
}

export async function enrol(courseId: string): Promise<void> {
  await rpc('enrol_in_course', { p_course: courseId })
}

export async function completeLesson(lessonId: string): Promise<void> {
  await rpc('complete_lesson', { p_lesson: lessonId })
}

export interface LessonContent {
  body: string
  videoPath: string | null
  youtubeId: string | null
  resources: Array<{ id: string; fileName: string; contentType: string; sizeBytes: number; downloadable: boolean }>
}

export async function getLessonContent(lessonId: string): Promise<LessonContent> {
  const [content, resources] = await Promise.all([
    query<{ body: string; video_path: string | null; youtube_id: string | null } | null>((db) =>
      db.from('lesson_contents').select('body, video_path, youtube_id').eq('lesson_id', lessonId).maybeSingle(),
    ),
    query<Array<{ id: string; file_name: string; content_type: string; size_bytes: number; downloadable: boolean }>>((db) =>
      db
        .from('lesson_resources')
        .select('id, file_name, content_type, size_bytes, downloadable')
        .eq('lesson_id', lessonId)
        .order('file_name'),
    ),
  ])
  return {
    body: content?.body ?? '',
    videoPath: content?.video_path ?? null,
    youtubeId: content?.youtube_id ?? null,
    resources: resources.map((r) => ({
      id: r.id,
      fileName: r.file_name,
      contentType: r.content_type,
      sizeBytes: r.size_bytes,
      downloadable: r.downloadable,
    })),
  }
}

/**
 * A10: documents for the whole course (no lesson), for an enrolled learner. The database decides who
 * sees them (the same rule as lesson files: enrolled learners of a published or archived course, course
 * staff and the organisation's admins); a learner can open only the downloadable ones (media-url).
 */
export async function getCourseDocuments(courseId: string): Promise<LessonContent['resources']> {
  const rows = await query<Array<{ id: string; file_name: string; content_type: string; size_bytes: number; downloadable: boolean }>>((db) =>
    db
      .from('lesson_resources')
      .select('id, file_name, content_type, size_bytes, downloadable')
      .eq('course_id', courseId)
      .is('lesson_id', null)
      .order('file_name'),
  )
  return rows.map((r) => ({ id: r.id, fileName: r.file_name, contentType: r.content_type, sizeBytes: r.size_bytes, downloadable: r.downloadable }))
}

/** A 15-minute signed URL from the media-url Edge Function (P16). */
export async function mediaUrl(kind: 'resource' | 'video' | 'thumbnail', id: string): Promise<{ url: string; expiresAt: string }> {
  return callFunction('media-url', { kind, id })
}

/**
 * A10: a 15-minute URL that shows a lesson file (PDF, image) in the browser instead of saving it.
 * Same access rule as a download (media_access: staff, or learners when downloadable, L7(a)). A
 * media-url deployed before A10 refuses the flag; the file is then opened as a download.
 */
export async function resourceViewUrl(id: string): Promise<{ url: string; expiresAt: string }> {
  try {
    return await callFunction('media-url', { kind: 'resource', id, download: false })
  } catch (error) {
    if (error instanceof AppError && error.kind === 'invalid') return mediaUrl('resource', id)
    throw error
  }
}

/** Public URL of a thumbnail in the public bucket, or null when it is private. */
export function publicThumbnailUrl(thumbnailPath: string | null): string | null {
  if (!thumbnailPath || !thumbnailPath.startsWith('course-thumbnails/')) return null
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined
  return base ? `${base}/storage/v1/object/public/${thumbnailPath}` : null
}

/**
 * D38 #10 (Q-08-1): titles of the caller's own enrolled courses, readable even while the
 * course's organization is suspended (P11 hides everything else). Own enrolments only.
 * Before migration 0016 the function does not exist; the list is then empty and such
 * courses stay hidden as before.
 */
export async function myEnrolledCourseTitles(): Promise<Map<string, { title: string; orgActive: boolean }>> {
  const { data, error } = await client().rpc('my_enrolled_course_titles')
  if (error?.code === 'PGRST202') return new Map() // Transition only: remove once 0016 is applied everywhere.
  if (error) throw toAppError(error)
  return new Map(
    ((data ?? []) as Array<{ course_id: string; title: string; org_is_active: boolean }>).map((r) => [
      r.course_id,
      { title: r.title, orgActive: r.org_is_active },
    ]),
  )
}

/** Names of the caller's own organizations, also of those whose row they can't read (0053); empty before that migration. */
export async function myOrganizationNames(): Promise<Map<string, string>> {
  const answer = await rpcIfPresent<Array<{ org_id: string; name: string }>>('my_organization_names', {})
  return new Map(answer.missing ? [] : answer.value.map((r) => [r.org_id, r.name]))
}
