import { query, rpc } from '../api'

/*
 * Quizzes for learners. Questions and options come without their answer keys (the keys are
 * staff-only rows). Grading happens in the database (T10); the browser only learns the score,
 * pass or fail, and, once the quiz allows it (G6, G7), the review.
 */

export interface QuizQuestion {
  id: string
  prompt: string
  type: 'single' | 'multiple'
  position: number
  options: Array<{ id: string; label: string; position: number }>
}

export interface LearnerQuiz {
  id: string
  lessonId: string
  passMark: number
  maxAttempts: number
  retakeAfterPass: boolean
  revealPolicy: 'after_final_attempt' | 'never'
  questions: QuizQuestion[]
}

export interface QuizStatus {
  attemptsUsed: number
  attemptsLeft: number
  bestScore: number | null
  passed: boolean
  answersRevealed: boolean
}

export interface AttemptResult {
  attemptId: string
  attemptNumber: number
  score: number
  passed: boolean
  replay: boolean
}

export interface ReviewRow {
  questionId: string
  optionId: string
  isCorrect: boolean
  selected: boolean
  explanation: string | null
}

type QuizRow = {
  id: string
  lesson_id: string
  pass_mark: number
  max_attempts: number
  retake_after_pass: boolean
  reveal_policy: LearnerQuiz['revealPolicy']
  quiz_questions: Array<{
    id: string
    prompt: string
    type: QuizQuestion['type']
    position: number
    quiz_options: Array<{ id: string; label: string; position: number }> | null
  }> | null
}

export async function getQuizForLesson(lessonId: string): Promise<LearnerQuiz | null> {
  const row = await query<QuizRow | null>((db) =>
    db
      .from('quizzes')
      .select('id, lesson_id, pass_mark, max_attempts, retake_after_pass, reveal_policy, quiz_questions(id, prompt, type, position, quiz_options(id, label, position))')
      .eq('lesson_id', lessonId)
      .maybeSingle(),
  )
  if (!row) return null
  return {
    id: row.id,
    lessonId: row.lesson_id,
    passMark: row.pass_mark,
    maxAttempts: row.max_attempts,
    retakeAfterPass: row.retake_after_pass,
    revealPolicy: row.reveal_policy,
    questions: (row.quiz_questions ?? [])
      .map((q) => ({
        id: q.id,
        prompt: q.prompt,
        type: q.type,
        position: q.position,
        options: (q.quiz_options ?? []).slice().sort((a, b) => a.position - b.position),
      }))
      .sort((a, b) => a.position - b.position),
  }
}

export async function getQuizStatus(quizId: string): Promise<QuizStatus> {
  const rows = await rpc<Array<{ attempts_used: number; attempts_left: number; best_score: number | null; passed: boolean; answers_revealed: boolean }>>(
    'my_quiz_status',
    { p_quiz: quizId },
  )
  const row = rows[0]
  return {
    attemptsUsed: row?.attempts_used ?? 0,
    attemptsLeft: row?.attempts_left ?? 0,
    bestScore: row?.best_score ?? null,
    passed: row?.passed ?? false,
    answersRevealed: row?.answers_revealed ?? false,
  }
}

/**
 * Issue 68: the lessons whose quiz this person has not passed and has no attempts left for, in every course or in one.
 * Empty when it can't be read, and asked only once: the pages then work as they did without it, and never wait for it.
 */
export async function myUsedUpQuizzes(userId: string, courseId?: string): Promise<Set<string>> {
  const rows = await query<Array<{ passed: boolean; quizzes: { lesson_id: string; max_attempts: number } | null }>>((db) => {
    const q = db.from('quiz_attempts').select('passed, quizzes(lesson_id, max_attempts)').eq('user_id', userId).retry(false)
    return courseId ? q.eq('course_id', courseId) : q
  }).catch(() => [])
  // Every attempt counts toward the limit, so as many failed ones as the limit means that none was passed.
  const failed = new Map<string, number>()
  const usedUp = new Set<string>()
  for (const { passed, quizzes } of rows) {
    if (passed || !quizzes) continue
    const count = (failed.get(quizzes.lesson_id) ?? 0) + 1
    failed.set(quizzes.lesson_id, count)
    if (count >= quizzes.max_attempts) usedUp.add(quizzes.lesson_id)
  }
  return usedUp
}

/** A fresh key per attempt; resending the same key returns the stored result (D19). */
export function newSubmissionKey(): string {
  return `attempt-${crypto.randomUUID()}`
}

export async function submitAttempt(quizId: string, optionIds: string[], key: string): Promise<AttemptResult> {
  const r = await rpc<{ attempt_id: string; attempt_number: number; score: number; passed: boolean; replay: boolean }>(
    'submit_quiz_attempt',
    { p_quiz: quizId, p_option_ids: optionIds, p_idempotency_key: key },
  )
  return { attemptId: r.attempt_id, attemptNumber: r.attempt_number, score: r.score, passed: r.passed, replay: r.replay }
}

/** The review of the learner's best attempt, and the key that ordered its answers (null when it cannot be found). */
export async function getQuizReview(quizId: string, userId: string): Promise<{ rows: ReviewRow[]; key: string | null }> {
  const [rows, attempt] = await Promise.all([getReviewRows(quizId), getBestAttemptKey(quizId, userId)])
  return { rows, key: attempt?.idempotency_key ?? null }
}

/** The attempt `quiz_review` shows, chosen by its rule: the highest score, then the latest. */
function getBestAttemptKey(quizId: string, userId: string) {
  return query<{ idempotency_key: string } | null>((db) =>
    db
      .from('quiz_attempts')
      .select('idempotency_key')
      .eq('quiz_id', quizId)
      .eq('user_id', userId)
      .order('score', { ascending: false })
      .order('attempt_number', { ascending: false })
      .limit(1)
      .maybeSingle(),
  )
}

async function getReviewRows(quizId: string): Promise<ReviewRow[]> {
  const rows = await rpc<Array<{ question_id: string; option_id: string; is_correct: boolean; selected_in_best_attempt: boolean; explanation: string | null }>>(
    'quiz_review',
    { p_quiz: quizId },
  )
  return rows.map((r) => ({
    questionId: r.question_id,
    optionId: r.option_id,
    isCorrect: r.is_correct,
    selected: r.selected_in_best_attempt,
    explanation: r.explanation,
  }))
}
