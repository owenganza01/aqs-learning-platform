// Unit tests for the R2 connectivity self-test (0032). A fake R2 in memory; no network, no real keys.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runSelfTest, SELFTEST_COURSE } from './selftest.ts'

const CFG = { accountId: 'e24d46b66a05c07a11810bb5b58274a8', accessKeyId: 'AKIDEXAMPLE0000000001', secretAccessKey: 'fake-secret-for-tests-only-0000000000000', bucket: 'aqs-staging-video-uploads' }

const SITE = 'https://aqs-learning-staging.onrender.com'

function fakeR2({ publicBucket = false, accountWide = false, corrupt = false, corsOrigins = [SITE] } = {}) {
  const objects = new Map()
  const seen = []
  const fetch = async (url, init) => {
    const u = new URL(url)
    const signed = Boolean(init.headers?.authorization)
    seen.push({ method: init.method, path: u.pathname, signed, headers: init.headers ?? {} })
    const reply = (status, body = new Uint8Array(), headers = {}) => ({
      status,
      arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
      headers: { get: (n) => headers[n.toLowerCase()] ?? null },
    })
    if (init.method === 'OPTIONS') {
      // R2 answers a CORS preflight from the bucket's CORS rule, without a signature.
      const origin = init.headers?.origin
      const match = corsOrigins.includes('*') ? '*' : corsOrigins.includes(origin) ? origin : null
      if (!match || init.headers?.['access-control-request-method'] !== 'PUT') return reply(403)
      return reply(200, new Uint8Array(), {
        'access-control-allow-origin': match,
        'access-control-allow-methods': 'PUT, GET, HEAD',
        'access-control-allow-headers': 'content-type',
      })
    }
    const xml = (status, code) => reply(status, new TextEncoder().encode(`<Error><Code>${code}</Code></Error>`))
    if (!signed && !publicBucket) return xml(400, 'InvalidArgument')
    const [, bucket, ...rest] = u.pathname.split('/')
    const key = rest.join('/')
    if (u.pathname === '/') return accountWide ? reply(200) : xml(403, 'AccessDenied')
    if (bucket !== CFG.bucket) return xml(403, 'AccessDenied')
    if (!key) return reply(200, new TextEncoder().encode('<ListBucketResult/>'))
    if (init.method === 'PUT') { objects.set(key, corrupt ? new Uint8Array([1, 2, 3]) : init.body); return reply(200) }
    if (init.method === 'GET') return objects.has(key) ? reply(200, objects.get(key)) : xml(404, 'NoSuchKey')
    if (init.method === 'DELETE') { objects.delete(key); return reply(204) }
    return xml(400, 'Unsupported')
  }
  return { fetch, seen, objects }
}

const deps = (r2) => ({
  fetch: r2.fetch,
  now: () => new Date('2026-12-13T10:00:00Z'),
  randomUuid: () => '9b2f6a1e-7c34-4d0a-9e8b-1f2a3b4c5d6e',
  randomBytes: (n) => new Uint8Array(n).map((_, i) => (i * 7) % 256),
  siteOrigin: SITE,
})

test('a correctly configured, bucket-scoped key passes all ten checks and leaves nothing behind', async () => {
  const r2 = fakeR2()
  const result = await runSelfTest(CFG, deps(r2))
  assert.equal(result.ok, true, JSON.stringify(result.checks))
  assert.equal(result.checks.length, 10)
  assert.equal(r2.objects.size, 0, 'the test object was deleted')
  const put = r2.seen.find((c) => c.method === 'PUT')
  assert.match(put.path, new RegExp(`^/${CFG.bucket}/videos/${SELFTEST_COURSE}/[0-9a-f-]{36}/v1$`), 'the test key can never be a real course video')
})

test('the result never contains a key, a signature or a signed URL', async () => {
  const text = JSON.stringify(await runSelfTest(CFG, deps(fakeR2())))
  for (const secret of [CFG.accessKeyId, CFG.secretAccessKey, 'Signature', 'X-Amz', 'Credential', 'https://']) assert.ok(!text.includes(secret), secret)
})

test('a public bucket, an account-wide key or a corrupted read each fail their own check', async () => {
  const pub = await runSelfTest(CFG, deps(fakeR2({ publicBucket: true })))
  assert.equal(pub.ok, false)
  assert.equal(pub.checks.find((c) => /unsigned/.test(c.name)).ok, false)
  const wide = await runSelfTest(CFG, deps(fakeR2({ accountWide: true })))
  assert.equal(wide.checks.find((c) => /account's buckets/.test(c.name)).ok, false)
  const bad = await runSelfTest(CFG, deps(fakeR2({ corrupt: true })))
  assert.equal(bad.checks.find((c) => /read it back/.test(c.name)).ok, false)
})

test('requests are signed for the R2 host with the S3 service and region auto', async () => {
  const r2 = fakeR2()
  await runSelfTest(CFG, deps(r2))
  const signed = r2.seen.filter((c) => c.signed)
  assert.ok(signed.length >= 7)
  for (const c of signed) assert.match(c.headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE0000000001\/20261213\/auto\/s3\/aws4_request, /)
})

test('CORS: a missing rule, a rule for another site, or a rule open to every site each fail', async () => {
  const cors = (result) => result.checks.filter((c) => c.name.startsWith('CORS'))
  const none = await runSelfTest(CFG, deps(fakeR2({ corsOrigins: [] })))
  assert.equal(none.ok, false)
  assert.deepEqual(cors(none).map((c) => c.ok), [false, true])
  const other = await runSelfTest(CFG, deps(fakeR2({ corsOrigins: ['https://example.org'] })))
  assert.deepEqual(cors(other).map((c) => c.ok), [false, true])
  const open = await runSelfTest(CFG, deps(fakeR2({ corsOrigins: ['*'] })))
  assert.equal(open.ok, false)
  assert.deepEqual(cors(open).map((c) => c.ok), [true, false])
})

test('CORS: the preflight is unsigned, comes from the site origin and asks for PUT with content-type', async () => {
  const r2 = fakeR2()
  await runSelfTest(CFG, deps(r2))
  const pre = r2.seen.filter((c) => c.method === 'OPTIONS')
  assert.equal(pre.length, 2)
  assert.equal(pre[0].signed, false)
  assert.equal(pre[0].headers.origin, SITE)
  assert.equal(pre[0].headers['access-control-request-method'], 'PUT')
  assert.equal(pre[0].headers['access-control-request-headers'], 'content-type')
  assert.notEqual(pre[1].headers.origin, SITE)
})

test('CORS: without SITE_URL both CORS checks fail instead of passing silently', async () => {
  const result = await runSelfTest(CFG, { ...deps(fakeR2()), siteOrigin: '' })
  assert.equal(result.ok, false)
  assert.deepEqual(result.checks.slice(8).map((c) => [c.ok, c.detail]), [[false, 'SITE_URL is not set'], [false, 'SITE_URL is not set']])
})
