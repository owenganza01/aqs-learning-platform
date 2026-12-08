/*
 * r2-upload (DRAFT for migration 0032): signed R2 links for submitting and previewing lesson videos.
 * NOT deployed. Needs Owen's approval of 0032 and an R2 bucket. Request handling: handle.ts (unit-tested).
 *
 * Environment variables (names only): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET,
 * ALLOWED_ORIGINS, SUPABASE_URL and the publishable key (for the caller's client).
 * The R2 secret key is used only here to sign; it is never returned or logged.
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.117.3'
import { FunctionError } from '../_shared/core.ts'
import { callerClient, serve } from '../_shared/http.ts'
import { presignPreview, presignUploadPart, signObjectRequest, type R2Config } from '../_shared/r2.ts'
import { handle, type Target } from './handle.ts'

function config(): R2Config {
  const cfg = {
    accountId: (Deno.env.get('R2_ACCOUNT_ID') ?? '').trim(),
    accessKeyId: (Deno.env.get('R2_ACCESS_KEY_ID') ?? '').trim(),
    secretAccessKey: Deno.env.get('R2_SECRET_ACCESS_KEY') ?? '',
    bucket: (Deno.env.get('R2_BUCKET') ?? '').trim(),
  }
  if (!cfg.accountId || !cfg.accessKeyId || !cfg.secretAccessKey || !/^[a-z0-9-]{3,63}$/.test(cfg.bucket)) {
    throw new FunctionError('unavailable', 'This service is not configured.')
  }
  return cfg
}

async function r2Fetch(cfg: R2Config, key: string, method: 'POST' | 'DELETE', query: Record<string, string>, body?: string) {
  const signed = await signObjectRequest(cfg, key, method, new Date(), { query, body, headers: body ? { 'content-type': 'application/xml' } : {} })
  const res = await fetch(signed.url, { method, headers: signed.headers, body })
  if (!res.ok) throw new FunctionError('unavailable', 'The video store is not available. Please try again.')
  return res.text()
}

serve(async (req, body) => {
  const cfg = config()
  let caller: SupabaseClient | undefined
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await (caller ??= await callerClient(req)).rpc(fn, args)
    return { data, error }
  }
  return handle(body, {
    db: {
      uploadTarget: async (id) => {
        const { data, error } = await rpc('r2_upload_target', { p_submission: id })
        const row = Array.isArray(data) ? data[0] : null
        return { data: row ? ({ r2Key: row.r2_key, bytesTotal: Number(row.bytes_total), contentType: row.content_type } as Target) : null, error }
      },
      previewTarget: async (id) => {
        const { data, error } = await rpc('r2_preview_target', { p_submission: id })
        return { data: typeof data === 'string' ? data : null, error }
      },
    },
    r2: {
      createMultipart: async (key) => {
        const xml = await r2Fetch(cfg, key, 'POST', { uploads: '' })
        const id = /<UploadId>([^<]+)<\/UploadId>/.exec(xml)?.[1]
        if (!id) throw new FunctionError('unavailable', 'The video store is not available. Please try again.')
        return id
      },
      presignPart: (key, uploadId, n) => presignUploadPart(cfg, key, uploadId, n, new Date()),
      complete: async (key, uploadId, parts) => {
        const xml = `<CompleteMultipartUpload>${parts.map((p) => `<Part><PartNumber>${p.n}</PartNumber><ETag>${p.etag}</ETag></Part>`).join('')}</CompleteMultipartUpload>`
        await r2Fetch(cfg, key, 'POST', { uploadId }, xml)
      },
      abort: async (key, uploadId) => {
        await r2Fetch(cfg, key, 'DELETE', { uploadId })
      },
      presignPreview: (key) => presignPreview(cfg, key, new Date()),
    },
  })
})
