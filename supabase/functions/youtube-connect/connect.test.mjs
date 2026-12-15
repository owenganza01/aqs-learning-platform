// Unit tests for the YouTube channel connection (0032). Fake Google and database; no network, no real tokens.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { callback, start, stateHash, SCOPES, AUTH_URL } from './connect.ts'

const AQS = 'UCaqsAQSaqsAQSaqsAQSaqs1'
const REDIRECT = 'https://example.supabase.co/functions/v1/youtube-connect'

async function begun() {
  const stored = []
  const r = await start({ clientId: 'cid.apps.googleusercontent.com', redirectUri: REDIRECT, randomBytes: (n) => new Uint8Array(n).fill(7), begin: async (h) => { stored.push(h); return { error: null } } })
  return { url: new URL(r.url), stored }
}

function google({ refresh = 'rt-1', channel = { id: AQS, title: 'AQS' }, exchangeOk = true } = {}) {
  const revoked = []
  return {
    revoked,
    g: {
      exchange: async () => (exchangeOk ? { accessToken: 'at-1', refreshToken: refresh } : null),
      channel: async () => channel,
      revoke: async (t) => { revoked.push(t) },
    },
  }
}

test('start: Google consent for offline upload + read access; only the hash of the state is stored', async () => {
  const { url, stored } = await begun()
  assert.equal(url.origin + url.pathname, AUTH_URL)
  assert.equal(url.searchParams.get('access_type'), 'offline')
  assert.equal(url.searchParams.get('redirect_uri'), REDIRECT)
  assert.deepEqual(url.searchParams.get('scope').split(' '), SCOPES)
  const state = url.searchParams.get('state')
  assert.match(state, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(stored.length, 1)
  assert.equal(stored[0], await stateHash(state))
  assert.ok(!stored[0].includes(state))
})

test('start: the database refusal (not a Platform Admin) is passed on and no address is made', async () => {
  await assert.rejects(() => start({ clientId: 'c', redirectUri: REDIRECT, randomBytes: (n) => new Uint8Array(n), begin: async () => ({ error: { code: '42501', message: 'AQS: not permitted' } }) }))
})

test('callback: the AQS channel is stored with the state hash and the refresh token', async () => {
  const { url } = await begun()
  const state = url.searchParams.get('state')
  const calls = []
  const { g, revoked } = google()
  const out = await callback(new URLSearchParams({ code: 'c0de', state }), {
    redirectUri: REDIRECT, expectedChannel: AQS, google: g,
    complete: async (...a) => { calls.push(a); return { error: null } },
  })
  assert.equal(out, 'connected')
  assert.deepEqual(calls[0], [await stateHash(state), AQS, 'AQS', 'rt-1', AQS])
  assert.equal(revoked.length, 0)
})

test('callback: another channel is refused before the database and the permission is given back', async () => {
  const { url } = await begun()
  const { g, revoked } = google({ channel: { id: 'UCotherOTHERotherOTHER11', title: 'Personal' } })
  let asked = false
  const out = await callback(new URLSearchParams({ code: 'c', state: url.searchParams.get('state') }), {
    redirectUri: REDIRECT, expectedChannel: AQS, google: g, complete: async () => { asked = true; return { error: null } },
  })
  assert.equal(out, 'wrong-channel')
  assert.equal(asked, false)
  assert.deepEqual(revoked, ['rt-1'])
})

test('callback: cancelled, malformed state, no refresh token, expired state each end without storing', async () => {
  const { url } = await begun()
  const state = url.searchParams.get('state')
  const never = async () => { throw new Error('must not be called') }
  const d = (g) => ({ redirectUri: REDIRECT, expectedChannel: AQS, google: g, complete: never })
  assert.equal(await callback(new URLSearchParams({ error: 'access_denied', state }), d(google().g)), 'cancelled')
  assert.equal(await callback(new URLSearchParams({ code: 'c', state: 'short' }), d(google().g)), 'expired')
  assert.equal(await callback(new URLSearchParams({ code: 'c', state }), d(google({ refresh: null }).g)), 'failed')
  assert.equal(await callback(new URLSearchParams({ code: 'c', state }), d(google({ exchangeOk: false }).g)), 'failed')
  const { g, revoked } = google()
  const out = await callback(new URLSearchParams({ code: 'c', state }), {
    redirectUri: REDIRECT, expectedChannel: AQS, google: g,
    complete: async () => ({ error: { code: '22023', message: 'AQS: this connection request has expired; start again' } }),
  })
  assert.equal(out, 'expired')
  assert.deepEqual(revoked, ['rt-1'], 'a refused token is revoked')
})
