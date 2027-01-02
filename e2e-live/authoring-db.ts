import type { Page } from '@playwright/test'
import { mockSupabase, sessionTables, signIn, USER, type Handler, type Mock } from './mock-supabase.js'

/*
 * One course as a small database for the course workspace: what the page saves is what it reads back, so a test
 * can follow a whole journey. It copies the shape and the simplest rules of the real functions (order, counts,
 * the checklist of 0042/0043); it proves the page, never the database (D34, T11).
 */

export const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Tembera Ridge Logistics', slug: 'tembera', status: 'active' }
export const COURSE_ID = '00000000-0000-4000-8000-0000000000d1'
export const COURSE_URL = `/o/tembera/teach/courses/${COURSE_ID}`
export const PEOPLE = [
  { user_id: USER.id, full_name: USER.name, email: USER.email, roles: ['instructor'], status: 'active' },
  { user_id: '00000000-0000-4000-8000-0000000000a2', full_name: 'Grace Uwase', email: 'grace@example.test', roles: ['org_admin', 'instructor'], status: 'active' },
  { user_id: '00000000-0000-4000-8000-0000000000a3', full_name: 'Eric Mugisha', email: 'eric@example.test', roles: ['learner'], status: 'active' },
]

export type FileRow = { id: string; file_name: string; content_type: string; size_bytes: number; downloadable: boolean; storage_path: string }
export type LessonRow = { id: string; title: string; type: 'reading' | 'video' | 'quiz'; body: string; video: string | null; youtube: string | null; preview: boolean; requested: boolean; files: FileRow[] }
export type ModuleRow = { id: string; title: string; lessons: LessonRow[] }
export type QuestionRow = { id: string; prompt: string; type: 'single' | 'multiple'; explanation: string; options: Array<{ id: string; label: string; correct: boolean }> }
export type QuizRow = { id: string; pass_mark: number; max_attempts: number; retake_after_pass: boolean; reveal_policy: string; questions: QuestionRow[] }

export interface AuthoringDb {
  roles: string[]
  platformAdmin: boolean
  course: {
    title: string; summary: string; tagline: string | null; category: string | null; level: string | null; duration_minutes: number | null; outcomes: string[]
    status: 'draft' | 'published' | 'archived'; visibility: 'public' | 'organization'; enrollment_policy: 'open' | 'assigned'
    thumbnail_path: string | null; owner_type: 'organization' | 'platform'; org_id: string | null
  }
  modules: ModuleRow[]
  quizzes: Record<string, QuizRow>
  documents: FileRow[]
  staff: string[]
  proposedBy: string | null
  declined: { reason: string; declined_at: string } | null
  captions: Array<{ lesson_id: string; language: string; confirmed: boolean; confirmed_by_me: boolean; confirmation_note: string | null }>
  submissions: unknown[]
  corrections: unknown[]
  learners: string[]
  /** Functions that answer with an error, and its message. */
  refuse: Record<string, string>
  next: number
}

export const lesson = (id: string, title: string, type: LessonRow['type'], rest: Partial<LessonRow> = {}): LessonRow => ({ id, title, type, body: '', video: null, youtube: null, preview: false, requested: false, files: [], ...rest })
export const question = (id: string, prompt: string, options: Array<[string, boolean?]>, rest: Partial<QuestionRow> = {}): QuestionRow => ({ id, prompt, type: 'single', explanation: '', options: options.map(([label, correct], i) => ({ id: `${id}-o${i + 1}`, label, correct: Boolean(correct) })), ...rest })

const TEXT = `Phishing messages try to make you act before you think. They look like a message from someone you trust, such as your bank, a supplier or a colleague.

What to look for

- An address that is almost right, with one letter changed
- A request to hurry, to pay, or to keep something secret
- A link that shows one address and opens another

If you are not sure, do not reply and do not open the link. Contact the person another way, then report the message at https://example.test/report.`

