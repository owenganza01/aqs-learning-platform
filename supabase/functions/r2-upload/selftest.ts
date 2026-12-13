/*
 * R2 connectivity self-test (0032). Run by a Platform Admin through the deployed r2-upload Edge Function
 * ({ action: 'selftest' }), so the R2 keys are tested where they live (Edge Function secrets) and never leave it.
 *
 * Checks, in order:
 *   1 upload a 1 KiB test object (a key in the AQS format under an all-zero course id, so it can never be a real video)
 *   2 read it back and compare its SHA-256
 *   3 delete it
 *   4 a second read returns 404
 *   5 an unsigned request for an object is refused (the bucket is not public over the S3 address)
 *   6 the key cannot list the account's buckets (the token is limited to buckets, not the account)
 *   7 the key is refused on another bucket name
 *   8 the key can list its own bucket
 * The result holds pass/fail and HTTP status codes only: never a key, a signature, a signed URL or object data.
 * Pure: the network is injected, so selftest.test.mjs runs it with fakes.
 */
import { sha256Hex, signRequest, videoKey, type R2Config } from '../_shared/r2.ts'

export type SelfTestCheck = { name: string; ok: boolean; detail: string }
export type SelfTestResult = { ok: boolean; bucket: string; checks: SelfTestCheck[] }

type FetchLike = (url: string, init: { method: string; headers?: Record<string, string>; body?: Uint8Array }) => Promise<{
  status: number
  arrayBuffer: () => Promise<ArrayBuffer>
}>

export const SELFTEST_COURSE = '00000000-0000-4000-8000-000000000000'

function errorCode(bytes: Uint8Array): string {
  return /<Code>([A-Za-z]{1,60})<\/Code>/.exec(new TextDecoder().decode(bytes.slice(0, 2048)))?.[1] ?? ''
}

export async function runSelfTest(
  cfg: R2Config,
  deps: { fetch: FetchLike; now: () => Date; randomUuid: () => string; randomBytes: (n: number) => Uint8Array },
): Promise<SelfTestResult> {
  if (!/^[0-9a-f]{32}$/.test(cfg.accountId)) throw new Error('invalid R2 account id')
  const host = `${cfg.accountId}.r2.cloudflarestorage.com`
  const call = async (method: 'GET' | 'PUT' | 'DELETE', path: string, opts: { body?: Uint8Array; query?: Record<string, string> } = {}) => {
    const signed = await signRequest({
      method, host, path, region: 'auto', service: 's3', accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey,
      now: deps.now(), body: opts.body, query: opts.query,
      headers: opts.body ? { 'content-type': 'application/octet-stream' } : {},
    })
    const res = await deps.fetch(signed.url, { method, headers: signed.headers, body: opts.body })
    const bytes = new Uint8Array(await res.arrayBuffer())
    return { status: res.status, bytes, code: res.status >= 300 ? errorCode(bytes) : '' }
  }
  const checks: SelfTestCheck[] = []
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail })

  const key = videoKey(SELFTEST_COURSE, deps.randomUuid(), 1)
  const path = `/${cfg.bucket}/${key}`
  const payload = deps.randomBytes(1024)
  const digest = await sha256Hex(payload)

  const put = await call('PUT', path, { body: payload })
  add('upload a 1 KiB test object', put.status === 200, `HTTP ${put.status} ${put.code}`.trim())
  const get = await call('GET', path)
  const same = get.status === 200 && (await sha256Hex(get.bytes)) === digest
  add('read it back; contents identical (SHA-256)', same, `HTTP ${get.status}, ${get.bytes.length} bytes`)
  const del = await call('DELETE', path)
  add('delete it', del.status === 204 || del.status === 200, `HTTP ${del.status}`)
  const gone = await call('GET', path)
  add('it is gone after the delete', gone.status === 404, `HTTP ${gone.status} ${gone.code}`.trim())
  const anon = await deps.fetch(`https://${host}${path}`, { method: 'GET' })
  await anon.arrayBuffer()
  add('an unsigned (anonymous) request is refused', anon.status >= 400 && anon.status !== 404, `HTTP ${anon.status}`)
  const list = await call('GET', '/')
  add("the key cannot list the account's buckets", list.status === 401 || list.status === 403, `HTTP ${list.status} ${list.code}`.trim())
  const other = await call('GET', `/aqs-zz-scope-probe-${[...deps.randomBytes(4)].map((b) => b.toString(16).padStart(2, '0')).join('')}`, {
    query: { 'list-type': '2', 'max-keys': '1' },
  })
  add('the key is refused on another bucket', other.status === 401 || other.status === 403, `HTTP ${other.status} ${other.code}`.trim())
  const own = await call('GET', `/${cfg.bucket}`, { query: { 'list-type': '2', 'max-keys': '1' } })
  add('the key can list its own bucket', own.status === 200, `HTTP ${own.status} ${own.code}`.trim())

  return { ok: checks.every((c) => c.ok), bucket: cfg.bucket, checks }
}
