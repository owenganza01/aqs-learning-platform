// Course package normaliser for the AQS 14-course import. Nothing here writes to any database.
//
// Reads one course.json and returns a plan in two parts:
//   - plan.course: exactly what the import writes through the platform's authoring functions (course, modules,
//     reading lessons, one final quiz). Everything in it is learner-visible except quiz answer keys and explanations,
//     which the database stores in staff-only tables (quiz_option_keys, quiz_question_explanations).
//   - plan.held: assessor-only material (marking guides, model answers, scenario answer guides) and video scripts.
//     The platform has no staff-only place for these yet, so they are never written anywhere by the import.
//
// Package shapes:
//   - "v1.0" (courses 2-14, and Course 1 after scripts/course-import/finalise.mjs): modules[].lessons[{id,title,
//     content,activity?,objectives?}], module_quizzes[{module_id, questions[{question, answer, explanation, options?,
//     correct_index?}]}], final_assessment {multiple_choice[{question, options[{label,text}], correct_option}],
//     short_answers[], applied_cases[]}, scenarios[], resources[{title, content}], references[]
//   - "v1.1" (Course 1 as first delivered): still read, so the review package can be checked unchanged.
//
// Structure written (owner brief, 15 December 2026): the approved modules only (4 per course, 56 in all), no extra
// modules. Module 1 starts with "About this course". Each module ends with its knowledge check (self-check reading
// lesson with suggested answers at the end). The last module ends with "Practice activities" (written exercises and
// scenarios, not marked), "Resources and references" and the marked "Final assessment" quiz.
// Limits are the database's own CHECK constraints (migrations 0007 and 0009).

export const LIMITS = {
  courseTitle: [2, 200],
  moduleTitle: [1, 200],
  lessonTitle: [1, 200],
  summary: 2000,
  body: 200000,
  prompt: [1, 2000],
  optionLabel: [1, 500],
  slug: /^[a-z0-9]+(-[a-z0-9]+)*$/,
  slugLength: [3, 80],
  passMark: [1, 100],
}

/** Final quiz settings: 80% pass (packages), 3 attempts, answers revealed only after the final attempt. */
export const QUIZ = { maxAttempts: 3, allowRetakeAfterPass: false, revealPolicy: 'after_final_attempt' }

const text = (v) => (typeof v === 'string' ? v.trim() : '')
const letter = (k) => 'ABCDEFGH'[k]

export function slugFor(courseId, title) {
  const s = `${courseId}-${title}`
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return s.length <= 80 ? s : s.slice(0, 80).replace(/-+[^-]*$/, '')
}

const join = (parts) => parts.map(text).filter(Boolean).join('\n\n')
const bullets = (items) => items.map((i) => `• ${text(i)}`).join('\n')

function duration(minutes) {
  if (!Number.isFinite(minutes)) return ''
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `About ${h ? `${h} hour${h === 1 ? '' : 's'}` : ''}${h && m ? ' ' : ''}${m ? `${m} minutes` : ''}`
}

/** Ends a short answer with a full stop so a following explanation reads as a new sentence. */
const sentence = (s) => (s && !/[.!?)]$/.test(s) ? `${s}.` : s)

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)