/** A draft that is nearly finished: three things are left. */
export function draft(changes: Partial<AuthoringDb> = {}): AuthoringDb {
  return {
    roles: ['instructor'],
    platformAdmin: false,
    course: {
      title: 'Cybersecurity Essentials for Everyday Work', summary: 'Recognize common threats, protect your accounts and report problems quickly.', tagline: 'Spot threats early and keep company information safe.',
      category: 'Safety & security', level: 'Beginner', duration_minutes: 90, outcomes: ['Recognize a suspicious message before opening it', 'Create and keep strong passwords', 'Report a security problem to the right person'],
      status: 'draft', visibility: 'organization', enrollment_policy: 'assigned', thumbnail_path: null, owner_type: 'organization', org_id: ORG.id,
    },
    modules: [
      { id: 'm1', title: 'Everyday threats', lessons: [
        lesson('l1', 'How attackers think', 'reading', { body: TEXT }),
        lesson('l2', 'Spotting suspicious messages', 'reading', { body: TEXT, files: [{ id: 'f1', file_name: 'Reporting a suspicious message.pdf', content_type: 'application/pdf', size_bytes: 248_000, downloadable: true, storage_path: 'x/f1.pdf' }] }),
        lesson('l3', 'A phishing attempt, step by step', 'video', { body: 'Follow one message from the inbox to the report.', video: 'x/video.mp4' }),
        lesson('l4', 'Check your knowledge: threats', 'quiz'),
      ] },
      { id: 'm2', title: 'Protecting your accounts', lessons: [
        lesson('l5', 'Strong passwords you can remember', 'reading', { body: TEXT }),
        lesson('l6', 'Signing in with two steps', 'reading'),
      ] },
      { id: 'm3', title: 'When something goes wrong', lessons: [lesson('l7', 'Who to tell, and how fast', 'reading', { body: TEXT }), lesson('l8', 'Final quiz', 'quiz')] },
    ],
    quizzes: {
      l4: { id: 'q4', pass_mark: 70, max_attempts: 3, retake_after_pass: false, reveal_policy: 'after_final_attempt', questions: [
        question('qq1', 'You receive a message from a supplier with new bank details. What should you do first?', [['Pay the invoice before the due date'], ['Call the supplier on a number you already have', true], ['Reply and ask if the details are correct']], { explanation: 'Attackers can read replies to a stolen account, so use another way to check.' }),
        question('qq2', 'Which of these are signs of a suspicious message?', [['An unexpected request to hurry', true], ['A greeting with your name'], ['A link that opens a different address', true]], { type: 'multiple' }),
      ] },
      l8: { id: 'q8', pass_mark: 70, max_attempts: 3, retake_after_pass: false, reveal_policy: 'after_final_attempt', questions: [
        question('qq3', 'A colleague asks for your password by phone. What do you do?', [['Refuse, and report the call', true], ['Give it, because you know them']]),
        question('qq4', 'When should you report a lost laptop?', [['At once', true], ['At the end of the week']]),
      ] },
    },
    documents: [{ id: 'd1', file_name: 'Information security policy.pdf', content_type: 'application/pdf', size_bytes: 912_000, downloadable: true, storage_path: 'x/d1.pdf' }],
    staff: [USER.id, PEOPLE[1].user_id],
    proposedBy: null,
    declined: null,
    captions: [{ lesson_id: 'l3', language: 'en', confirmed: false, confirmed_by_me: false, confirmation_note: null }],
    submissions: [],
    corrections: [],
    learners: [],
    refuse: {},
    next: 1,
    ...changes,
  }
}

export const emptyDraft = (changes: Partial<AuthoringDb> = {}) => draft({ modules: [], quizzes: {}, captions: [], documents: [], ...changes })
/** Nothing left to do. */
export function finished(changes: Partial<AuthoringDb> = {}): AuthoringDb {
  const s = draft(changes)
  lessonOf(s, 'l6').body = TEXT
  s.captions = [{ lesson_id: 'l3', language: 'en', confirmed: true, confirmed_by_me: false, confirmation_note: 'Timing and names checked.' }]
  return s
}

