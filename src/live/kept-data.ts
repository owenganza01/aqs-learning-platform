/*
 * WP-3: what the list pages and dashboards showed last, so that coming back to one shows it at
 * once while the page asks the database again (it always does). Memory only, never browser storage.
 *
 * Data is dropped when another person (or nobody) is signed in, after MAX_AGE_MS, when the refresh
 * fails (so a refusal never leaves old data on screen), and after any change: rpc() and
 * callFunction() (api.ts) report every call here, and all but the known reads forget everything.
 * Code that calls the database client directly must call noteCall() or forgetKept() itself.
 */
const MAX_AGE_MS = 5 * 60 * 1000

/** Calls that change nothing. A name missing from this list only costs speed, never correctness. */
const READS = new Set([
  'platform_report',
  'organization_members',
  'org_learning_summary',
  'course_learning_summary',
  'invitation_email_status',
  'course_learners',
  'course_publication_checklist',
  'course_last_decline',
  'course_tasks',
  'quiz_results',
  'lesson_spoken_language',
  'my_video_submissions',
  'video_upload_status',
  'media-url',
])

let owner: string | null = null
let generation = 0
const kept = new Map<string, { data: unknown; at: number }>()

export function forgetKept() {
  generation += 1
  kept.clear()
}

/** Called when a database function or Edge Function has answered, whether or not it succeeded. */
export function noteCall(name: string) {
  if (!READS.has(name)) forgetKept()
}

/** Marks when a load began: an answer that a change has overtaken is not kept. */
export function keptGeneration(): number {
  return generation
}

export function readKept(person: string, key: string, now = Date.now()): { data: unknown } | null {
  if (person !== owner) return null
  const entry = kept.get(key)
  return entry && now - entry.at < MAX_AGE_MS ? entry : null
}

export function keep(person: string, key: string, data: unknown, startedAt: number, now = Date.now()) {
  if (startedAt !== generation) return
  if (person !== owner) {
    kept.clear()
    owner = person
  }
  kept.set(key, { data, at: now })
}

export function dropKept(key: string) {
  kept.delete(key)
}