export function normalize(raw) {
  const shape = Array.isArray(raw.module_quizzes) ? 'v1.0' : 'v1.1'
  const id = text(raw.course_id)
  const title = text(raw.title)
  const meta = {
    category: text(raw.category),
    level: text(raw.level),
    version: text(raw.version),
    minutes: raw.estimated_minutes,
    audience: Array.isArray(raw.audience) ? raw.audience.map(text) : [],
    outcomes: Array.isArray(raw.learning_outcomes) ? raw.learning_outcomes.map(text) : [],
  }
  const held = []

  // Knowledge checks per module, from either shape.
  const checks = new Map((raw.modules ?? []).map((m) => [text(m.id), []]))
  const addCheck = (moduleId, item) => {
    const options = Array.isArray(item.options) ? item.options.map(text) : null
    checks.get(moduleId)?.push({
      kind: options ? 'choice' : 'free_text',
      prompt: text(item.question),
      options,
      correct: options ? item.correct_index : null,
      answer: text(item.answer) || (options && Number.isInteger(item.correct_index) ? options[item.correct_index] : ''),
      explanation: text(item.explanation),
    })
  }
  if (shape === 'v1.0') for (const q of raw.module_quizzes) for (const item of q.questions ?? []) addCheck(text(q.module_id), item)
  else for (const m of raw.modules ?? []) for (const item of m.quiz ?? []) addCheck(text(m.id), item)

  // Final assessment: multiple choice is the marked quiz; written items become practice prompts, guides are held.
  const fa = raw.final_assessment ?? {}
  const finalQuestions = []
  const practice = []
  if (shape === 'v1.0') {
    for (const q of fa.multiple_choice ?? []) {
      finalQuestions.push({
        prompt: text(q.question),
        options: q.options.map((o) => text(o.text)),
        correct: q.options.findIndex((o) => o.label === q.correct_option),
        explanation: text(q.explanation),
      })
    }
    for (const q of fa.short_answers ?? []) {
      practice.push({ kind: 'short_answer', prompt: text(q.question) })
      held.push({ kind: 'short_answer', prompt: text(q.question), marking: text(q.marking_guide) })
    }
    for (const q of fa.applied_cases ?? []) {
      practice.push({ kind: 'applied_case', title: text(q.title), prompt: text(q.prompt) })
      held.push({ kind: 'applied_case', prompt: text(q.prompt), title: text(q.title), marking: text(q.marking_guide) })
    }
  } else {
    for (const q of fa.questions ?? []) {
      if (q.type === 'multiple_choice') finalQuestions.push({ prompt: text(q.prompt), options: q.options.map(text), correct: q.correct_index, explanation: text(q.explanation) })
      else {
        const kind = q.type === 'scenario' ? 'applied_case' : 'short_answer'
        practice.push({ kind, prompt: text(q.prompt) })
        held.push({ kind, prompt: text(q.prompt), marking: JSON.stringify(q.marking ?? {}), modelAnswer: text(q.model_answer) })
      }
    }
  }
  const scenarios = (raw.scenarios ?? []).map((s) => ({ title: text(s.title), context: text(s.context), task: text(s.task) }))
  for (const s of raw.scenarios ?? []) held.push({ kind: 'scenario_answer_guide', title: text(s.title), answer: text(s.answer_guide) })
  for (const v of raw.video_scripts ?? []) held.push({ kind: 'video_script', title: text(v.title) })

  const resources = shape === 'v1.0'
    ? (raw.resources ?? []).map((r) => join([r.title, r.content]))
    : (raw.learner_resources ?? []).map((t) => text(t))
  const references = (raw.references ?? []).map((r) => (typeof r === 'string' ? text(r) : `${text(r.title)}. ${text(r.url)}${text(r.note ?? r.scope) ? `\n${text(r.note ?? r.scope)}` : ''}`))

  // ---- What the import writes ----
  const summary = [
    [meta.category && `Category: ${meta.category}`, meta.level && `Level: ${cap(meta.level)}`, duration(meta.minutes)].filter(Boolean).join(' · '),
    text(raw.description),
  ].filter(Boolean).join('. ')

  const about = {
    title: 'About this course',
    type: 'reading',
    body: join([
      text(raw.description),
      [meta.category && `Category: ${meta.category}`, meta.level && `Level: ${cap(meta.level)}`, duration(meta.minutes) && `Time: ${duration(meta.minutes).replace(/^About/, 'about')}`].filter(Boolean).join('\n'),
      meta.audience.length ? `Who this course is for\n${bullets(meta.audience.map(cap))}` : '',
      meta.outcomes.length ? `What you will be able to do\n${bullets(meta.outcomes)}` : '',
      'How this course works\nWork through the lessons in order. Each module ends with a knowledge check so you can test yourself. The last module has practice activities, resources and the final assessment. You need 80% or more in the final assessment to complete the course.',
    ]),
  }

  const rawModules = raw.modules ?? []
  const modules = rawModules.map((m, mi) => {
    const lessons = (m.lessons ?? []).map((l) => ({
      ref: text(l.id),
      title: text(l.title),
      type: 'reading',
      body: join([
        Array.isArray(l.objectives) && l.objectives.length ? `In this lesson you will:\n${bullets(l.objectives)}` : '',
        l.content,
        text(l.activity) ? `Apply it\n${text(l.activity)}` : '',
      ]),
    }))
    if (mi === 0) lessons.unshift({ ref: 'about', ...about })
    const items = checks.get(text(m.id)) ?? []
    if (items.length) {
      lessons.push({
        ref: `${text(m.id)}-check`,
        title: `Module ${mi + 1} knowledge check`,
        type: 'reading',
        body: join([
          'Check your understanding. Answer each question in your own words or choose an option. Then compare your answers with the suggested answers at the end of this page. This check is not marked.',
          ...items.map((c, n) => `${n + 1}. ${c.prompt}${c.options ? `\n${c.options.map((o, k) => `   ${letter(k)}. ${o}`).join('\n')}` : ''}`),
          `Suggested answers\n${items.map((c, n) => `${n + 1}. ${c.options && Number.isInteger(c.correct) ? `${letter(c.correct)}. ` : ''}${sentence(c.answer)}${c.explanation ? ` ${c.explanation}` : ''}`).join('\n')}`,
        ]),
      })
    }
    return { ref: text(m.id), title: text(m.title), lessons }
  })

  const last = modules[modules.length - 1]
  if (last) {
    if (practice.length || scenarios.length) {
      last.lessons.push({
        ref: 'practice',
        title: 'Practice activities',
        type: 'reading',
        body: join([
          'These activities help you apply what you have learned at work. They are not marked on the platform. Write your answers down and, if you can, discuss them with your manager, facilitator or team.',
          ...scenarios.map((s, n) => `Scenario ${n + 1}: ${s.title}\n${s.context}\n\nYour task\n${s.task}`),
          ...practice.filter((p) => p.kind === 'applied_case').map((p, n) => `Case study ${n + 1}${p.title && !/^applied scenario$/i.test(p.title) ? `: ${p.title}` : ''}\n${p.prompt}`),
          practice.some((p) => p.kind === 'short_answer') ? `Written questions\n${practice.filter((p) => p.kind === 'short_answer').map((p, n) => `${n + 1}. ${p.prompt}`).join('\n')}` : '',
        ]),
      })
    }
    if (resources.length || references.length) {
      last.lessons.push({
        ref: 'resources',
        title: 'Resources and references',
        type: 'reading',
        body: join([
          'Use these tools and sources at work. Adapt them to your organisation’s own policies, contacts and procedures.',
          ...resources,
          references.length ? `References\nCheck the current official text before you rely on any legal source.\n\n${references.join('\n\n')}` : '',
        ]),
      })
    }
    last.lessons.push({
      ref: 'final',
      title: 'Final assessment',
      type: 'quiz',
      passMark: fa.pass_mark_percent,
      ...QUIZ,
      questions: finalQuestions,
    })
  }

  return {
    shape,
    id,
    meta,
    checks,
    held,
    totalMarks: fa.total_marks ?? null,
    course: { code: id, title, slug: slugFor(id, title), summary, visibility: 'public', enrollmentPolicy: 'open', modules },
  }
}

