import { AppError, callFunction } from '../api'

/*
 * Browser side of the R2 video upload (migration 0032). The file goes straight from the browser to the
 * private R2 bucket in 10 MiB parts, each with its own 15-minute signed link from the r2-upload Edge
 * Function; the R2 keys never reach the browser. The Edge Function takes the object key from the
 * database as the signed-in person, so the browser cannot choose where a file goes.
 *
 * Resuming: the multipart upload id and the parts already sent are kept in this browser
 * (localStorage, per submission). Choosing the same file again continues the same upload with new
 * links for the missing parts. Nothing secret is kept: an upload id is useless without signed links.
 *
 * The R2 bucket's CORS rule must allow PUT from the site and expose the ETag header
 * (docs/runbooks/r2-youtube-staging.md).
 */

export type VideoStore = 'supabase' | 'r2'

/** Which store new video submissions use. Build-time switch (VITE_VIDEO_STORE=r2); Supabase Storage otherwise. */
export function videoStore(value: string | undefined = import.meta.env.VITE_VIDEO_STORE as string | undefined): VideoStore {
  return value === 'r2' ? 'r2' : 'supabase'
}

type Link = { n: number; url: string }
type StartAnswer = { upload_id: string; part_size: number; part_count: number; parts: Link[] }
type Saved = { uploadId: string; size: number; name: string; partSize: number; partCount: number; etags: Record<number, string> }

const PARALLEL = 3
// Links last 15 minutes: issue them a few at a time (10 parts = 100 MiB) so slow connections never hold
// links that expire before use. An expired or refused part gets a fresh link and is tried again.
const BATCH = 10
const PART_TRIES = 4
const storageKey = (submissionId: string) => `aqs-r2-upload:${submissionId}`

function load(submissionId: string, file: File): Saved | null {
  try {
    const raw = localStorage.getItem(storageKey(submissionId))
    const saved = raw ? (JSON.parse(raw) as Saved) : null
    return saved && saved.size === file.size && saved.name === file.name ? saved : null
  } catch {
    return null
  }
}

function save(submissionId: string, state: Saved) {
  try {
    localStorage.setItem(storageKey(submissionId), JSON.stringify(state))
  } catch {
    // Storage full or disabled: the upload still works, it just cannot resume after a reload.
  }
}

export function forgetR2Upload(submissionId: string) {
  try {
    localStorage.removeItem(storageKey(submissionId))
  } catch {
    // nothing to forget
  }
}

/** A part answered with an error status (expired link, server error): retried with a fresh link. */
class PartRefused extends Error {
  readonly status: number
  constructor(status: number) {
    super(`HTTP ${status}`)
    this.status = status
  }
}

export class R2NetworkError extends AppError {
  constructor() {
    super('network', 'The upload stopped: the connection was lost. Choose the same file again to resume.')
  }
}

/** PUT one part with progress; resolves to the part's ETag. */
function putPart(url: string, blob: Blob, onSent: (bytes: number) => void, signal: { aborted: boolean; xhrs: Set<XMLHttpRequest> }): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    signal.xhrs.add(xhr)
    xhr.open('PUT', url)
    xhr.upload.onprogress = (e) => onSent(e.loaded)
    xhr.onload = () => {
      signal.xhrs.delete(xhr)
      const etag = xhr.getResponseHeader('ETag')
      if (xhr.status >= 200 && xhr.status < 300 && etag) resolve(etag)
      else if (xhr.status >= 200 && xhr.status < 300) reject(new AppError('unavailable', 'The video store did not confirm a part (ETag not readable). The bucket CORS rule must expose ETag.'))
      else reject(new PartRefused(xhr.status))
    }
    xhr.onerror = () => {
      signal.xhrs.delete(xhr)
      reject(new R2NetworkError())
    }
    xhr.onabort = () => {
      signal.xhrs.delete(xhr)
      reject(new R2NetworkError())
    }
    if (signal.aborted) xhr.abort()
    else xhr.send(blob)
  })
}

export interface R2UploadControl {
  pause: () => void
  resume: () => void
  done: Promise<void>
}

/**
 * Upload `file` for an R2 submission. Resumes a saved upload of the same file when there is one.
 * `done` settles when R2 holds the whole file and the database has recorded it (r2_mark_uploaded).
 */
