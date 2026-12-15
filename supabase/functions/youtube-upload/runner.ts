/*
 * One run of the youtube-upload worker (0032): claim jobs one at a time (database lease), advance each with
 * runJob (worker.ts) until the time budget is spent, then delete R2 files the database says are due
 * (r2_cleanup_batch: ready videos whose delete was missed, rejected/withdrawn/superseded after the keep
 * period, abandoned uploads). Pure: database, R2 and YouTube are injected (runner.test.mjs).
 * The summary holds counts and outcomes only: no token, no session address, no object key.
 */
import { runJob, type Deps as WorkerDeps, type Job, type JobState, type Outcome } from './worker.ts'

export type ClaimRow = {
  job_id: string
  submission_id: string
  state: JobState
  session_uri: string | null
  bytes_sent: number | string
  youtube_id: string | null
  attempts: number
  r2_key: string
  bytes_total: number | string
  content_type: string
  title: string | null
}

export type DbError = { message?: string } | null

export type RunnerDb = {
  claim: (worker: string) => Promise<ClaimRow | null>
  saveProgress: (job: string, worker: string, state: 'uploading' | 'processing', sessionUri: string | null, bytesSent: number, youtubeId: string | null) => Promise<void>
  recordReady: (job: string, worker: string, videoId: string, channelId: string, privacy: string, uploadStatus: string, processing: string) => Promise<void>
  recordFailure: (job: string, worker: string, retryable: boolean, reason: string, retryAfterMinutes: number | null) => Promise<void>
  markR2Deleted: (job: string) => Promise<void>
  cleanupBatch: (limit: number) => Promise<Array<{ submission_id: string; r2_key: string; reason: string }>>
  markCleaned: (submission: string) => Promise<void>
}

export type RunnerDeps = {
  worker: string
  now: () => number
  budgetMs: number
  maxJobs: number
  db: RunnerDb
  r2: WorkerDeps['r2']
  youtube: WorkerDeps['youtube']
  aqsChannelId: string
  chunkBytes: number
}

const KEY = /^videos\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/v([1-9][0-9]{0,3})$/

export function toJob(row: ClaimRow): Job {
  const m = KEY.exec(row.r2_key)
  if (!m) throw new Error('invalid R2 key from the database')
  return {
    id: row.job_id,
    submissionId: row.submission_id,
    version: Number(m[1]),
    r2Key: row.r2_key,
    bytesTotal: Number(row.bytes_total),
    contentType: row.content_type,
    title: (row.title ?? '').trim() || 'AQS lesson video',
    state: row.state,
    sessionUri: row.session_uri,
    bytesSent: Number(row.bytes_sent),
    youtubeId: row.youtube_id,
    attempts: row.attempts,
    r2Deleted: false,
  }
}

/** Adapts the worker's partial progress updates to the database function, which takes the whole row. */
function workerDb(job: Job, deps: RunnerDeps): WorkerDeps['db'] {
  const cur = { state: job.state, sessionUri: job.sessionUri, bytesSent: job.bytesSent, youtubeId: job.youtubeId }
  return {
    saveProgress: async (id, patch) => {
      Object.assign(cur, patch)
      const state = cur.state === 'processing' ? 'processing' : 'uploading'
      await deps.db.saveProgress(id, deps.worker, state, state === 'processing' ? null : cur.sessionUri, cur.bytesSent, cur.youtubeId)
    },
    recordReady: (id, videoId, s) => deps.db.recordReady(id, deps.worker, videoId, s.channelId, s.privacyStatus, s.uploadStatus, s.processing),
    recordFailure: (id, f) => deps.db.recordFailure(id, deps.worker, f.retryable, f.reason, f.retryAfterMinutes),
    markR2Deleted: (id) => deps.db.markR2Deleted(id),
  }
}

export type RunSummary = { jobs: Array<{ outcome: Outcome['kind']; retryable?: boolean; reason?: string }>; cleaned: number; cleanupFailed: number; stopped: string | null }

export async function runOnce(deps: RunnerDeps): Promise<RunSummary> {
  const started = deps.now()
  const summary: RunSummary = { jobs: [], cleaned: 0, cleanupFailed: 0, stopped: null }
  while (summary.jobs.length < deps.maxJobs && deps.now() - started < deps.budgetMs) {
    const row = await deps.db.claim(deps.worker)
    if (!row) break
    const job = toJob(row)
    const outcome = await runJob(job, {
      now: deps.now,
      budgetMs: Math.max(0, deps.budgetMs - (deps.now() - started)),
      chunkBytes: deps.chunkBytes,
      aqsChannelId: deps.aqsChannelId,
      r2: deps.r2,
      youtube: deps.youtube,
      db: workerDb(job, deps),
    })
    summary.jobs.push(outcome.kind === 'failed' ? { outcome: 'failed', retryable: outcome.retryable, reason: outcome.reason } : { outcome: outcome.kind })
    if (outcome.kind === 'failed' && outcome.stopRun) {
      summary.stopped = outcome.reason
      break
    }
  }
  // R2 files due for deletion. A failure here is counted and retried next run; it never deletes anything else.
  if (deps.now() - started < deps.budgetMs) {
    for (const due of await deps.db.cleanupBatch(20)) {
      try {
        await deps.r2.remove(due.r2_key)
        await deps.db.markCleaned(due.submission_id)
        summary.cleaned++
      } catch {
        summary.cleanupFailed++
      }
    }
  }
  return summary
}