const lessonsOf = (plan) => plan.course.modules.flatMap((m) => m.lessons)
export const finalQuiz = (plan) => lessonsOf(plan).find((l) => l.type === 'quiz')

/** Every problem that would make the import fail or show something it must not. */
export function validate(plan) {
  const errors = []
  const warnings = []
  const c = plan.course
  const len = (s) => [...s].length
  const between = (s, [a, b]) => len(s) >= a && len(s) <= b
  if (!between(c.title, LIMITS.courseTitle)) errors.push('course title length')
  if (!LIMITS.slug.test(c.slug) || !between(c.slug, LIMITS.slugLength)) errors.push(`slug "${c.slug}"`)
  if (len(c.summary) > LIMITS.summary) errors.push('summary longer than 2000 characters')
  if (!plan.meta.category) errors.push('no category')
  if (c.modules.length === 0) errors.push('no modules')
  const refs = new Set()
  for (const m of c.modules) {
    if (!between(m.title, LIMITS.moduleTitle)) errors.push(`module ${m.ref} title length`)
    if (refs.has(m.ref)) errors.push(`duplicate module id ${m.ref}`)
    refs.add(m.ref)
    if (m.lessons.length === 0) errors.push(`module ${m.ref} has no lessons`)
    for (const l of m.lessons) {
      if (refs.has(l.ref)) errors.push(`duplicate lesson id ${l.ref}`)
      refs.add(l.ref)
      if (!between(l.title, LIMITS.lessonTitle)) errors.push(`lesson ${l.ref} title length`)
      if (l.type === 'reading') {
        if (!l.body) errors.push(`lesson ${l.ref} has no text`)
        if (len(l.body) > LIMITS.body) errors.push(`lesson ${l.ref} text too long`)
        if (len(l.body) < 400) warnings.push(`lesson ${l.ref} text is short (${len(l.body)} characters)`)
      }
    }
  }
  const q = finalQuiz(plan)
  if (!q) {
    errors.push('no final assessment')
    return { errors, warnings }
  }
  if (!Number.isInteger(q.passMark) || q.passMark < LIMITS.passMark[0] || q.passMark > LIMITS.passMark[1]) errors.push('final pass mark')
  if (q.questions.length === 0) errors.push('final assessment has no multiple-choice questions')
  const seen = new Set()
  const checkPrompts = new Set([...plan.checks.values()].flat().map((i) => i.prompt.toLowerCase()))
  const visible = learnerVisibleText(plan).toLowerCase()
  q.questions.forEach((x, i) => {
    const n = `final question ${i + 1}`
    if (!between(x.prompt, LIMITS.prompt)) errors.push(`${n} prompt length`)
    if (x.options.length < 2) errors.push(`${n} has fewer than 2 options`)
    if (!Number.isInteger(x.correct) || x.correct < 0 || x.correct >= x.options.length) errors.push(`${n} has no valid correct option`)
    if (new Set(x.options.map((o) => o.toLowerCase())).size !== x.options.length) errors.push(`${n} repeats an option`)
    for (const o of x.options) if (!between(o, LIMITS.optionLabel)) errors.push(`${n} option length`)
    if (!x.explanation) warnings.push(`${n} has no explanation`)
    if (seen.has(x.prompt.toLowerCase())) errors.push(`${n} repeats an earlier prompt in the final assessment`)
    if (checkPrompts.has(x.prompt.toLowerCase())) errors.push(`${n} repeats a knowledge-check question word for word`)
    if (x.explanation.length >= 25 && visible.includes(x.explanation.toLowerCase())) warnings.push(`${n} explanation also appears in learner-visible text (general wording; does not name the answer)`)
    seen.add(x.prompt.toLowerCase())
  })
  const counts = [0, 0, 0, 0]
  q.questions.forEach((x) => counts[x.correct]++)
  if (q.questions.length >= 8 && counts.filter(Boolean).length <= 2) errors.push(`final answers use only ${counts.filter(Boolean).length} option positions`)
  for (const [mod, items] of plan.checks) {
    if (items.length === 0) warnings.push(`module ${mod} has no knowledge check`)
    items.filter((i) => i.kind === 'choice' && i.options.length === 2).forEach((i) => warnings.push(`module ${mod} knowledge check "${i.prompt.slice(0, 40)}" has 2 options (kept: self-check, not marked)`))
  }
  for (const l of leaks(plan)) errors.push(`assessor-only text is learner-visible: ${l}`)
  return { errors, warnings }
}