export const allLessons = (s: AuthoringDb) => s.modules.flatMap((m) => m.lessons)
export const lessonOf = (s: AuthoringDb, id: string) => allLessons(s).find((l) => l.id === id)!
export const questionsOf = (s: AuthoringDb) => Object.values(s.quizzes).flatMap((q) => q.questions)

/** The rules of course_publication_checklist (0042, 0043) that these courses can meet. */
export function checklistOf(s: AuthoringDb) {
  const out: Array<{ code: string; module_id: string | null; lesson_id: string | null; lesson_title: string | null; detail: string | null; message: string }> = []
  const add = (code: string, l: LessonRow | null, detail: string | null = null, module_id: string | null = null) => out.push({ code, module_id, lesson_id: l?.id ?? null, lesson_title: l?.title ?? null, detail, message: `AQS: ${code}` })
  if (allLessons(s).length === 0) add('no_lessons', null)
  else for (const m of s.modules) if (m.lessons.length === 0) add('module_empty', null, m.title, m.id)
  for (const l of allLessons(s)) {
    if (l.type === 'reading' && !l.body.trim() && l.files.length === 0) add('reading_empty', l)
    if (l.type === 'video' && !l.video && !l.youtube) add('video_missing', l)
    if (l.type === 'video' && l.video && s.course.visibility === 'organization') {
      const track = s.captions.find((c) => c.lesson_id === l.id)
      if (!track) add('captions_missing', l)
      else if (!track.confirmed) add('captions_unconfirmed', l)
    }
    if (l.type === 'quiz') {
      const list = s.quizzes[l.id]?.questions ?? []
      if (list.length === 0) add('quiz_empty', l)
      for (const q of list) {
        const right = q.options.filter((o) => o.correct).length
        if (q.options.length < 2) add('question_options', l, q.prompt)
        else if (q.type === 'single' ? right !== 1 : right < 1) add('question_correct', l, q.prompt)
      }
    }
  }
  return out
}

export async function openWorkspace(page: Page, s: AuthoringDb, path = COURSE_URL, extra: Partial<Omit<Mock, 'calls'>> = {}): Promise<Mock> {
  await signIn(page)
  const mock = await mockSupabase(page, { ...extra, tables: { ...tables(s), ...extra.tables }, rpc: { ...functions(s), ...extra.rpc }, storage: { 'course-files': () => ({ json: { Key: 'ok' } }), 'course-video': () => ({ json: { Key: 'ok' } }), ...extra.storage } })
  await page.goto(path)
  return mock
}

