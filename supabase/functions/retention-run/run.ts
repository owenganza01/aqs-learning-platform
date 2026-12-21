import { FunctionError } from '../_shared/core.ts'

/*
 * retention-run logic (0038, OD-12), free of Deno and Supabase imports (run.test.mjs).
 * dry-run: records what is due (counts only) and deletes nothing.
 * delete:  removes the files of due request documents through the Storage API first, then asks the database
 *          to delete what is due, passing only the documents whose files are gone. If Storage fails, no
 *          document row is deleted (the next run tries again); the other rules still run.
 */

export const MAX_DOCUMENTS_PER_RUN = 1000
export type Mode = 'dry-run' | 'delete'
export type Counts = Record<string, number>
export type Plan = { documents?: Array<{ id: string; object_path: string }> }
export type Deps = {
  plan: () => Promise<Plan>
  /** Removes the files; returns the paths that are gone (removed now or already absent). */
  removeFiles: (paths: string[]) => Promise<string[]>
  apply: (documentIds: string[]) => Promise<Counts>
  recordDryRun: () => Promise<Counts>
}
export type Outcome = { mode: 'dry-run'; counts: Counts } | { mode: 'delete'; counts: Counts; filesFailed: number }

export function runMode(body: Record<string, unknown>): Mode {
  return body.mode === 'delete' ? 'delete' : 'dry-run'
}

export async function checkCaller(presented: string | null, matches: (value: string) => Promise<boolean>): Promise<void> {
  if (!presented || presented.length < 32 || presented.length > 512 || !(await matches(presented))) {
    throw new FunctionError('forbidden', 'Not permitted.', 401)
  }
}

export async function run(mode: Mode, deps: Deps): Promise<Outcome> {
  if (mode === 'dry-run') return { mode, counts: await deps.recordDryRun() }
  const due = ((await deps.plan()).documents ?? []).slice(0, MAX_DOCUMENTS_PER_RUN)
  let gone: string[] = []
  if (due.length > 0) {
    try {
      gone = await deps.removeFiles(due.map((d) => d.object_path))
    } catch {
      gone = []
    }
  }
  const ids = due.filter((d) => gone.includes(d.object_path)).map((d) => d.id)
  const counts = await deps.apply(ids)
  return { mode, counts, filesFailed: due.length - ids.length }
}
