/*
 * youtube-upload worker logic (DRAFT for migration 0032; owner decisions 7 December 2026).
 *
 * STATUS: prepared only. Not deployed. Needs Owen's approval of 0032, an R2 bucket and the AQS channel connection.
 *
 * One call advances ONE upload job as far as the time budget allows, then saves where it got to:
 *
 *   queued/uploading  -> read the approved video from Cloudflare R2 in chunks and send it to YouTube with a
 *                        resumable upload (privacy Unlisted). Progress is saved after every chunk, so an
 *                        interrupted run (timeout, crash, network) resumes from YouTube's own byte count.
 *   processing        -> ask YouTube about the video until processing has finished.
 *   ready             -> the database has recorded the YouTube id (Unlisted, AQS channel, processed); only now
 *                        is the R2 object deleted. Cleanup is idempotent.
 *   failed            -> nothing is deleted: the R2 object stays so the upload can be retried.
 *
 * Duplicate prevention: every video's description carries a marker (aqs-submission:<id>/v<version>). Before a new
 * upload session is opened (first time, or after YouTube forgot an expired session), the AQS channel's uploads are
 * searched for that marker; if the video is already there, it is adopted instead of uploaded again. The database
 * gives each job a lease, so two workers never run the same job at once.
 *
 * Pure: every network and database call is injected (Deps), so worker.test.mjs runs it with fakes.
 */

export type JobState = 'queued' | 'uploading' | 'processing' | 'ready' | 'failed'

export type Job = {
  id: string
  submissionId: string
  version: number
  r2Key: string
  bytesTotal: number
  contentType: string
  title: string
  state: JobState
  sessionUri: string | null
  bytesSent: number
  youtubeId: string | null
  attempts: number
  r2Deleted: boolean
}

export type ChunkResult = { kind: 'incomplete'; received: number } | { kind: 'complete'; videoId: string } | { kind: 'expired' }

export type VideoStatus = {
  channelId: string
  privacyStatus: string
  uploadStatus: string
  /** processingDetails.processingStatus: processing | succeeded | failed | terminated */
  processing: string
}

export class TransientError extends Error {}
export class QuotaError extends Error {}
export class AuthError extends Error {}
export class PermanentError extends Error {}

export type Deps = {
  now: () => number
  budgetMs: number
  chunkBytes: number
  aqsChannelId: string
  r2: {
    read: (key: string, start: number, endInclusive: number) => Promise<Uint8Array>
    remove: (key: string) => Promise<void>
  }
  youtube: {
    /** Every video on the AQS channel carrying the marker, newest first. */
    findByMarker: (marker: string) => Promise<string[]>
    createSession: (meta: { title: string; description: string; bytesTotal: number; contentType: string }) => Promise<string>
    queryOffset: (sessionUri: string, bytesTotal: number) => Promise<ChunkResult>
    putChunk: (sessionUri: string, bytes: Uint8Array, start: number, bytesTotal: number) => Promise<ChunkResult>
    status: (videoId: string) => Promise<VideoStatus | null>
  }
  db: {
    saveProgress: (jobId: string, patch: Partial<Pick<Job, 'state' | 'sessionUri' | 'bytesSent' | 'youtubeId'>>) => Promise<void>
    recordReady: (jobId: string, videoId: string, status: VideoStatus) => Promise<void>
    recordFailure: (jobId: string, failure: { retryable: boolean; reason: string; retryAfterMinutes: number | null; stopRun: boolean }) => Promise<void>
    markR2Deleted: (jobId: string) => Promise<void>
  }
}

/** YouTube resumable chunks must be multiples of 256 KiB (except the last). */
export const CHUNK_UNIT = 256 * 1024
export const DEFAULT_CHUNK_BYTES = 32 * CHUNK_UNIT // 8 MiB

export function marker(job: Pick<Job, 'submissionId' | 'version'>): string {
  return `aqs-submission:${job.submissionId}/v${job.version}`
}

export function description(job: Pick<Job, 'submissionId' | 'version'>): string {
  return `Training video published by AQS E-Learning.\n\n${marker(job)}`
}

/** Back-off for transient failures: 1, 2, 4 ... minutes, at most 60. */
export function backoffMinutes(attempts: number): number {
  return Math.min(60, 2 ** Math.max(0, attempts))
}

export type Outcome =
  | { kind: 'progress'; bytesSent: number }
  | { kind: 'processing'; videoId: string }
  | { kind: 'ready'; videoId: string }
  | { kind: 'cleaned' }
  | { kind: 'failed'; retryable: boolean; reason: string; stopRun: boolean }

/**
 * Error text that may be stored and shown to people: no links (a YouTube resumable session address is a
 * credential), no token-like runs, one line, at most 300 characters. The database cleans it again.
 */
export function cleanReason(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, '[link removed]')
    .replace(/[A-Za-z0-9_-]{32,}/g, '[removed]')
    .replace(/\p{Cc}+/gu, ' ')
    .trim()
    .slice(0, 300)
}

function failure(error: unknown, attempts: number): { retryable: boolean; reason: string; retryAfterMinutes: number | null; stopRun: boolean } {
  if (error instanceof QuotaError) return { retryable: true, reason: 'YouTube daily upload limit reached; AQS retries tomorrow', retryAfterMinutes: 24 * 60, stopRun: true }
  if (error instanceof AuthError) return { retryable: true, reason: 'The AQS YouTube channel connection needs to be renewed by a Platform Admin', retryAfterMinutes: 60, stopRun: true }
  if (error instanceof PermanentError) return { retryable: false, reason: cleanReason(`YouTube refused the video: ${error.message}`), retryAfterMinutes: null, stopRun: false }
  return { retryable: true, reason: 'Temporary problem; AQS will retry automatically', retryAfterMinutes: backoffMinutes(attempts), stopRun: false }
}

