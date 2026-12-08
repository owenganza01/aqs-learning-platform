// Unit tests for the R2 signing module (DRAFT for 0032). No network. Run:
// node --experimental-strip-types --test supabase/functions/_shared/r2.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keyCourse, presignPreview, presignUploadPart, presignUrl, signObjectRequest, signRequest, VIDEO_KEY, videoKey } from './r2.ts'

const AWS = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' }
const DAY = new Date('2013-05-24T00:00:00Z')

test('presigned URL matches the AWS Signature Version 4 published example', async () => {
  const url = await presignUrl({ method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', region: 'us-east-1', service: 's3', ...AWS, expiresSeconds: 86400, now: DAY })
  assert.match(url, /X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404$/)
  assert.match(url, /X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request/)
})

test('header-signed ranged GET matches the AWS published example', async () => {
  const { headers } = await signRequest({ method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', region: 'us-east-1', service: 's3', ...AWS, now: DAY, headers: { Range: 'bytes=0-9' } })
  assert.equal(headers.authorization,
    'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41')
})

const ORG = '11111111-1111-4111-8111-111111111111'
const SUB = '22222222-2222-4222-8222-222222222222'
const CFG = { accountId: 'a'.repeat(32), accessKeyId: 'k', secretAccessKey: 's', bucket: 'aqs-staging-videos' }

test('object keys are built only from ids and carry the owning course', () => {
  const key = videoKey(ORG, SUB, 3)
  assert.equal(key, `videos/${ORG}/${SUB}/v3`)
  assert.equal(keyCourse(key), ORG)
  for (const bad of ['../etc/passwd', `videos/${ORG}/${SUB}/v3/../x`, `videos/${ORG}/${SUB}/my video.mp4`, `videos/${ORG}/${SUB}/v0`, '']) {
    assert.equal(VIDEO_KEY.test(bad), false, bad)
    assert.equal(keyCourse(bad), null)
  }
  assert.throws(() => videoKey('not-a-uuid', SUB, 1))
})

test('upload-part and preview URLs: private S3 host only, 15 minutes, invalid keys and parts refused', async () => {
  const now = new Date('2026-12-07T04:00:00Z')
  const part = await presignUploadPart(CFG, videoKey(ORG, SUB, 1), 'upload-1', 7, now)
  assert.ok(part.startsWith(`https://${'a'.repeat(32)}.r2.cloudflarestorage.com/aqs-staging-videos/videos/`))
  assert.match(part, /partNumber=7/); assert.match(part, /uploadId=upload-1/); assert.match(part, /X-Amz-Expires=900/)
  assert.ok(!part.includes('r2.dev'))
  assert.match(await presignPreview(CFG, videoKey(ORG, SUB, 1), now), /X-Amz-Expires=900/)
  await assert.rejects(() => presignUploadPart(CFG, 'videos/../other', 'u', 1, now))
  await assert.rejects(() => presignUploadPart(CFG, videoKey(ORG, SUB, 1), 'u', 0, now))
  await assert.rejects(() => presignUploadPart(CFG, videoKey(ORG, SUB, 1), 'u', 10001, now))
  await assert.rejects(() => presignUploadPart({ ...CFG, accountId: 'evil.example.com/' }, videoKey(ORG, SUB, 1), 'u', 1, now))
  const del = await signObjectRequest(CFG, videoKey(ORG, SUB, 1), 'DELETE', now)
  assert.match(del.headers.authorization, /^AWS4-HMAC-SHA256 Credential=k\/20261207\/auto\/s3\/aws4_request/)
  assert.ok(!JSON.stringify(del).includes('"s"'), 'the secret key never appears in a request')
})
