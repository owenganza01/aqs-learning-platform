/*
 * r2-upload request handling (migration 0032). Pure: the database and R2 calls are injected, so handle.test.mjs
 * runs it with fakes.
 *
 * POST { action: 'start', submission_id }
 *        -> { upload_id, part_size, part_count, parts: [{ n, url }] }   (first parts; ask for more with 'parts')
 *    | { action: 'parts', submission_id, upload_id, part_numbers: [n, ...] }  -> { parts: [{ n, url }] }
 *    | { action: 'complete', submission_id, upload_id, parts: [{ n, etag }] } -> { ok: true }
 *        (after R2 assembles the parts, the object's size is read back from R2 and recorded in the database
 *         with the service key: public.r2_mark_uploaded refuses a size that differs from the declared one)
 *    | { action: 'abort', submission_id, upload_id }                         -> { ok: true }
 *    | { action: 'preview', submission_id }                                  -> { url, expires_in }
 *
 * Organisation isolation: the R2 object key is ALWAYS read from the database as the signed-in person
 * (public.r2_upload_target / public.r2_preview_target). A key, bucket or path sent by the browser is
 * ignored. The database refuses anyone who may not use that submission, with the same answer whether or
 * not it exists. Each signed link is for one object (and one part), on the private R2 address, for 15
 * minutes. The R2 secret key never leaves the Edge Function.
 */
import { FunctionError, fromDbError, isUuid } from '../_shared/core.ts'
import { PRESIGN_SECONDS, UPLOAD_PART_BYTES, VIDEO_KEY } from '../_shared/r2.ts'

export type Target = { r2Key: string; bytesTotal: number; contentType: string }
export type DbError = { code?: string; message?: string }

export type Deps = {
  db: {
    uploadTarget: (submissionId: string) => Promise<{ data: Target | null; error: DbError | null }>
    /** Service role: record that R2 holds the complete file, with the size R2 reports. */
    markUploaded: (submissionId: string, sizeBytes: number) => Promise<{ error: DbError | null }>
    previewTarget: (submissionId: string) => Promise<{ data: string | null; error: DbError | null }>
  }
  r2: {
    createMultipart: (key: string, contentType: string) => Promise<string>
    presignPart: (key: string, uploadId: string, partNumber: number) => Promise<string>
    complete: (key: string, uploadId: string, parts: Array<{ n: number; etag: string }>) => Promise<void>
    abort: (key: string, uploadId: string) => Promise<void>
    /** The stored object's size (HEAD), or null when it does not exist. */
    size: (key: string) => Promise<number | null>
    presignPreview: (key: string) => Promise<string>
  }
}

const FIRST_PARTS = 10
const MAX_PARTS_PER_CALL = 50
const UPLOAD_ID = /^[A-Za-z0-9._~+/=-]{1,1024}$/
const ETAG = /^"?[A-Za-z0-9-]{1,100}"?$/

function invalid(message = 'Please check the request.'): never {
  throw new FunctionError('invalid', message)
}

function partCount(bytes: number): number {
  return Math.max(1, Math.ceil(bytes / UPLOAD_PART_BYTES))
}

async function target(deps: Deps, submissionId: string): Promise<Target> {
  const { data, error } = await deps.db.uploadTarget(submissionId)
  if (error) throw fromDbError(error)
  if (!data || !VIDEO_KEY.test(data.r2Key)) throw new FunctionError('unavailable', 'This upload cannot be continued.')
  return data
}

function uploadId(body: Record<string, unknown>): string {
  const value = body.upload_id
  if (typeof value !== 'string' || !UPLOAD_ID.test(value)) invalid()
  return value
}

export async function handle(body: Record<string, unknown>, deps: Deps): Promise<unknown> {
  const action = body.action
  const submissionId = body.submission_id
  if (!isUuid(submissionId)) invalid()

  switch (action) {
    case 'start': {
      const t = await target(deps, submissionId)
      const id = await deps.r2.createMultipart(t.r2Key, t.contentType)
      const count = partCount(t.bytesTotal)
      const parts = []
      for (let n = 1; n <= Math.min(FIRST_PARTS, count); n++) parts.push({ n, url: await deps.r2.presignPart(t.r2Key, id, n) })
      return { upload_id: id, part_size: UPLOAD_PART_BYTES, part_count: count, parts }
    }
    case 'parts': {
      const id = uploadId(body)
      const numbers = body.part_numbers
      if (!Array.isArray(numbers) || numbers.length < 1 || numbers.length > MAX_PARTS_PER_CALL) invalid()
      const t = await target(deps, submissionId)
      const count = partCount(t.bytesTotal)
      const unique = [...new Set(numbers)]
      if (unique.length !== numbers.length || unique.some((n) => !Number.isInteger(n) || n < 1 || n > count)) invalid()
      const parts = []
      for (const n of unique as number[]) parts.push({ n, url: await deps.r2.presignPart(t.r2Key, id, n) })
      return { parts }
    }
    case 'complete': {
      const id = uploadId(body)
      const parts = body.parts
      const t = await target(deps, submissionId)
      const count = partCount(t.bytesTotal)
      if (!Array.isArray(parts) || parts.length !== count) invalid('Some parts of the file are missing. Please try the upload again.')
      const clean = parts.map((p, i) => {
        const part = p as { n?: unknown; etag?: unknown }
        if (part?.n !== i + 1 || typeof part.etag !== 'string' || !ETAG.test(part.etag)) invalid()
        return { n: i + 1, etag: part.etag }
      })
      try {
        await deps.r2.complete(t.r2Key, id, clean)
      } catch (error) {
        // A repeated "complete" (the browser stopped after R2 assembled the file) finds no upload any more:
        // accept it when R2 already holds the whole file; anything else is a real failure.
        if ((await deps.r2.size(t.r2Key)) !== t.bytesTotal) throw error
      }
      const size = await deps.r2.size(t.r2Key)
      if (size === null) throw new FunctionError('unavailable', 'The video store did not keep the file. Please try the upload again.')
      const { error } = await deps.db.markUploaded(submissionId, size)
      if (error) throw fromDbError(error)
      return { ok: true }
    }
    case 'abort': {
      const id = uploadId(body)
      const t = await target(deps, submissionId)
      await deps.r2.abort(t.r2Key, id)
      return { ok: true }
    }
    case 'preview': {
      const { data, error } = await deps.db.previewTarget(submissionId)
      if (error) throw fromDbError(error)
      if (!data || !VIDEO_KEY.test(data)) throw new FunctionError('unavailable', 'This video cannot be previewed.')
      return { url: await deps.r2.presignPreview(data), expires_in: PRESIGN_SECONDS }
    }
    default:
      invalid()
  }
}
