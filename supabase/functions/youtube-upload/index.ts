/*
 * youtube-upload (migration 0032): the scheduled worker that moves approved lesson videos from the private R2
 * bucket to the AQS YouTube channel (Unlisted), confirms processing, and only then deletes the R2 copy.
 * Logic: worker.ts (one job), runner.ts (one run), youtube-api.ts (YouTube Data API). All unit-tested.
 *
 *   POST  header x-youtube-secret: <YOUTUBE_UPLOAD_SECRET>   body {} (or { max_jobs: 1..5 })
 * Called every minute by pg_cron (job aqs-youtube-upload; docs/runbooks/r2-youtube-staging.md). No user
 * session is accepted. Without the secret configured (at least 32 characters) every request is refused.
 *
 * Environment variables (names only): YOUTUBE_UPLOAD_SECRET, YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET,
 * YOUTUBE_CHANNEL_ID, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, SUPABASE_URL and the
 * secret key. The YouTube refresh token is read from Vault through public.youtube_worker_connection().
 * Logs carry counts and outcomes only: never a token, a session address, an object key or a signed URL.
 */
import { FunctionError } from '../_shared/core.ts'
import { secretMatches } from '../_shared/email-provider.ts'
import { adminClient, serve } from '../_shared/http.ts'
import { signObjectRequest, type R2Config } from '../_shared/r2.ts'
import { runOnce, type ClaimRow } from './runner.ts'
import { AuthError, DEFAULT_CHUNK_BYTES, TransientError } from './worker.ts'
import { accessToken, lazyYoutubeClient, type FetchLike } from './youtube-api.ts'

const http: FetchLike = (url, init) => fetch(url, init as RequestInit)
const BUDGET_MS = 100_000 // Edge Functions stop at 150 s (free plan): leave time to save progress

function r2Config(): R2Config {
  const cfg = {
    accountId: (Deno.env.get('R2_ACCOUNT_ID') ?? '').trim(),
    accessKeyId: (Deno.env.get('R2_ACCESS_KEY_ID') ?? '').trim(),
    secretAccessKey: Deno.env.get('R2_SECRET_ACCESS_KEY') ?? '',
    bucket: (Deno.env.get('R2_BUCKET') ?? '').trim(),
  }
  if (!/^[0-9a-f]{32}$/.test(cfg.accountId) || !cfg.accessKeyId || !cfg.secretAccessKey || !/^[a-z0-9-]{3,63}$/.test(cfg.bucket)) {
    throw new FunctionError('unavailable', 'This service is not configured.')
  }
  return cfg
}

function must<T>(r: { data: T; error: { message?: string } | null }): T {
  if (r.error) throw new TransientError('database call failed')
  return r.data
}

