import { AppError, client, query, rpc, rpcIfPresent, toAppError } from '../api'
import { resumeOptions, type OptionDraft, type SaveProgress } from './quiz-save'
import { slugify } from '../slug'
import { checkDocument, contentMatches, DOCUMENT_MESSAGES, SNIFF_BYTES } from '../components/DocumentUpload/document-files'
import type { ChecklistItem } from '../pages/teach/publication-checklist'
import type { LessonType } from './learning'

const MAX_VIDEO_BYTES = 500 * 1024 * 1024
const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024
const VIDEO_TYPES = ['video/mp4', 'video/webm']
const THUMBNAIL_TYPES = ['image/png', 'image/jpeg', 'image/webp']
/**
 * Cache lifetime of uploaded objects, in seconds. Signed URLs live 15 minutes (D20, P16); a CDN
 * that caches by URL must not keep serving a copy for longer than that (audit finding N4).
 */
export const UPLOAD_CACHE_SECONDS = 900

/*
 * Course authoring (P3, T5): every change is a checked database function; uploads go to the
 * exact Storage path a function issued, and the Storage rules accept them only from current
 * course staff while the course is an editable draft (0010).
 */

export type CourseStatus = 'draft' | 'published' | 'archived'

export interface OrgCourse {
  id: string
  title: string
  slug: string
  status: CourseStatus
  visibility: 'public' | 'organization'
  publicationRequestedAt: string | null
  publishedAt: string | null
  staffIds: string[]
  lessonCount: number
  /** For the course list thumbnail (Direction A): the summary's category sets the cover. */
  summary: string | null
  category: string | null
  thumbnailPath: string | null
  /** When the draft was last declined, if it was not proposed again; filled from courseTasks(). */
  declinedAt?: string | null
}

type OrgCourseRow = {
  id: string
  title: string
  slug: string
  status: CourseStatus
  visibility: OrgCourse['visibility']
  publication_requested_at: string | null
  published_at: string | null
  summary?: string | null
  category?: string | null
  thumbnail_path?: string | null
  course_staff: Array<{ user_id: string }> | null
  course_modules: Array<{ lessons: Array<{ id: string }> | null }> | null
}

type CoursePeopleRow = {
  course_id: string
  created_by: string
  publication_requested_by: string | null
  published_by: string | null
  archived_by: string | null
}

/**
 * Q-07-12 (D38): the account IDs of a course's creator and proposer are not readable from the
 * courses table by ordinary users. Staff, the owning organization's admins and Platform Admins
 * read them through public.course_people; anyone else gets no row.
 */
async function coursePeople(ids: string[]): Promise<Map<string, CoursePeopleRow>> {
  if (ids.length === 0) return new Map()
  // 0028: at most 200 ids per call, so larger lists are asked for in batches.
  if (ids.length > 200) {
    const out = new Map<string, CoursePeopleRow>()
    for (let i = 0; i < ids.length; i += 200) for (const [k, v] of await coursePeople(ids.slice(i, i + 200))) out.set(k, v)
    return out
  }
  const { data, error } = await client().rpc('course_people', { p_courses: ids })
  if (error?.code === 'PGRST202') {
    // Transition only: a database without migration 0014 has no course_people yet, and still
    // lets the caller read these columns directly. Remove once 0014 is applied everywhere.
    const legacy = await query<Array<Omit<CoursePeopleRow, 'course_id'> & { id: string }>>((db) =>
      db.from('courses').select('id, created_by, publication_requested_by, published_by, archived_by').in('id', ids),
    )
    return new Map(legacy.map((r) => [r.id, { ...r, course_id: r.id }]))
  }
  if (error) throw toAppError(error)
  return new Map(((data ?? []) as CoursePeopleRow[]).map((r) => [r.course_id, r]))
}

/**
 * Courses of an organization (or platform courses when orgId is null) the caller may see. Who proposed a
 * course is not asked for here: no list shows it, and it cost every list an extra trip to the server.
 */
export async function listOrgCourses(orgId: string | null): Promise<OrgCourse[]> {
  const rows = await query<OrgCourseRow[]>((db) => {
    const q = db
      .from('courses')
      .select('id, title, slug, status, visibility, publication_requested_at, published_at, summary, category, thumbnail_path, course_staff(user_id), course_modules(lessons(id))')
      .order('updated_at', { ascending: false })
    return orgId ? q.eq('org_id', orgId) : q.is('org_id', null)
  })
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    slug: r.slug,
    status: r.status,
    visibility: r.visibility,
    publicationRequestedAt: r.publication_requested_at,
    publishedAt: r.published_at,
    staffIds: (r.course_staff ?? []).map((s) => s.user_id),
    lessonCount: (r.course_modules ?? []).reduce((n, m) => n + (m.lessons?.length ?? 0), 0),
    summary: r.summary ?? null,
    category: r.category ?? null,
    thumbnailPath: r.thumbnail_path ?? null,
  }))
}

