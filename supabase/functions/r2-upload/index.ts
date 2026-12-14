/*
 * r2-upload (migration 0032): signed R2 links for submitting and previewing lesson videos, and the R2
 * connectivity self-test. Request handling: handle.ts and selftest.ts (unit-tested).
 *
 * Environment variables (names only; set as Supabase Edge Function secrets, never in Render or the browser):
 *   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, ALLOWED_ORIGINS,
 *   SUPABASE_URL, the publishable key (for the caller's client) and the secret key (for r2_mark_uploaded).
 * The R2 secret key is used only here to sign; it is never returned or logged.
 *
 * Every request needs a signed-in person (the session is checked by callerClient). Uploads and previews are
 * authorised by the database as that person; the self-test only for Platform Admins (r2_selftest_allowed).
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.117.3'
import { FunctionError } from '../_shared/core.ts'
import { adminClient, callerClient, serve } from '../_shared/http.ts'
import { presignPreview, presignUploadPart, signObjectRequest, type R2Config } from '../_shared/r2.ts'
import { handle, type Target } from './handle.ts'
import { runSelfTest } from './selftest.ts'

function config(): R2Config {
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

async function r2Fetch(cfg: R2Config, key: string, method: 'POST' | 'DELETE' | 'HEAD', query: Record<string, string>, body?: string) {
  const signed = await signObjectRequest(cfg, key, method, new Date(), { query, body, headers: body ? { 'content-type': 'application/xml' } : {} })
  return fetch(signed.url, { method, headers: signed.headers, body })
}

async function r2Text(cfg: R2Config, key: string, method: 'POST' | 'DELETE', query: Record<string, string>, body?: string) {
  const res = await r2Fetch(cfg, key, method, query, body)
  const text = await res.text()
  if (!res.ok) throw new FunctionError('unavailable', 'The video store is not available. Please try again.')
  return text
}

serve(async (req, body) => {
  const caller: SupabaseClient = await callerClient(req)
  const cfg = config()

  if (body.action === 'selftest') {
    const { data, error } = await caller.rpc('r2_selftest_allowed')
    if (error || data !== true) throw new FunctionError('forbidden', 'You do not have permission to do that.')
    const result = await runSelfTest(cfg, {
      fetch: (url, init) => fetch(url, init as RequestInit),
      now: () => new Date(),
      randomUuid: () => crypto.randomUUID(),
      randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
      siteOrigin: Deno.env.get('SITE_URL') ?? '',
    })
    console.log('r2 selftest', result.ok ? 'passed' : 'failed', result.checks.map((c) => (c.ok ? 1 : 0)).join(''))
    return result
  }

  return handle(body, {
    db: {
      uploadTarget: async (id) => {
        const { data, error } = await caller.rpc('r2_upload_target', { p_submission: id })
        const row = Array.isArray(data) ? data[0] : null
        return { data: row ? ({ r2Key: row.r2_key, bytesTotal: Number(row.bytes_total), contentType: row.content_type } as Target) : null, error }
      },
      // Only after the caller was authorised for this submission (uploadTarget) and R2 confirmed the object.
      markUploaded: async (id, size) => {
        const { error } = await adminClient().rpc('r2_mark_uploaded', { p_submission: id, p_size_bytes: size })
        return { error }
      },
      previewTarget: async (id) => {
        const { data, error } = await caller.rpc('r2_preview_target', { p_submission: id })
        return { data: typeof data === 'string' ? data : null, error }
      },
    },
    r2: {
      createMultipart: async (key, contentType) => {
        const signed = await signObjectRequest(cfg, key, 'POST', new Date(), { query: { uploads: '' }, headers: { 'content-type': contentType } })
        const res = await fetch(signed.url, { method: 'POST', headers: signed.headers })
        const xml = await res.text()
        const id = res.ok ? /<UploadId>([^<]+)<\/UploadId>/.exec(xml)?.[1] : undefined
        if (!id) throw new FunctionError('unavailable', 'The video store is not available. Please try again.')
        return id
      },
      presignPart: (key, uploadId, n) => presignUploadPart(cfg, key, uploadId, n, new Date()),
      complete: async (key, uploadId, parts) => {
        const xml = `<CompleteMultipartUpload>${parts.map((p) => `<Part><PartNumber>${p.n}</PartNumber><ETag>${p.etag}</ETag></Part>`).join('')}</CompleteMultipartUpload>`
        await r2Text(cfg, key, 'POST', { uploadId }, xml)
      },
      abort: async (key, uploadId) => {
        await r2Text(cfg, key, 'DELETE', { uploadId })
      },
      size: async (key) => {
        const res = await r2Fetch(cfg, key, 'HEAD', {})
        await res.body?.cancel()
        if (res.status === 404) return null
        if (!res.ok) throw new FunctionError('unavailable', 'The video store is not available. Please try again.')
        const n = Number(res.headers.get('content-length'))
        return Number.isFinite(n) ? n : null
      },
      presignPreview: (key) => presignPreview(cfg, key, new Date()),
    },
  })
})