/** All learner-visible text the import writes: titles, summary, lesson bodies, quiz prompts and options. */
export function learnerVisibleText(plan) {
  const c = plan.course
  const out = [c.title, c.summary]
  for (const m of c.modules) {
    out.push(m.title)
    for (const l of m.lessons) {
      out.push(l.title)
      if (l.type === 'reading') out.push(l.body)
      else for (const x of l.questions) out.push(x.prompt, ...x.options)
    }
  }
  return out.join('\n')
}

/** Kinds of held content that only assessors may see. */
export const ASSESSOR_ONLY = new Set(['short_answer', 'applied_case', 'scenario_answer_guide'])

/** Assessor-only text that appears in learner-visible text: must always be empty. */
export function leaks(plan) {
  const visible = learnerVisibleText(plan).toLowerCase()
  const secrets = []
  for (const h of plan.held.filter((x) => ASSESSOR_ONLY.has(x.kind))) {
    for (const s of [h.marking, h.answer, h.modelAnswer]) {
      const t = text(s)
      if (t.length >= 25 && visible.includes(t.toLowerCase())) secrets.push(`${h.kind}: ${t.slice(0, 60)}`)
    }
  }
  return secrets
}

/** Counts of what the import writes for one plan. */
export function totals(plan) {
  const t = { courses: 1, modules: 0, lessons: 0, reading: 0, quizzes: 0, questions: 0, options: 0, explained: 0 }
  for (const m of plan.course.modules) {
    t.modules++
    for (const l of m.lessons) {
      t.lessons++
      if (l.type === 'reading') t.reading++
      else {
        t.quizzes++
        t.questions += l.questions.length
        t.options += l.questions.reduce((n, q) => n + q.options.length, 0)
        t.explained += l.questions.filter((q) => q.explanation).length
      }
    }
  }
  return t
}
