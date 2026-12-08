/*
 * Cloudflare R2 access for temporary video storage (DRAFT for migration 0032; owner decision 7 December 2026).
 *
 * STATUS: prepared only. Not deployed. Needs Owen's approval of 0032 and an R2 bucket.
 *
 * R2 speaks the S3 API. This module signs requests with AWS Signature Version 4 using Web Crypto only, so it
 * runs unchanged in Deno (Edge Functions) and in the Node unit tests (r2.test.mjs). No SDK is needed.
 *
 * Security rules (enforced by the callers and the database, restated here):
 *   - The bucket stays private: no r2.dev URL and no custom domain are enabled.
 *   - A presigned URL is issued only by an Edge Function after the database has authorised the caller for that
 *     exact object key, and it expires quickly (uploads 15 minutes per part, previews 15 minutes).
 *   - Object keys never contain user-supplied text: videos/<course id>/<submission id>/v<version>. The key is
 *     always read from the database (public.r2_upload_target / r2_preview_target), never taken from a browser.
 *   - The R2 secret key lives only in Edge Function secrets; it is never sent to a browser or logged.
 */

export type R2Config = {
  accountId: string
  accessKeyId: string
  secretAccessKey: string
  bucket: string
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
export const VIDEO_KEY = new RegExp(`^videos/(${UUID})/(${UUID})/v([1-9][0-9]{0,3})$`)

/** The only object key AQS uses for a submitted video. Built from ids the database issued, never from a file name. */
export function videoKey(courseId: string, submissionId: string, version: number): string {
  const key = `videos/${courseId.toLowerCase()}/${submissionId.toLowerCase()}/v${version}`
  if (!VIDEO_KEY.test(key)) throw new Error('invalid video key')
  return key
}

/** The course a key belongs to (or null for anything that is not a valid AQS video key). */
export function keyCourse(key: string): string | null {
  return VIDEO_KEY.exec(key)?.[1] ?? null
}

// ------------------------------------------------------------------------------------------- SigV4 primitives

const enc = new TextEncoder()

function hex(bytes: ArrayBuffer | Uint8Array): string {
  return Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? enc.encode(data) : data
  return hex(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
}

async function hmac(key: Uint8Array | string, data: string): Promise<Uint8Array> {
  const raw = typeof key === 'string' ? enc.encode(key) : key
  const k = await crypto.subtle.importKey('raw', raw as Uint8Array<ArrayBuffer>, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(data)))
}

/** RFC 3986 encoding as SigV4 requires (encodeURIComponent leaves !'()* unencoded). */
export function uriEncode(value: string, keepSlash = false): string {
  const out = encodeURIComponent(value).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
  return keepSlash ? out.replace(/%2F/g, '/') : out
}

function amzDate(now: Date): { long: string; short: string } {
  const long = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  return { long, short: long.slice(0, 8) }
}

function canonicalQuery(query: Record<string, string>): string {
  return Object.keys(query)
    .sort()
    .map((k) => `${uriEncode(k)}=${uriEncode(query[k])}`)
    .join('&')
}

async function signingKey(secret: string, date: string, region: string, service: string): Promise<Uint8Array> {
  const kDate = await hmac('AWS4' + secret, date)
  const kRegion = await hmac(kDate, region)
  const kService = await hmac(kRegion, service)
  return hmac(kService, 'aws4_request')
}

export type PresignInput = {
  method: 'GET' | 'PUT' | 'POST' | 'DELETE' | 'HEAD'
  host: string
  /** Absolute path, already in its final form (e.g. /bucket/key); encoded here segment by segment. */
  path: string
  region: string
  service: string
  accessKeyId: string
  secretAccessKey: string
  expiresSeconds: number
  now: Date
  /** Extra query parameters signed into the URL (e.g. partNumber and uploadId for UploadPart). */
  query?: Record<string, string>
}

/** A query-string presigned URL (SigV4, UNSIGNED-PAYLOAD, only the host header signed). */
export async function presignUrl(input: PresignInput): Promise<string> {
  if (!Number.isInteger(input.expiresSeconds) || input.expiresSeconds < 1 || input.expiresSeconds > 604800) {
    throw new Error('expiry must be 1 second to 7 days')
  }
  const { long, short } = amzDate(input.now)
  const scope = `${short}/${input.region}/${input.service}/aws4_request`
  const query: Record<string, string> = {
    ...(input.query ?? {}),
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${input.accessKeyId}/${scope}`,
    'X-Amz-Date': long,
    'X-Amz-Expires': String(input.expiresSeconds),
    'X-Amz-SignedHeaders': 'host',
  }
  const path = uriEncode(input.path, true)
  const canonical = [input.method, path, canonicalQuery(query), `host:${input.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n')
  const toSign = ['AWS4-HMAC-SHA256', long, scope, await sha256Hex(canonical)].join('\n')
  const signature = hex(await hmac(await signingKey(input.secretAccessKey, short, input.region, input.service), toSign))
  return `https://${input.host}${path}?${canonicalQuery(query)}&X-Amz-Signature=${signature}`
}

export type SignedRequestInput = Omit<PresignInput, 'expiresSeconds'> & {
  headers?: Record<string, string>
  body?: Uint8Array | string
}

/** Header-signed request (Authorization header), used by the server-side worker. Returns url and headers. */
export async function signRequest(input: SignedRequestInput): Promise<{ url: string; headers: Record<string, string> }> {
  const { long, short } = amzDate(input.now)
  const scope = `${short}/${input.region}/${input.service}/aws4_request`
  const payloadHash = input.body === undefined ? await sha256Hex('') : await sha256Hex(input.body)
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(input.headers ?? {})) headers[k.toLowerCase()] = v.trim()
  headers['host'] = input.host
  headers['x-amz-date'] = long
  headers['x-amz-content-sha256'] = payloadHash
  const names = Object.keys(headers).sort()
  const canonicalHeaders = names.map((n) => `${n}:${headers[n]}\n`).join('')
  const signedHeaders = names.join(';')
  const path = uriEncode(input.path, true)
  const query = canonicalQuery(input.query ?? {})
  const canonical = [input.method, path, query, canonicalHeaders, signedHeaders, payloadHash].join('\n')
  const toSign = ['AWS4-HMAC-SHA256', long, scope, await sha256Hex(canonical)].join('\n')
  const signature = hex(await hmac(await signingKey(input.secretAccessKey, short, input.region, input.service), toSign))
  const out: Record<string, string> = { ...headers }
  delete out['host']
  out['authorization'] = `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  return { url: `https://${input.host}${path}${query ? '?' + query : ''}`, headers: out }
}

// ------------------------------------------------------------------------------------------- R2 helpers

export const PRESIGN_SECONDS = 15 * 60
/** Browser multipart part size: 10 MiB (R2 needs at least 5 MiB for every part but the last). */
export const UPLOAD_PART_BYTES = 10 * 1024 * 1024
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024

function r2Host(cfg: R2Config): string {
  if (!/^[0-9a-f]{32}$/.test(cfg.accountId)) throw new Error('invalid R2 account id')
  return `${cfg.accountId}.r2.cloudflarestorage.com`
}

function objectPath(cfg: R2Config, key: string): string {
  if (!VIDEO_KEY.test(key)) throw new Error('invalid video key')
  return `/${cfg.bucket}/${key}`
}

/** A presigned URL for one part of a multipart upload (the browser PUTs the bytes). */
export async function presignUploadPart(cfg: R2Config, key: string, uploadId: string, partNumber: number, now: Date): Promise<string> {
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) throw new Error('invalid part number')
  return presignUrl({
    method: 'PUT', host: r2Host(cfg), path: objectPath(cfg, key), region: 'auto', service: 's3',
    accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, expiresSeconds: PRESIGN_SECONDS, now,
    query: { partNumber: String(partNumber), uploadId },
  })
}

/** A presigned URL for AQS reviewers to preview a submitted video (15 minutes). */
export async function presignPreview(cfg: R2Config, key: string, now: Date): Promise<string> {
  return presignUrl({
    method: 'GET', host: r2Host(cfg), path: objectPath(cfg, key), region: 'auto', service: 's3',
    accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, expiresSeconds: PRESIGN_SECONDS, now,
  })
}

/** A header-signed server request on one video object (create/complete/abort multipart, ranged GET, delete). */
export async function signObjectRequest(
  cfg: R2Config,
  key: string,
  method: SignedRequestInput['method'],
  now: Date,
  extra: { query?: Record<string, string>; headers?: Record<string, string>; body?: Uint8Array | string } = {},
): Promise<{ url: string; headers: Record<string, string> }> {
  return signRequest({
    method, host: r2Host(cfg), path: objectPath(cfg, key), region: 'auto', service: 's3',
    accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, now, ...extra,
  })
}