/** The quizzes of a course in outline order, without the lesson text. */
export async function courseQuizzes(courseId: string): Promise<Array<{ quizId: string; lesson: string }>> {
  type Row = { course_modules: Array<{ position: number; lessons: Array<{ title: string; position: number; quizzes: OneOrMany<{ id: string }> }> | null }> | null }
  const row = await query<Row | null>((db) =>
    db.from('courses').select('course_modules(position, lessons(title, position, quizzes(id)))').eq('id', courseId).maybeSingle(),
  )
  const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position
  return [...(row?.course_modules ?? [])]
    .sort(byPosition)
    .flatMap((m) => [...(m.lessons ?? [])].sort(byPosition))
    .flatMap((l) => {
      const quiz = one(l.quizzes)
      return quiz ? [{ quizId: quiz.id, lesson: l.title }] : []
    })
}

export interface AuthoringLesson {
  id: string
  title: string
  type: LessonType
  position: number
  isPreview: boolean
  previewRequested: boolean
  body: string
  videoPath: string | null
  youtubeId: string | null
  resources: Array<{ id: string; fileName: string; contentType: string; sizeBytes: number; downloadable: boolean; storagePath: string }>
  quizId: string | null
}

export interface AuthoringModule {
  id: string
  title: string
  position: number
  lessons: AuthoringLesson[]
}

export interface AuthoringCourse {
  id: string
  orgId: string | null
  ownerType: 'platform' | 'organization'
  title: string
  slug: string
  summary: string
  /** 0046. */
  category: string | null
  level: string | null
  durationMinutes: number | null
  outcomes: string[]
  /** 0039: the one-line description on the card. */
  tagline: string | null
  thumbnailPath: string | null
  status: CourseStatus
  visibility: 'public' | 'organization'
  enrollmentPolicy: 'open' | 'assigned'
  publicationRequestedAt: string | null
  publicationRequestedBy: string | null
  /** Null when the caller may not read it (Q-07-12). */
  createdBy: string | null
  modules: AuthoringModule[]
  staff: Array<{ userId: string }>
}

type AuthoringRow = {
  id: string
  org_id: string | null
  owner_type: AuthoringCourse['ownerType']
  title: string
  slug: string
  summary: string
  category?: string | null
  level?: string | null
  duration_minutes?: number | null
  outcomes?: string[] | null
  tagline?: string | null
  thumbnail_path: string | null
  status: CourseStatus
  visibility: AuthoringCourse['visibility']
  enrollment_policy: AuthoringCourse['enrollmentPolicy']
  publication_requested_at: string | null
  course_staff: Array<{ user_id: string }> | null
  course_modules: Array<{
    id: string
    title: string
    position: number
    lessons: Array<{
      id: string
      title: string
      type: LessonType
      position: number
      is_preview: boolean
      preview_requested_at: string | null
      lesson_contents: OneOrMany<{ body: string; video_path: string | null; youtube_id: string | null }>
      lesson_resources: Array<{ id: string; file_name: string; content_type: string; size_bytes: number; downloadable: boolean; storage_path: string }> | null
      quizzes: OneOrMany<{ id: string }>
    }> | null
  }> | null
}

/** PostgREST returns a one-to-one embed as an object or, for composite keys, an array. */
type OneOrMany<T> = T | T[] | null
function one<T>(value: OneOrMany<T>): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : value
}