function tables(s: AuthoringDb): Record<string, Handler> {
  const optionRow = (o: { id: string; label: string }, position: number) => ({ id: o.id, label: o.label, position })
  const questionRow = (q: QuestionRow, position: number) => ({ id: q.id, prompt: q.prompt, type: q.type, position, quiz_options: q.options.map(optionRow), quiz_question_explanations: q.explanation && s.staff.includes(USER.id) ? [{ body: q.explanation }] : [] })
  const courseRow = () => ({
    id: COURSE_ID, slug: 'cybersecurity-essentials', ...s.course, publication_requested_at: s.proposedBy ? '2026-12-20T09:00:00Z' : null, updated_at: '2026-12-20T09:00:00Z', published_at: s.course.status === 'draft' ? null : '2026-12-21T09:00:00Z',
    course_staff: s.staff.map((user_id) => ({ user_id })),
    course_modules: s.modules.map((m, position) => ({ id: m.id, title: m.title, position, lessons: m.lessons.map((l, i) => ({
      id: l.id, title: l.title, type: l.type, position: i, is_preview: l.preview, preview_requested_at: l.requested ? '2026-12-20T09:00:00Z' : null,
      lesson_contents: [{ body: l.body, video_path: l.video, youtube_id: l.youtube }], lesson_resources: l.files, quizzes: s.quizzes[l.id] ? [{ id: s.quizzes[l.id].id }] : [],
    })) })),
  })
  return {
    ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: s.roles.map((role) => ({ role })), organizations: ORG }]),
    platform_admins: () => ({ json: s.platformAdmin ? [{ user_id: USER.id }] : [] }),
    courses: () => ({ json: [courseRow()] }),
    quizzes: ({ url }) => {
      const quiz = s.quizzes[(url.searchParams.get('lesson_id') ?? '').replace('eq.', '')]
      return { json: quiz ? [{ ...quiz, questions: undefined, quiz_questions: quiz.questions.map(questionRow) }] : [] }
    },
    quiz_questions: ({ url }) => {
      if (url.searchParams.has('course_id')) return { json: Object.values(s.quizzes).flatMap((quiz) => quiz.questions.map((q, i) => ({ quiz_id: quiz.id, ...questionRow(q, i) }))) }
      const found = questionsOf(s).find((q) => `eq.${q.id}` === url.searchParams.get('id'))
      return { json: found ? [questionRow(found, 0)] : [] }
    },
    // As in the database: only the course staff get the answer keys (and the explanations, in questionRow).
    quiz_option_keys: () => ({ json: !s.staff.includes(USER.id) ? [] : questionsOf(s).flatMap((q) => q.options.map((o) => ({ option_id: o.id, is_correct: o.correct }))) }),
    lesson_resources: () => ({ json: s.documents }),
    enrollments: () => ({ json: [] }),
  }
}

/** What the functions below are called with. */
interface Args {
  p_body: string
  p_category: string
  p_downloadable: boolean
  p_duration_minutes: number | null
  p_enrollment_policy: 'open' | 'assigned' | null
  p_expected?: string
  p_file_name: string
  p_is_correct: boolean
  p_label: string
  p_lesson: string
  p_lessons: string[]
  p_level: string
  p_max_attempts: number
  p_module: string
  p_modules: string[]
  p_note: string
  p_option: string
  p_outcomes: string[]
  p_pass_mark: number
  p_path: string
  p_prompt: string
  p_public: boolean
  p_question: string
  p_questions: string[]
  p_quiz: string
  p_reason: string
  p_resource: string
  p_retake_after_pass: boolean
  p_reveal_policy: string
  p_summary: string | null
  p_tagline: string
  p_title: string
  p_type: string
  p_user: string
  p_visibility: 'public' | 'organization' | null
}