serve(async (req, body) => {
  const secret = Deno.env.get('YOUTUBE_UPLOAD_SECRET') ?? ''
  if (secret.length < 32) throw new FunctionError('unavailable', 'This service is not configured.')
  if (!(await secretMatches(req.headers.get('x-youtube-secret'), secret))) throw new FunctionError('forbidden', 'Not permitted.', 401)

  const clientId = Deno.env.get('YOUTUBE_CLIENT_ID') ?? ''
  const clientSecret = Deno.env.get('YOUTUBE_CLIENT_SECRET') ?? ''
  const channelId = (Deno.env.get('YOUTUBE_CHANNEL_ID') ?? '').trim()
  if (!clientId || !clientSecret || !/^UC[A-Za-z0-9_-]{22}$/.test(channelId)) throw new FunctionError('unavailable', 'This service is not configured.')
  const cfg = r2Config()
  const db = adminClient()

  const conn = must(await db.rpc('youtube_worker_connection')) as Array<{ channel_id: string; refresh_token: string }> | null
  const c = conn?.[0]
  if (c && c.channel_id !== channelId) {
    await db.rpc('youtube_connection_broken', { p_reason: 'The connected channel is not the configured AQS channel' })
  }
  // Without a usable connection no job is claimed, but R2 files that are due for deletion (rejected,
  // withdrawn, superseded, abandoned uploads) are still cleaned up.
  const usable = Boolean(c && c.channel_id === channelId)

  // The Google token is fetched on the first YouTube call only (idle runs never call Google).
  const token = () =>
    accessToken(http, { id: clientId, secret: clientSecret }, c?.refresh_token ?? '').catch((e) => {
      throw e instanceof AuthError ? e : new TransientError('YouTube is not reachable')
    })

  const r2Call = async (method: 'GET' | 'DELETE', key: string, headers: Record<string, string> = {}) => {
    const signed = await signObjectRequest(cfg, key, method, new Date(), { headers })
    try {
      return await fetch(signed.url, { method, headers: signed.headers })
    } catch {
      throw new TransientError('R2 not reachable')
    }
  }
  const maxJobs = Number.isInteger(body.max_jobs) && (body.max_jobs as number) >= 1 && (body.max_jobs as number) <= 5 ? (body.max_jobs as number) : 3
  const worker = `edge:${crypto.randomUUID().slice(0, 8)}`
  const summary = await runOnce({
    worker,
    now: () => Date.now(),
    budgetMs: BUDGET_MS,
    maxJobs: usable ? maxJobs : 0,
    chunkBytes: DEFAULT_CHUNK_BYTES,
    aqsChannelId: channelId,
    youtube: lazyYoutubeClient(http, token, channelId),
    r2: {
      read: async (key, start, end) => {
        const res = await r2Call('GET', key, { range: `bytes=${start}-${end}` })
        if (res.status !== 206 && res.status !== 200) {
          await res.body?.cancel()
          throw new TransientError(`R2 read failed (HTTP ${res.status})`)
        }
        return new Uint8Array(await res.arrayBuffer())
      },
      remove: async (key) => {
        const res = await r2Call('DELETE', key)
        await res.body?.cancel()
        if (!(res.ok || res.status === 404)) throw new TransientError(`R2 delete failed (HTTP ${res.status})`)
      },
    },
    db: {
      claim: async (w) => {
        const rows = must(await db.rpc('youtube_claim_job', { p_worker: w })) as ClaimRow[] | null
        return rows?.[0] ?? null
      },
      saveProgress: async (job, w, state, sessionUri, bytesSent, youtubeId) => {
        must(await db.rpc('youtube_save_progress', { p_job: job, p_worker: w, p_state: state, p_session_uri: sessionUri, p_bytes_sent: bytesSent, p_youtube_id: youtubeId }))
      },
      recordReady: async (job, w, videoId, channel, privacy, uploadStatus, processing) => {
        must(await db.rpc('youtube_record_ready', { p_job: job, p_worker: w, p_youtube_id: videoId, p_channel_id: channel, p_privacy: privacy, p_upload_status: uploadStatus, p_processing: processing }))
      },
      recordFailure: async (job, w, retryable, reason, minutes) => {
        must(await db.rpc('youtube_record_failure', { p_job: job, p_worker: w, p_retryable: retryable, p_reason: reason, p_retry_after_minutes: minutes }))
      },
      markR2Deleted: async (job) => {
        must(await db.rpc('youtube_mark_r2_deleted', { p_job: job }))
      },
      cleanupBatch: async (limit) => (must(await db.rpc('r2_cleanup_batch', { p_limit: limit })) as Array<{ submission_id: string; r2_key: string; reason: string }>) ?? [],
      markCleaned: async (submission) => {
        must(await db.rpc('r2_mark_deleted', { p_submission: submission }))
      },
    },
  })
  console.log('youtube-upload run', JSON.stringify({ connected: usable, jobs: summary.jobs.map((j) => j.outcome), cleaned: summary.cleaned, cleanupFailed: summary.cleanupFailed, stopped: Boolean(summary.stopped) }))
  if (summary.stopped && /renewed|reconnect/i.test(summary.stopped)) {
    await db.rpc('youtube_connection_broken', { p_reason: summary.stopped })
  }
  return usable ? summary : { ...summary, idle: 'the AQS YouTube channel is not connected' }
})
