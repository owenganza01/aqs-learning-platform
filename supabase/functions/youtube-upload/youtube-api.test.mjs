// Unit tests for the YouTube Data API client (0032). A fake fetch; no network, no real tokens.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accessToken, lazyYoutubeClient, youtubeClient, UPLOAD_URL } from './youtube-api.ts'
import { AuthError, PermanentError, QuotaError, TransientError } from './worker.ts'

const AQS = 'UCaqsAQSaqsAQSaqsAQSaqs1'
const SESSION = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc'
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

function fake(routes) {
  const calls = []
  const f = async (url, init) => {
    calls.push({ url, ...init })
    for (const [match, reply] of routes) if (match(url, init)) return typeof reply === 'function' ? reply(url, init) : reply
    throw new Error('unexpected ' + init.method + ' ' + url)
  }
  return { f, calls }
}

test('access token: a refused refresh token is an AuthError (reconnect), a good one returns the access token', async () => {
  const ok = fake([[(u) => u.includes('oauth2'), json(200, { access_token: 'ya29.token' })]])
  assert.equal(await accessToken(ok.f, { id: 'cid', secret: 'cs' }, 'rt'), 'ya29.token')
  assert.match(ok.calls[0].body, /grant_type=refresh_token/)
  const bad = fake([[(u) => u.includes('oauth2'), json(400, { error: 'invalid_grant' })]])
  await assert.rejects(() => accessToken(bad.f, { id: 'cid', secret: 'cs' }, 'rt'), AuthError)
})

test('the upload session asks for Unlisted, not made for kids, embeddable, with the exact size and type', async () => {
  const { f, calls } = fake([[(u) => u === UPLOAD_URL, new Response(null, { status: 200, headers: { location: SESSION } })]])
  const uri = await youtubeClient(f, 'tok', AQS).createSession({ title: 'Lecture one', description: 'd', bytesTotal: 1234, contentType: 'video/mp4' })
  assert.equal(uri, SESSION)
  const sent = JSON.parse(calls[0].body)
  assert.deepEqual(sent.status, { privacyStatus: 'unlisted', selfDeclaredMadeForKids: false, embeddable: true })
  assert.equal(calls[0].headers['x-upload-content-length'], '1234')
  assert.equal(calls[0].headers['x-upload-content-type'], 'video/mp4')
  assert.equal(calls[0].headers.authorization, 'Bearer tok')
})

test('a session address that is not YouTube\'s upload address is never used', async () => {
  const { f } = fake([[() => true, new Response(null, { status: 200, headers: { location: 'https://evil.example/upload' } })]])
  await assert.rejects(() => youtubeClient(f, 'tok', AQS).createSession({ title: 't', description: 'd', bytesTotal: 1, contentType: 'video/mp4' }), TransientError)
})

test('resumable answers: 308 with and without Range, 200 with the id, 404 or 410 when the session is gone', async () => {
  const yt = (reply) => youtubeClient(fake([[() => true, reply]]).f, 'tok', AQS)
  assert.deepEqual(await yt(new Response(null, { status: 308, headers: { range: 'bytes=0-8388607' } })).queryOffset(SESSION, 9e6), { kind: 'incomplete', received: 8388608 })
  assert.deepEqual(await yt(new Response(null, { status: 308 })).queryOffset(SESSION, 9e6), { kind: 'incomplete', received: 0 })
  assert.deepEqual(await yt(json(200, { id: 'abcdefghijk' })).putChunk(SESSION, new Uint8Array(10), 0, 10), { kind: 'complete', videoId: 'abcdefghijk' })
  assert.deepEqual(await yt(new Response(null, { status: 410 })).queryOffset(SESSION, 10), { kind: 'expired' })
})

test('chunks carry the exact Content-Range', async () => {
  const { f, calls } = fake([[() => true, new Response(null, { status: 308, headers: { range: 'bytes=0-19' } })]])
  await youtubeClient(f, 'tok', AQS).putChunk(SESSION, new Uint8Array(10), 10, 100)
  assert.equal(calls[0].headers['content-range'], 'bytes 10-19/100')
})