function functions(s: AuthoringDb): Record<string, Handler> {
  const id = (prefix: string) => `${prefix}${s.next++}`
  const byId = <T extends { id: string }>(ids: string[], list: T[]) => ids.map((i) => list.find((x) => x.id === i)!)
  const optionOwner = (option: string) => questionsOf(s).find((q) => q.options.some((o) => o.id === option))!
  const quizOwner = (q: string) => Object.values(s.quizzes).find((x) => x.questions.some((y) => y.id === q))!
  // 0053: refused when someone saved another version since; the same save sent again is accepted.
  const checkVersion = (stored: string, { p_expected }: Args, next: string) => {
    if (p_expected !== undefined && stored !== p_expected && stored !== next) throw { status: 409, json: { code: 'PT409', message: 'AQS: this lesson has a newer version, so your changes are not saved yet' } }
    return next
  }
  const work: Record<string, (a: Args) => unknown> = {
    claim_domain_membership: () => ({ status: "not_eligible" }),
    course_people: () => [{ course_id: COURSE_ID, created_by: USER.id, publication_requested_by: s.proposedBy, published_by: null, archived_by: null }],
    course_publication_checklist: () => checklistOf(s),
    course_last_decline: () => (s.declined ? [s.declined] : []),
    lesson_caption_status: () => s.captions.map((c) => ({ uploaded_at: '2026-12-19T09:00:00Z', confirmed_at: c.confirmed ? '2026-12-19T10:00:00Z' : null, ...c })),
    my_video_submissions: () => s.submissions,
    video_upload_status: () => [],
    organization_members: () => PEOPLE.map((p) => (p.user_id === USER.id ? { ...p, roles: s.roles } : p)),
    course_learners: () => s.learners.map((user_id) => ({ user_id })),
    course_corrections: () => s.corrections,
    // 0053: what is left out (null) stays as it is.
    update_course_details: (a) => void Object.assign(s.course, Object.fromEntries(Object.entries({ title: a.p_title, summary: a.p_summary, visibility: a.p_visibility, enrollment_policy: a.p_enrollment_policy }).filter(([, value]) => value !== null))),
    set_course_facts: (a) => void Object.assign(s.course, { category: a.p_category || null, level: a.p_level || null, duration_minutes: a.p_duration_minutes, outcomes: a.p_outcomes }),
    set_course_tagline: (a) => void (s.course.tagline = a.p_tagline || null),
    set_published_course_access: (a) => void Object.assign(s.course, a.p_public ? { visibility: 'public', enrollment_policy: 'open' } : { visibility: 'organization', enrollment_policy: 'assigned' }),
    add_course_module: (a) => {
      const module = { id: id('new-m'), title: a.p_title, lessons: [] }
      s.modules.push(module)
      return module.id
    },
    rename_course_module: (a) => void (s.modules.find((m) => m.id === a.p_module)!.title = a.p_title),
    delete_course_module: (a) => void (s.modules = s.modules.filter((m) => m.id !== a.p_module)),
    reorder_course_modules: (a) => void (s.modules = byId(a.p_modules, s.modules)),
    add_lesson: (a) => {
      const added = lesson(id('new-l'), a.p_title, a.p_type as LessonRow['type'])
      s.modules.find((m) => m.id === a.p_module)!.lessons.push(added)
      return added.id
    },
    rename_lesson: (a) => void (lessonOf(s, a.p_lesson).title = checkVersion(lessonOf(s, a.p_lesson).title, a, a.p_title)),
    delete_lesson: (a) => void s.modules.forEach((m) => (m.lessons = m.lessons.filter((l) => l.id !== a.p_lesson))),
    reorder_lessons: (a) => {
      const module = s.modules.find((m) => m.id === a.p_module)!
      module.lessons = byId(a.p_lessons, module.lessons)
    },
    move_lesson: (a) => {
      const moving = lessonOf(s, a.p_lesson)
      s.modules.forEach((m) => (m.lessons = m.lessons.filter((l) => l !== moving)))
      s.modules.find((m) => m.id === a.p_module)!.lessons.push(moving)
    },
    set_lesson_body: (a) => void (lessonOf(s, a.p_lesson).body = checkVersion(lessonOf(s, a.p_lesson).body, a, a.p_body)),
    request_lesson_preview: (a) => void (lessonOf(s, a.p_lesson).requested = true),
    remove_lesson_preview: (a) => void Object.assign(lessonOf(s, a.p_lesson), { requested: false, preview: false }),
    approve_lesson_preview: (a) => void Object.assign(lessonOf(s, a.p_lesson), { requested: false, preview: true }),
    begin_lesson_resource_upload: (a) => `${a.p_lesson}/${a.p_file_name}`,
    finish_lesson_resource_upload: (a) => void lessonOf(s, a.p_lesson).files.push({ id: id('new-f'), file_name: a.p_path.split('/').pop()!, content_type: 'application/pdf', size_bytes: 1000, downloadable: a.p_downloadable, storage_path: a.p_path }),
    begin_course_resource_upload: (a) => `course/${a.p_file_name}`,
    finish_course_resource_upload: (a) => void s.documents.push({ id: id('new-d'), file_name: a.p_path.split('/').pop()!, content_type: 'application/pdf', size_bytes: 1000, downloadable: a.p_downloadable, storage_path: a.p_path }),
    update_lesson_resource: (a) => void ([...allLessons(s).flatMap((l) => l.files), ...s.documents].find((f) => f.id === a.p_resource)!.downloadable = a.p_downloadable),
    delete_lesson_resource: (a) => {
      allLessons(s).forEach((l) => (l.files = l.files.filter((f) => f.id !== a.p_resource)))
      s.documents = s.documents.filter((f) => f.id !== a.p_resource)
    },
    cancel_pending_upload: () => null,
    clear_lesson_video: (a) => void (lessonOf(s, a.p_lesson).video = null),
    confirm_lesson_captions: (a) => void Object.assign(s.captions.find((c) => c.lesson_id === a.p_lesson)!, { confirmed: true, confirmed_by_me: true, confirmation_note: a.p_note }),
    set_quiz_settings: (a) => {
      const before = s.quizzes[a.p_lesson] as QuizRow | undefined
      s.quizzes[a.p_lesson] = { questions: before?.questions ?? [], id: before?.id ?? id('new-q'), pass_mark: a.p_pass_mark, max_attempts: a.p_max_attempts, retake_after_pass: a.p_retake_after_pass, reveal_policy: a.p_reveal_policy }
      return s.quizzes[a.p_lesson].id
    },
    add_quiz_question: (a) => {
      const added = question(id('new-qq'), a.p_prompt, [], { type: a.p_type as QuestionRow['type'] })
      Object.values(s.quizzes).find((q) => q.id === a.p_quiz)!.questions.push(added)
      return added.id
    },
    update_quiz_question: (a) => void Object.assign(questionsOf(s).find((q) => q.id === a.p_question)!, { prompt: a.p_prompt, type: a.p_type }),
    set_question_explanation: (a) => void (questionsOf(s).find((q) => q.id === a.p_question)!.explanation = a.p_body),
    delete_quiz_question: (a) => {
      const quiz = quizOwner(a.p_question)
      quiz.questions = quiz.questions.filter((q) => q.id !== a.p_question)
    },
    reorder_quiz_questions: (a) => {
      const quiz = Object.values(s.quizzes).find((q) => q.id === a.p_quiz)!
      quiz.questions = byId(a.p_questions, quiz.questions)
    },
    add_quiz_option: (a) => {
      const option = { id: id('new-o'), label: a.p_label, correct: a.p_is_correct }
      questionsOf(s).find((q) => q.id === a.p_question)!.options.push(option)
      return option.id
    },
    update_quiz_option: (a) => void Object.assign(optionOwner(a.p_option).options.find((o) => o.id === a.p_option)!, { label: a.p_label, correct: a.p_is_correct }),
    delete_quiz_option: (a) => {
      const owner = optionOwner(a.p_option)
      owner.options = owner.options.filter((o) => o.id !== a.p_option)
    },
    request_course_publication: () => void Object.assign(s, { proposedBy: USER.id, declined: null }),
    withdraw_course_publication_request: () => void (s.proposedBy = null),
    approve_course_publication: () => void Object.assign(s, { proposedBy: null, course: { ...s.course, status: 'published' } }),
    decline_course_publication: (a) => void Object.assign(s, { proposedBy: null, declined: { reason: a.p_reason, declined_at: '2026-12-21T09:00:00Z' } }),
    archive_course: () => void (s.course.status = 'archived'),
    add_course_staff: (a) => void s.staff.push(a.p_user),
    remove_course_staff: (a) => void (s.staff = s.staff.filter((u) => u !== a.p_user)),
    assign_course: (a) => void s.learners.push(a.p_user),
  }
  return Object.fromEntries(
    Object.entries(work).map(([name, answer]) => [
      name,
      (({ body }) => {
        if (s.refuse[name]) return { status: 400, json: { code: 'P0001', message: s.refuse[name] } }
        try {
          return { json: answer((body ?? {}) as Args) ?? null }
        } catch (refused) {
          if (refused instanceof Error) throw refused
          return refused as { status: number; json: unknown }
        }
      }) as Handler,
    ]),
  )
}