export async function getAuthoringCourse(courseId: string): Promise<AuthoringCourse | null> {
  // Both need only the id, so they are asked for together.
  const [row, allPeople] = await Promise.all([
    query<AuthoringRow | null>((db) =>
      db
        .from('courses')
        .select(
          'id, org_id, owner_type, title, slug, summary, category, level, duration_minutes, outcomes, tagline, thumbnail_path, status, visibility, enrollment_policy, publication_requested_at, course_staff(user_id), course_modules(id, title, position, lessons(id, title, type, position, is_preview, preview_requested_at, lesson_contents(body, video_path, youtube_id), lesson_resources(id, file_name, content_type, size_bytes, downloadable, storage_path), quizzes(id)))',
        )
        .eq('id', courseId)
        .maybeSingle(),
    ),
    coursePeople([courseId]),
  ])
  if (!row) return null
  const people = allPeople.get(row.id)
  return {
    id: row.id,
    orgId: row.org_id,
    ownerType: row.owner_type,
    title: row.title,
    slug: row.slug,
    summary: row.summary,
    category: row.category ?? null,
    level: row.level ?? null,
    durationMinutes: row.duration_minutes ?? null,
    outcomes: row.outcomes ?? [],
    tagline: row.tagline ?? null,
    thumbnailPath: row.thumbnail_path,
    status: row.status,
    visibility: row.visibility,
    enrollmentPolicy: row.enrollment_policy,
    publicationRequestedAt: row.publication_requested_at,
    publicationRequestedBy: people?.publication_requested_by ?? null,
    createdBy: people?.created_by ?? null,
    staff: (row.course_staff ?? []).map((s) => ({ userId: s.user_id })),
    modules: (row.course_modules ?? [])
      .map((m) => ({
        id: m.id,
        title: m.title,
        position: m.position,
        lessons: (m.lessons ?? [])
          .map((l) => ({
            id: l.id,
            title: l.title,
            type: l.type,
            position: l.position,
            isPreview: l.is_preview,
            previewRequested: l.preview_requested_at !== null,
            body: one(l.lesson_contents)?.body ?? '',
            videoPath: one(l.lesson_contents)?.video_path ?? null,
            youtubeId: one(l.lesson_contents)?.youtube_id ?? null,
            resources: (l.lesson_resources ?? []).map((r) => ({
              id: r.id,
              fileName: r.file_name,
              contentType: r.content_type,
              sizeBytes: r.size_bytes,
              downloadable: r.downloadable,
              storagePath: r.storage_path,
            })),
            quizId: one(l.quizzes)?.id ?? null,
          }))
          .sort((a, b) => a.position - b.position),
      }))
      .sort((a, b) => a.position - b.position),
  }
}

/** Upload a file to the exact path a course function issued (no overwrite). */
async function upload(bucket: string, path: string, file: File): Promise<void> {
  const { error } = await client()
    .storage.from(bucket)
    .upload(path, file, { contentType: file.type, upsert: false, cacheControl: String(UPLOAD_CACHE_SECONDS) })
  if (error) throw toAppError({ code: 'P0001', message: `AQS: the upload failed (${error.message})` })
}

/**
 * A10: the same upload as `upload` (the Storage object endpoint, the person's own token, no
 * overwrite, the 900-second cache lifetime) through XMLHttpRequest, which reports progress. The
 * Storage row rules still decide (0010, 0019): only an issued pending path of an editable draft.
 */
