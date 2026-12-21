import { fromDbError } from '../_shared/core.ts'
import { adminClient, serve } from '../_shared/http.ts'
import { checkCaller, run, runMode, type Counts, type Plan } from './run.ts'

/*
 * retention-run (0038, OD-12; owner decisions of 21 December 2026): applies the retention rules once.
 *
 * Called server to server only (pg_cron, daily), never from the app:
 *   POST  header x-retention-secret: <the Vault secret aqs_retention_secret>   { mode?: 'dry-run' | 'delete' }
 *   -> { mode, counts, filesFailed? }
 * The database checks the presented secret (public.retention_caller_ok); this function holds no secret of
 * its own. dry-run is the default. Request-document files are removed from the private bucket
 * 'organisation-request-documents' before their rows. The rules and periods are in migration 0038.
 *
 * Environment variables read (names only): SUPABASE_URL, SUPABASE_SECRET_KEYS or SUPABASE_SERVICE_ROLE_KEY.
 */

const BUCKET = 'organisation-request-documents'

serve(async (req, body) => {
  const db = adminClient()
  const rpc = async <T>(fn: string, args: Record<string, unknown> = {}): Promise<T> => {
    const { data, error } = await db.rpc(fn, args)
    if (error) throw fromDbError(error)
    return data as T
  }
  await checkCaller(req.headers.get('x-retention-secret'), (value) => rpc<boolean>('retention_caller_ok', { p_presented: value }))
  return run(runMode(body), {
    plan: () => rpc<Plan>('retention_plan'),
    removeFiles: async (paths) => {
      const { error } = await db.storage.from(BUCKET).remove(paths)
      if (error) throw new Error('storage remove failed')
      return paths // remove() succeeds for files that are already gone
    },
    apply: (ids) => rpc<Counts>('retention_apply', { p_document_ids: ids }),
    recordDryRun: () => rpc<Counts>('retention_record_dry_run'),
  })
})