async function cleanup(job: Job, deps: Deps): Promise<Outcome> {
  if (!job.r2Deleted) {
    await deps.r2.remove(job.r2Key)
    await deps.db.markR2Deleted(job.id)
  }
  return { kind: 'cleaned' }
}

/** YouTube will never finish this video (processing failed or terminated, upload rejected or failed). */
export function deadVideo(s: VideoStatus): boolean {
  return s.processing === 'failed' || s.processing === 'terminated' || s.uploadStatus === 'rejected' || s.uploadStatus === 'failed'
}

async function checkProcessing(job: Job, videoId: string, deps: Deps): Promise<Outcome> {
  const s = await deps.youtube.status(videoId)
  if (!s) throw new TransientError('video not visible yet')
  if (deadVideo(s)) {
    throw new PermanentError(`processing ${s.processing}, upload ${s.uploadStatus}`)
  }
  if (s.processing !== 'succeeded' || s.uploadStatus !== 'processed') {
    await deps.db.saveProgress(job.id, { state: 'processing', youtubeId: videoId })
    return { kind: 'processing', videoId }
  }
  // Only a processed, Unlisted video on the AQS channel is accepted. Anything else is a permanent failure that a
  // person must look at; the R2 file is kept.
  if (s.channelId !== deps.aqsChannelId) throw new PermanentError('the video is not on the AQS channel')
  if (s.privacyStatus !== 'unlisted') throw new PermanentError(`the video is ${s.privacyStatus}, not unlisted`)
  await deps.db.recordReady(job.id, videoId, s)
  await cleanup({ ...job, state: 'ready', youtubeId: videoId }, deps)
  return { kind: 'ready', videoId }
}

async function upload(job: Job, deps: Deps): Promise<Outcome> {
  const started = deps.now()
  let session = job.sessionUri
  let offset = job.bytesSent

  const adoptOrCreate = async (): Promise<string | { videoId: string }> => {
    // Adopt a video YouTube already has for this submission (no duplicate upload), unless YouTube failed or
    // rejected it: then a person asked for a retry, and a fresh copy is uploaded.
    for (const id of await deps.youtube.findByMarker(marker(job))) {
      const s = await deps.youtube.status(id)
      if (s && !deadVideo(s)) return { videoId: id }
    }
    const uri = await deps.youtube.createSession({ title: job.title, description: description(job), bytesTotal: job.bytesTotal, contentType: job.contentType })
    await deps.db.saveProgress(job.id, { state: 'uploading', sessionUri: uri, bytesSent: 0 })
    offset = 0
    return uri
  }

  if (session) {
    // Never trust our own counter after an interruption: YouTube says how much it has.
    const r = await deps.youtube.queryOffset(session, job.bytesTotal)
    if (r.kind === 'complete') return finishUpload(job, r.videoId, deps)
    if (r.kind === 'expired') session = null
    else offset = r.received
  }
  if (!session) {
    const s = await adoptOrCreate()
    if (typeof s !== 'string') return finishUpload(job, s.videoId, deps)
    session = s
  }

  while (offset < job.bytesTotal) {
    if (deps.now() - started > deps.budgetMs) {
      await deps.db.saveProgress(job.id, { state: 'uploading', sessionUri: session, bytesSent: offset })
      return { kind: 'progress', bytesSent: offset }
    }
    const end = Math.min(offset + deps.chunkBytes, job.bytesTotal) - 1
    const bytes = await deps.r2.read(job.r2Key, offset, end)
    if (bytes.length !== end - offset + 1) throw new TransientError('R2 returned a short read')
    const r = await deps.youtube.putChunk(session, bytes, offset, job.bytesTotal)
    if (r.kind === 'complete') return finishUpload(job, r.videoId, deps)
    if (r.kind === 'expired') {
      const s = await adoptOrCreate()
      if (typeof s !== 'string') return finishUpload(job, s.videoId, deps)
      session = s
      continue
    }
    offset = r.received
    await deps.db.saveProgress(job.id, { state: 'uploading', sessionUri: session, bytesSent: offset })
  }
  // All bytes acknowledged without a "complete" answer: ask once more.
  const r = await deps.youtube.queryOffset(session, job.bytesTotal)
  if (r.kind === 'complete') return finishUpload(job, r.videoId, deps)
  throw new TransientError('upload not confirmed by YouTube')
}

async function finishUpload(job: Job, videoId: string, deps: Deps): Promise<Outcome> {
  await deps.db.saveProgress(job.id, { state: 'processing', youtubeId: videoId, bytesSent: job.bytesTotal })
  return checkProcessing({ ...job, state: 'processing', youtubeId: videoId }, videoId, deps)
}

/** Advance one job. Never throws: every failure is recorded and returned. */
export async function runJob(job: Job, deps: Deps): Promise<Outcome> {
  try {
    if (job.state === 'ready') return await cleanup(job, deps)
    if (job.state === 'failed') return { kind: 'failed', retryable: false, reason: 'job is failed; a person must requeue it', stopRun: false }
    if (job.state === 'processing' && job.youtubeId) return await checkProcessing(job, job.youtubeId, deps)
    return await upload(job, deps)
  } catch (error) {
    const f = failure(error, job.attempts)
    await deps.db.recordFailure(job.id, f)
    return { kind: 'failed', retryable: f.retryable, reason: f.reason, stopRun: f.stopRun }
  }
}