export function r2Upload(submissionId: string, file: File, onProgress: (sent: number, total: number) => void): R2UploadControl {
  const signal = { aborted: false, xhrs: new Set<XMLHttpRequest>() }
  let run: Promise<void> = Promise.resolve()
  let settle: { resolve: () => void; reject: (e: unknown) => void } = { resolve: () => undefined, reject: () => undefined }
  const done = new Promise<void>((resolve, reject) => (settle = { resolve, reject }))

  const go = async () => {
    let state = load(submissionId, file)
    const links = new Map<number, string>()
    if (!state) {
      const s = await callFunction<StartAnswer>('r2-upload', { action: 'start', submission_id: submissionId })
      state = { uploadId: s.upload_id, size: file.size, name: file.name, partSize: s.part_size, partCount: s.part_count, etags: {} }
      for (const l of s.parts) links.set(l.n, l.url)
      save(submissionId, state)
    }
    const st = state
    const sent = new Map<number, number>()
    const report = () => {
      let total = 0
      for (let n = 1; n <= st.partCount; n++) total += st.etags[n] ? Math.min(st.partSize, file.size - (n - 1) * st.partSize) : (sent.get(n) ?? 0)
      onProgress(Math.min(total, file.size), file.size)
    }
    report()
    const missing = Array.from({ length: st.partCount }, (_, i) => i + 1).filter((n) => !st.etags[n])
    let next = 0
    const linkFor = async (n: number): Promise<string> => {
      const have = links.get(n)
      if (have) {
        links.delete(n)
        return have
      }
      const batch = missing.slice(missing.indexOf(n), missing.indexOf(n) + BATCH)
      const r = await callFunction<{ parts: Link[] }>('r2-upload', { action: 'parts', submission_id: submissionId, upload_id: st.uploadId, part_numbers: batch })
      for (const l of r.parts) links.set(l.n, l.url)
      const url = links.get(n)
      if (!url) throw new AppError('unknown', 'No upload link was issued for a part. Try again.')
      links.delete(n)
      return url
    }
    const worker = async () => {
      while (next < missing.length) {
        if (signal.aborted) throw new R2NetworkError()
        const n = missing[next++]
        const start = (n - 1) * st.partSize
        const blob = file.slice(start, Math.min(file.size, start + st.partSize))
        for (let attempt = 1; ; attempt++) {
          try {
            st.etags[n] = await putPart(await linkFor(n), blob, (b) => {
              sent.set(n, b)
              report()
            }, signal)
            break
          } catch (e) {
            sent.set(n, 0)
            if (!(e instanceof PartRefused)) throw e
            // A part that keeps failing is treated like a lost connection: the submission stays open and the
            // same file resumes it later. Nothing is withdrawn because one part was refused.
            if (attempt >= PART_TRIES || signal.aborted) throw new R2NetworkError()
            links.delete(n)
            await new Promise((r) => setTimeout(r, 500 * 2 ** attempt))
          }
        }
        save(submissionId, st)
        report()
      }
    }
    // Links are fetched lazily in order by one worker at a time when needed; parts go up in parallel.
    await Promise.all(Array.from({ length: Math.min(PARALLEL, missing.length) }, worker))
    const parts = Array.from({ length: st.partCount }, (_, i) => ({ n: i + 1, etag: st.etags[i + 1] }))
    await callFunction('r2-upload', { action: 'complete', submission_id: submissionId, upload_id: st.uploadId, parts })
    forgetR2Upload(submissionId)
    onProgress(file.size, file.size)
  }

  const start = () => {
    signal.aborted = false
    run = go().then(settle.resolve, (e) => {
      if (!(e instanceof R2NetworkError && signal.aborted)) settle.reject(e)
    })
  }
  start()
  return {
    pause: () => {
      signal.aborted = true
      for (const x of signal.xhrs) x.abort()
    },
    resume: () => {
      void run.then(start)
    },
    done,
  }
}

/** Abandon an upload (the submission is being withdrawn): R2 drops the parts already sent. */
export async function abortR2Upload(submissionId: string): Promise<void> {
  const raw = (() => {
    try {
      return localStorage.getItem(storageKey(submissionId))
    } catch {
      return null
    }
  })()
  forgetR2Upload(submissionId)
  if (!raw) return
  try {
    const { uploadId } = JSON.parse(raw) as Saved
    await callFunction('r2-upload', { action: 'abort', submission_id: submissionId, upload_id: uploadId })
  } catch {
    // best effort: the database's cleanup removes abandoned uploads' objects; R2 lifecycle drops parts
  }
}

/** A 15-minute signed preview link for an R2 submission (reviewers; checked by the database). */
export function r2PreviewUrl(submissionId: string): Promise<{ url: string; expires_in: number }> {
  return callFunction('r2-upload', { action: 'preview', submission_id: submissionId })
}

export type SelfTestResult = { ok: boolean; bucket: string; checks: Array<{ name: string; ok: boolean; detail: string }> }
export const r2SelfTest = () => callFunction<SelfTestResult>('r2-upload', { action: 'selftest' })