async function uploadWithProgress(bucket: string, path: string, body: Blob, onProgress: (fraction: number) => void): Promise<void> {
  const base = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? ''
  const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? ''
  if (!base || !key) throw new AppError('unavailable', "This feature isn't available on this site right now.")
  const { data } = await client().auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new AppError('forbidden', 'Sign in again to continue.')
  const form = new FormData()
  form.append('cacheControl', String(UPLOAD_CACHE_SECONDS))
  form.append('', body)
  const url = `${base.replace(/\/+$/, '')}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.setRequestHeader('authorization', `Bearer ${token}`)
    xhr.setRequestHeader('apikey', key)
    xhr.setRequestHeader('x-upsert', 'false')
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(1, event.loaded / event.total))
    }
    xhr.onerror = () => reject(new AppError('network', 'The upload stopped: the connection was lost. Retry the file.'))
    xhr.onabort = xhr.onerror
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1)
        resolve()
        return
      }
      let message = `HTTP ${xhr.status}`
      try {
        const answer = JSON.parse(xhr.responseText) as { message?: string; error?: string }
        message = answer.message || answer.error || message
      } catch {
        // Not JSON: keep the status.
      }
      if (xhr.status === 401 || xhr.status === 403) {
        reject(new AppError('forbidden', 'The upload was refused. Sign in again, or check that the course is still a draft you can edit.'))
      } else {
        reject(toAppError({ code: 'P0001', message: `AQS: the upload failed (${message})` }))
      }
    }
    xhr.send(form)
  })
}

/**
 * What a draft still needs before it can be proposed (0042). Null when the database does not have the
 * checklist yet; the page then shows none, and proposing reports what is missing, as before.
 */
export async function publicationChecklist(courseId: string): Promise<ChecklistItem[] | null> {
  const answer = await rpcIfPresent<Array<{ code: string; module_id: string | null; lesson_id: string | null; lesson_title: string | null; detail: string | null; message: string }>>(
    'course_publication_checklist',
    { p_course: courseId },
  )
  if (answer.missing) return null
  return answer.value.map((r) => ({ code: r.code, moduleId: r.module_id, lessonId: r.lesson_id, lessonTitle: r.lesson_title, detail: r.detail, message: r.message }))
}

/** 0047: why this draft was last declined, while it is not proposed again. Withdrawing a new request brings it back (0053). */
export async function lastDecline(courseId: string): Promise<{ reason: string; declinedAt: string } | null> {
  const answer = await rpcIfPresent<Array<{ reason: string; declined_at: string }>>('course_last_decline', { p_course: courseId })
  const row = answer.missing ? undefined : answer.value[0]
  return row ? { reason: row.reason, declinedAt: row.declined_at } : null
}

export interface CourseTask {
  courseId: string
  title: string
  /** Proposed by someone else, for an admin to decide. */
  toApprove: boolean
  declinedAt: string | null
  captionsToCheck: number
  /** Never the caller's own corrections. */
  correctionsToDecide: number
}

/**
 * 0053: what waits on an organization's courses, or on the platform's when orgId is null. Only courses with something
 * to tell this person. Never rejects: `failed` says that it could not be asked; before the migration nothing waits.
 */
export async function courseTasks(orgId: string | null): Promise<{ tasks: CourseTask[]; failed: boolean }> {
  type Row = { course_id: string; course_title: string; to_approve: boolean; declined_at: string | null; captions_to_check: number; corrections_to_decide: number }
  try {
    const answer = await rpcIfPresent<Row[]>('course_tasks', { p_org: orgId })
    const rows = answer.missing ? [] : answer.value
    return {
      tasks: rows.map((r) => ({ courseId: r.course_id, title: r.course_title, toApprove: r.to_approve, declinedAt: r.declined_at, captionsToCheck: r.captions_to_check, correctionsToDecide: r.corrections_to_decide })),
      failed: false,
    }
  } catch {
    return { tasks: [], failed: true }
  }
}

function checkFile(file: File, types: string[], maxBytes: number, typeMessage: string, sizeMessage: string) {
  if (file.size === 0) throw new AppError('invalid', 'This file is empty. Choose another file.')
  if (!types.includes(file.type)) throw new AppError('invalid', typeMessage)
  if (file.size > maxBytes) throw new AppError('invalid', sizeMessage)
}

/** UAT-D04: refuse a file whose first bytes do not match its type (a renamed program, for example). */
async function checkContent(file: Blob, contentType: string, message: string) {
  const head = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer())
  if (!contentMatches(contentType, head)) throw new AppError('invalid', message)
}

/**
 * Upload integrity (0018, audit finding N1): the database issues a pending path, the file is
 * uploaded, and only then does the database point the lesson or course at it. If the upload
 * fails, the pending path is cancelled and the lesson or course is exactly as it was.
 */
async function stagedUpload(
  begin: () => Promise<{ missing: true } | { missing: false; value: string }>,
  bucketAndPath: (issued: string) => { bucket: string; path: string },
  file: File,
  finish: (issued: string) => Promise<unknown>,
): Promise<'done' | 'legacy'> {
  const issued = await begin()
  if (issued.missing) return 'legacy'
  const { bucket, path } = bucketAndPath(issued.value)
  // On any failure the pending record is cancelled; the lesson or course was never changed. A file
  // that arrived but could not be confirmed is left for the orphaned-file cleanup (0017).
  try {
    await upload(bucket, path, file)
    await finish(issued.value)
  } catch (error) {
    await rpc('cancel_pending_upload', { p_path: issued.value }).catch(() => undefined)
    throw error
  }
  return 'done'
}

function splitFull(full: string): { bucket: string; path: string } {
  const slash = full.indexOf('/')
  return { bucket: full.slice(0, slash), path: full.slice(slash + 1) }
}

/** A course address that can't be refused (0007: 3 to 80 characters, used once). Nobody sees it: courses open by ID. */
const courseSlug = (title: string) => [slugify(title, 71), crypto.randomUUID().slice(0, 8)].filter(Boolean).join('-')

export const authoring = {
  createCourse: (orgId: string | null, title: string) =>
    rpc<string>('create_course', { p_org: orgId, p_title: title, p_slug: courseSlug(title) }),
  /** What is left out stays as it is (0053), so a form sends only its own fields. */
  updateDetails: (courseId: string, d: { title?: string; summary?: string; visibility?: string; enrollmentPolicy?: string }) =>
    rpc('update_course_details', {
      p_course: courseId,
      p_title: d.title ?? null,
      p_summary: d.summary ?? null,
      p_visibility: d.visibility ?? null,
      p_enrollment_policy: d.enrollmentPolicy ?? null,
    }),
  setFacts: (courseId: string, f: { category: string; level: string; durationMinutes: number | null; outcomes: string[] }) =>
    rpc('set_course_facts', {
      p_course: courseId,
      p_category: f.category,
      p_level: f.level,
      p_duration_minutes: f.durationMinutes,
      p_outcomes: f.outcomes,
    }),
  /** 0049: opens a published organization course to everyone, or limits it to members again. */
  setPublishedAccess: (courseId: string, isPublic: boolean) => rpc('set_published_course_access', { p_course: courseId, p_public: isPublic }),
  /** 0039: only an admin of the course's owner may; an empty line clears it. */
  setTagline: (courseId: string, tagline: string) => rpc('set_course_tagline', { p_course: courseId, p_tagline: tagline }),
  addModule: (courseId: string, title: string) => rpc<string>('add_course_module', { p_course: courseId, p_title: title }),
  renameModule: (moduleId: string, title: string) => rpc('rename_course_module', { p_module: moduleId, p_title: title }),
  deleteModule: (moduleId: string) => rpc('delete_course_module', { p_module: moduleId }),
  reorderModules: (courseId: string, ids: string[]) => rpc('reorder_course_modules', { p_course: courseId, p_modules: ids }),
  addLesson: (moduleId: string, title: string, type: LessonType) =>
    rpc<string>('add_lesson', { p_module: moduleId, p_title: title, p_type: type }),
  /** `opened`: the saved title the person started from. Refused ('changed') when someone saved another one since (0053); so is setBody. Without it, the last save wins. */
  renameLesson: (lessonId: string, title: string, opened?: string) => rpc('rename_lesson', { p_lesson: lessonId, p_title: title, p_expected: opened }),
  deleteLesson: (lessonId: string) => rpc('delete_lesson', { p_lesson: lessonId }),
  reorderLessons: (moduleId: string, ids: string[]) => rpc('reorder_lessons', { p_module: moduleId, p_lessons: ids }),
  /** 0051: to the end of another module of the same course. */
  async moveLesson(lessonId: string, moduleId: string) {
    const result = await rpcIfPresent('move_lesson', { p_lesson: lessonId, p_module: moduleId })
    if (result.missing) throw new AppError('invalid', "Moving a lesson to another module isn't available here yet. Nothing was changed.")
  },
  setBody: (lessonId: string, body: string, opened: string) => rpc('set_lesson_body', { p_lesson: lessonId, p_body: body, p_expected: opened }),

  /**
   * Add one document to a lesson (A10; 0027). The file is checked first (type and size, the
   * existing limits), then the database issues a pending path, the file is uploaded with progress,
   * and only then does the database create the file record. On any failure the pending path is
   * cancelled: the lesson, and every other file of the same selection, is exactly as it was.
   * Before 0027 is applied, the 0007 flow (record first, removed again on failure) is used.
   */
  async addResource(lessonId: string, file: File, downloadable: boolean, onProgress: (fraction: number) => void = () => undefined): Promise<void> {
    const check = checkDocument(file)
    if (!check.ok) throw new AppError('invalid', check.message)
    await checkContent(file, check.contentType, DOCUMENT_MESSAGES.mismatch)
    const body = file.slice(0, file.size, check.contentType)
    const issued = await rpcIfPresent<string>('begin_lesson_resource_upload', {
      p_lesson: lessonId,
      p_file_name: file.name,
      p_content_type: check.contentType,
      p_size_bytes: file.size,
    })
    if (!issued.missing) {
      try {
        await uploadWithProgress('course-files', issued.value, body, onProgress)
        await rpc('finish_lesson_resource_upload', { p_lesson: lessonId, p_path: issued.value, p_downloadable: downloadable })
      } catch (error) {
        // A file that arrived but could not be confirmed is left for the orphaned-file cleanup (0017).
        await rpc('cancel_pending_upload', { p_path: issued.value }).catch(() => undefined)
        throw error
      }
      return
    }
    // Transition only (before 0027): the record is written first and removed again if the upload fails.
    const rows = await rpc<Array<{ id: string; storage_path: string }>>('add_lesson_resource', {
      p_lesson: lessonId,
      p_file_name: file.name,
      p_content_type: check.contentType,
      p_size_bytes: file.size,
      p_downloadable: downloadable,
    })
    const created = rows[0]
    try {
      await uploadWithProgress('course-files', created.storage_path, body, onProgress)
    } catch (error) {
      await rpc('delete_lesson_resource', { p_resource: created.id }).catch(() => undefined)
      throw error
    }
  },
  /**
   * A10 (course-level documents, migration 0030 reference): files that belong to the whole course, not to
   * one lesson. Same checks and flow as lesson files (begin -> upload -> finish); edit and delete reuse
   * updateResource and deleteResource. Reference for Franco; needs 0030 applied.
   */
  async courseDocuments(courseId: string) {
    return query<Array<{ id: string; file_name: string; content_type: string; size_bytes: number; downloadable: boolean; storage_path: string }>>((db) =>
      db
        .from('lesson_resources')
        .select('id, file_name, content_type, size_bytes, downloadable, storage_path')
        .eq('course_id', courseId)
        .is('lesson_id', null)
        .order('file_name'),
    )
  },
  async uploadCourseDocument(courseId: string, file: File, downloadable: boolean, onProgress: (fraction: number) => void = () => undefined): Promise<void> {
    const check = checkDocument(file)
    if (!check.ok) throw new AppError('invalid', check.message)
    await checkContent(file, check.contentType, DOCUMENT_MESSAGES.mismatch)
    const body = file.slice(0, file.size, check.contentType)
    const path = await rpc<string>('begin_course_resource_upload', {
      p_course: courseId,
      p_file_name: file.name,
      p_content_type: check.contentType,
      p_size_bytes: file.size,
    })
    try {
      await uploadWithProgress('course-files', path, body, onProgress)
      await rpc('finish_course_resource_upload', { p_course: courseId, p_path: path, p_downloadable: downloadable })
    } catch (error) {
      await rpc('cancel_pending_upload', { p_path: path }).catch(() => undefined)
      throw error
    }
  },
  updateResource: (resourceId: string, fileName: string, downloadable: boolean) =>
    rpc('update_lesson_resource', { p_resource: resourceId, p_file_name: fileName, p_downloadable: downloadable }),
  async deleteResource(resourceId: string, storagePath: string) {
    await rpc('delete_lesson_resource', { p_resource: resourceId })
    // Q-07-15: staff remove the object too while the course is a draft; leftovers are cleaned up later.
    await client().storage.from('course-files').remove([storagePath])
  },

  async setThumbnail(courseId: string, file: File, hadThumbnail = true) {
    checkFile(file, THUMBNAIL_TYPES, MAX_THUMBNAIL_BYTES, 'Cover images must be PNG, JPEG or WebP images.', 'Cover images can be at most 5 MB.')
    await checkContent(file, file.type, "This image's contents don't match its type. Choose a PNG, JPEG or WebP image.")
    const result = await stagedUpload(
      () => rpcIfPresent<string>('begin_course_thumbnail_upload', { p_course: courseId, p_content_type: file.type }),
      splitFull,
      file,
      (full) => rpc('finish_course_thumbnail_upload', { p_course: courseId, p_path: full }),
    )
    if (result === 'done') return
    // Before 0018: the path is written first. On failure, undo it when there was no thumbnail before.
    const full = await rpc<string>('set_course_thumbnail', { p_course: courseId, p_content_type: file.type })
    try {
      const { bucket, path } = splitFull(full)
      await upload(bucket, path, file)
    } catch (error) {
      if (!hadThumbnail) await rpc('clear_course_thumbnail', { p_course: courseId }).catch(() => undefined)
      throw error
    }
  },
  clearThumbnail: (courseId: string) => rpc('clear_course_thumbnail', { p_course: courseId }),

  async uploadVideo(lessonId: string, file: File, hadVideo = true) {
    checkFile(file, VIDEO_TYPES, MAX_VIDEO_BYTES, 'Videos must be MP4 or WebM files.', 'Videos can be at most 500 MB. Choose a smaller file.')
    const args = { p_lesson: lessonId, p_file_name: file.name, p_content_type: file.type, p_size_bytes: file.size }
    const result = await stagedUpload(
      () => rpcIfPresent<string>('begin_lesson_video_upload', args),
      (path) => ({ bucket: 'course-video', path }),
      file,
      (path) => rpc('finish_lesson_video_upload', { p_lesson: lessonId, p_path: path }),
    )
    if (result === 'done') return
    // Before 0018: the path is written first. On failure, undo it when the lesson had no video before.
    const path = await rpc<string>('set_lesson_video_upload', args)
    try {
      await upload('course-video', path, file)
    } catch (error) {
      if (!hadVideo) await rpc('clear_lesson_video', { p_lesson: lessonId }).catch(() => undefined)
      throw error
    }
  },
  clearVideo: (lessonId: string) => rpc('clear_lesson_video', { p_lesson: lessonId }),

  requestPreview: (lessonId: string) => rpc('request_lesson_preview', { p_lesson: lessonId }),
  removePreview: (lessonId: string) => rpc('remove_lesson_preview', { p_lesson: lessonId }),
  approvePreview: (lessonId: string) => rpc('approve_lesson_preview', { p_lesson: lessonId }),

  requestPublication: (courseId: string) => rpc('request_course_publication', { p_course: courseId }),
  withdrawPublication: (courseId: string) => rpc('withdraw_course_publication_request', { p_course: courseId }),
  approvePublication: (courseId: string) => rpc('approve_course_publication', { p_course: courseId }),
  declinePublication: (courseId: string, reason: string) =>
    rpc('decline_course_publication', { p_course: courseId, p_reason: reason }),
  archive: (courseId: string, reason: string) => rpc('archive_course', { p_course: courseId, p_reason: reason }),
  clone: (courseId: string, title: string) =>
    rpc<string>('clone_course', { p_course: courseId, p_title: title, p_slug: courseSlug(title) }),

  addStaff: (courseId: string, userId: string) => rpc('add_course_staff', { p_course: courseId, p_user: userId }),
  removeStaff: (courseId: string, userId: string) => rpc('remove_course_staff', { p_course: courseId, p_user: userId }),
}

export interface BuilderOption {
  id: string
  label: string
  position: number
  isCorrect: boolean
}

export interface BuilderQuestion {
  id: string
  prompt: string
  type: 'single' | 'multiple'
  position: number
  explanation: string
  options: BuilderOption[]
}

export interface BuilderQuiz {
  id: string
  passMark: number
  maxAttempts: number
  retakeAfterPass: boolean
  revealPolicy: 'after_final_attempt' | 'never'
  questions: BuilderQuestion[]
  /** This person doesn't get the answer keys: nothing here says which answers are correct. */
  keysHidden: boolean
}

const QUESTION_COLUMNS = 'id, prompt, type, position, quiz_options(id, label, position), quiz_question_explanations(body)'

type QuestionRow = {
  id: string
  prompt: string
  type: BuilderQuestion['type']
  position: number
  quiz_options: Array<{ id: string; label: string; position: number }> | null
  quiz_question_explanations: OneOrMany<{ body: string }>
}

type KeyRow = { option_id: string; is_correct: boolean }

function questionOf(q: QuestionRow, keys: KeyRow[]): BuilderQuestion {
  const correct = new Map(keys.map((k) => [k.option_id, k.is_correct]))
  return {
    id: q.id,
    prompt: q.prompt,
    type: q.type,
    position: q.position,
    explanation: one(q.quiz_question_explanations)?.body ?? '',
    options: (q.quiz_options ?? [])
      .map((o) => ({ id: o.id, label: o.label, position: o.position, isCorrect: correct.get(o.id) ?? false }))
      .sort((a, b) => a.position - b.position),
  }
}

/** One question as the database holds it now (staff only: row rules, G8). */
async function readQuestion(questionId: string): Promise<BuilderQuestion | null> {
  const row = await query<QuestionRow | null>((db) => db.from('quiz_questions').select(QUESTION_COLUMNS).eq('id', questionId).maybeSingle())
  if (!row) return null
  const ids = (row.quiz_options ?? []).map((o) => o.id)
  const keys = ids.length ? await query<KeyRow[]>((db) => db.from('quiz_option_keys').select('option_id, is_correct').in('option_id', ids)) : []
  return questionOf(row, keys)
}

type BuilderRow = {
  id: string
  pass_mark: number
  max_attempts: number
  retake_after_pass: boolean
  reveal_policy: BuilderQuiz['revealPolicy']
  quiz_questions: QuestionRow[] | null
}

/** The quiz of a lesson with answer keys and explanations (staff only: row rules, G8). */
export async function getBuilderQuiz(lessonId: string, courseId: string): Promise<BuilderQuiz | null> {
  const [row, keys] = await Promise.all([
    query<BuilderRow | null>((db) =>
      db
        .from('quizzes')
        .select(`id, pass_mark, max_attempts, retake_after_pass, reveal_policy, quiz_questions(${QUESTION_COLUMNS})`)
        .eq('lesson_id', lessonId)
        .maybeSingle(),
    ),
    query<KeyRow[]>((db) =>
      db.from('quiz_option_keys').select('option_id, is_correct').eq('course_id', courseId),
    ),
  ])
  if (!row) return null
  return {
    id: row.id,
    passMark: row.pass_mark,
    maxAttempts: row.max_attempts,
    retakeAfterPass: row.retake_after_pass,
    revealPolicy: row.reveal_policy,
    questions: (row.quiz_questions ?? []).map((q) => questionOf(q, keys)).sort((a, b) => a.position - b.position),
    // Every answer is stored together with its key (0009), so answers without any key mean the keys were kept back.
    keysHidden: keys.length === 0 && (row.quiz_questions ?? []).some((q) => (q.quiz_options ?? []).length > 0),
  }
}

export interface QuestionTexts {
  id: string
  quizId: string
  prompt: string
  /** Empty when there is none, or when this person may not read it (G8). */
  explanation: string
  options: Array<{ id: string; label: string }>
}

/** The texts of a course's quiz questions, in order; never which answers are correct. */
export async function courseQuestions(courseId: string): Promise<QuestionTexts[]> {
  const rows = await query<Array<QuestionRow & { quiz_id: string }>>((db) => db.from('quiz_questions').select(`quiz_id, ${QUESTION_COLUMNS}`).eq('course_id', courseId))
  return rows
    .map((row) => ({ quizId: row.quiz_id, ...questionOf(row, []) }))
    .sort((a, b) => a.position - b.position)
    .map(({ id, quizId, prompt, explanation, options }) => ({ id, quizId, prompt, explanation, options: options.map((o) => ({ id: o.id, label: o.label })) }))
}

export const quizAuthoring = {
  saveSettings: (lessonId: string, s: { passMark: number; maxAttempts: number; retakeAfterPass: boolean; revealPolicy: string }) =>
    rpc<string>('set_quiz_settings', {
      p_lesson: lessonId,
      p_pass_mark: s.passMark,
      p_max_attempts: s.maxAttempts,
      p_retake_after_pass: s.retakeAfterPass,
      p_reveal_policy: s.revealPolicy,
    }),
  addQuestion: (quizId: string, prompt: string, type: 'single' | 'multiple') =>
    rpc<string>('add_quiz_question', { p_quiz: quizId, p_prompt: prompt, p_type: type }),
  deleteQuestion: (questionId: string) => rpc('delete_quiz_question', { p_question: questionId }),
  reorderQuestions: (quizId: string, ids: string[]) => rpc('reorder_quiz_questions', { p_quiz: quizId, p_questions: ids }),

  /**
   * Save one question: text and type, options (added, changed, removed) and explanation. After a save
   * that failed part-way, `progress` makes the next one continue from what the database holds (WP-4).
   */
  async saveQuestion(
    before: BuilderQuestion,
    after: { prompt: string; type: BuilderQuestion['type']; explanation: string; options: OptionDraft[] },
    progress: SaveProgress,
  ) {
    let saved = before
    let options = after.options
    let remove = before.options.map((o) => o.id).filter((id) => !after.options.some((o) => o.id === id))
    if (progress.unfinished) {
      const current = await readQuestion(before.id)
      if (!current) throw new AppError('not-found', 'This question no longer exists. Refresh the page.')
      saved = current
      ;({ options, remove } = resumeOptions(after.options, current.options, progress))
    } else {
      progress.original = new Set(before.options.map((o) => o.id))
      progress.added = new Set()
      progress.unfinished = true
    }
    if (saved.prompt !== after.prompt || saved.type !== after.type) {
      await rpc('update_quiz_question', { p_question: before.id, p_prompt: after.prompt, p_type: after.type })
    }
    for (const id of remove) await rpc('delete_quiz_option', { p_option: id })
    for (const option of options) {
      if (option.id === null) {
        progress.added.add(await rpc<string>('add_quiz_option', { p_question: before.id, p_label: option.label, p_is_correct: option.isCorrect }))
      } else {
        const old = saved.options.find((o) => o.id === option.id)
        if (old && (old.label !== option.label || old.isCorrect !== option.isCorrect)) {
          await rpc('update_quiz_option', { p_option: option.id, p_label: option.label, p_is_correct: option.isCorrect })
        }
      }
    }
    if (saved.explanation !== after.explanation) {
      await rpc('set_question_explanation', { p_question: before.id, p_body: after.explanation })
    }
    progress.unfinished = false
  },
}