test('errors map to the worker\'s kinds: quota, auth, permanent, temporary', async () => {
  const err = (status, reason) => json(status, { error: { errors: [{ reason }], message: reason } })
  const yt = (reply) => youtubeClient(fake([[() => true, reply]]).f, 'tok', AQS)
  await assert.rejects(() => yt(err(403, 'quotaExceeded')).status('abcdefghijk'), QuotaError)
  await assert.rejects(() => yt(err(403, 'uploadLimitExceeded')).putChunk(SESSION, new Uint8Array(1), 0, 1), QuotaError)
  await assert.rejects(() => yt(err(401, 'authError')).status('abcdefghijk'), AuthError)
  await assert.rejects(() => yt(err(400, 'invalidTitle')).status('abcdefghijk'), PermanentError)
  await assert.rejects(() => yt(err(503, 'backendError')).status('abcdefghijk'), TransientError)
  const down = youtubeClient(async () => { throw new TypeError('fetch failed') }, 'tok', AQS)
  await assert.rejects(() => down.status('abcdefghijk'), TransientError)
})

test('status reads channel, privacy, upload and processing state', async () => {
  const body = { items: [{ snippet: { channelId: AQS }, status: { privacyStatus: 'unlisted', uploadStatus: 'processed' }, processingDetails: { processingStatus: 'succeeded' } }] }
  const s = await youtubeClient(fake([[(u) => u.includes('/videos?part=snippet,status,processingDetails&id=abcdefghijk'), json(200, body)]]).f, 'tok', AQS).status('abcdefghijk')
  assert.deepEqual(s, { channelId: AQS, privacyStatus: 'unlisted', uploadStatus: 'processed', processing: 'succeeded' })
  assert.equal(await youtubeClient(fake([[() => true, json(200, { items: [] })]]).f, 'tok', AQS).status('abcdefghijk'), null)
})

test('findByMarker adopts a video already on the AQS channel, and refuses a token for another channel', async () => {
  const routes = [
    // replies are built per call: a Response body can be read only once
    [(u) => u.includes('/channels?'), () => json(200, { items: [{ id: AQS, contentDetails: { relatedPlaylists: { uploads: 'UUaqs' } } }] })],
    [(u) => u.includes('/playlistItems?') && !u.includes('pageToken'), () => json(200, { nextPageToken: 'p2', items: [{ snippet: { description: 'x', resourceId: { videoId: 'aaaaaaaaaaa' } } }] })],
    [(u) => u.includes('pageToken=p2'), () => json(200, { items: [{ snippet: { description: 'Training video\n\naqs-submission:S/v2', resourceId: { videoId: 'bbbbbbbbbbb' } } }] })],
  ]
  assert.deepEqual(await youtubeClient(fake(routes).f, 'tok', AQS).findByMarker('aqs-submission:S/v2'), ['bbbbbbbbbbb'])
  assert.deepEqual(await youtubeClient(fake(routes).f, 'tok', AQS).findByMarker('aqs-submission:S/v3'), [])
  const other = fake([[(u) => u.includes('/channels?'), json(200, { items: [{ id: 'UCotherOTHERotherOTHER11' }] })]])
  await assert.rejects(() => youtubeClient(other.f, 'tok', AQS).findByMarker('m'), AuthError)
})

test('the lazy client asks for a token only when YouTube is first used, and only once per run', async () => {
  let asked = 0
  const getToken = async () => { asked++; return 'tok' }
  const body = { items: [{ snippet: { channelId: AQS }, status: { privacyStatus: 'unlisted', uploadStatus: 'processed' }, processingDetails: { processingStatus: 'succeeded' } }] }
  const yt = lazyYoutubeClient(fake([[() => true, () => json(200, body)]]).f, getToken, AQS)
  assert.equal(asked, 0, 'an idle run never calls Google')
  await yt.status('abcdefghijk')
  await yt.status('abcdefghijk')
  assert.equal(asked, 1)
  const refused = lazyYoutubeClient(fake([]).f, async () => { throw new AuthError('invalid_grant') }, AQS)
  await assert.rejects(() => refused.status('abcdefghijk'), AuthError)
})
