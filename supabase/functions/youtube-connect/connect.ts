/*
 * youtube-connect logic (0032): a Platform Admin connects the AQS YouTube channel once; the worker then uploads
 * with the stored permission. Pure: Google and the database are injected (connect.test.mjs).
 *
 *   start     (signed-in Platform Admin, POST { action: 'start' }) -> { url }
 *             A random single-use state value; only its SHA-256 is stored (youtube_connect_begin, which also
 *             checks the caller is a Platform Admin). The Google consent address asks for offline access to
 *             upload (youtube.upload) and to read the channel's own videos (youtube.readonly).
 *   callback  (Google redirects the browser, GET ?code&state or ?error&state) -> a redirect to the admin page
 *             The code is exchanged for a refresh token, the account's channel is read, and the database
 *             (youtube_connect_complete) accepts it only for an unused, unexpired state whose starter is still a
 *             Platform Admin, and only if the channel is the configured AQS channel (YOUTUBE_CHANNEL_ID).
 *             The refresh token goes to Vault; it is never returned, logged or put in a URL.
 * The page the browser lands on carries only an outcome word (?youtube=connected|wrong-channel|...).
 */
export type Google = {
  exchange: (code: string, redirectUri: string) => Promise<{ refreshToken: string | null; accessToken: string } | null>
  channel: (accessToken: string) => Promise<{ id: string; title: string } | null>
  revoke: (token: string) => Promise<void>
}
export type DbError = { code?: string; message?: string } | null

export const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
export const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly']

export function base64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function stateHash(state: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state)))
  return '\\x' + Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function start(deps: {
  clientId: string
  redirectUri: string
  randomBytes: (n: number) => Uint8Array
  begin: (hash: string) => Promise<{ error: DbError }>
}): Promise<{ url: string }> {
  const state = base64url(deps.randomBytes(32))
  const { error } = await deps.begin(await stateHash(state))
  if (error) return Promise.reject(error)
  const q = new URLSearchParams({
    client_id: deps.clientId,
    redirect_uri: deps.redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent select_account',
    include_granted_scopes: 'false',
    state,
  })
  return { url: `${AUTH_URL}?${q}` }
}

export type Outcome = 'connected' | 'cancelled' | 'expired' | 'wrong-channel' | 'no-channel' | 'not-permitted' | 'failed'

/** Maps the database's refusal to an outcome word (messages from youtube_connect_complete). */
export function outcomeFor(error: DbError): Outcome {
  const m = error?.message ?? ''
  if (/not the AQS channel|expected channel/i.test(m)) return 'wrong-channel'
  if (/did not return a YouTube channel/i.test(m)) return 'no-channel'
  if (/expired|already used|unknown/i.test(m)) return 'expired'
  if (error?.code === '42501') return 'not-permitted'
  return 'failed'
}

export async function callback(
  params: URLSearchParams,
  deps: {
    redirectUri: string
    expectedChannel: string
    google: Google
    complete: (hash: string, channelId: string, title: string, refreshToken: string, expected: string) => Promise<{ error: DbError }>
  },
): Promise<Outcome> {
  const state = params.get('state') ?? ''
  if (!/^[A-Za-z0-9_-]{43}$/.test(state)) return 'expired'
  if (params.get('error')) return 'cancelled'
  const code = params.get('code') ?? ''
  if (!code || code.length > 2048) return 'failed'
  const tokens = await deps.google.exchange(code, deps.redirectUri)
  if (!tokens) return 'failed'
  // Without a refresh token the worker could not upload later; Google omits it when consent was not shown.
  if (!tokens.refreshToken) return 'failed'
  const channel = await deps.google.channel(tokens.accessToken)
  if (!channel) {
    await deps.google.revoke(tokens.refreshToken)
    return 'no-channel'
  }
  if (channel.id !== deps.expectedChannel) {
    // Refused before the database: nothing is stored, and the permission just granted is given back.
    await deps.google.revoke(tokens.refreshToken)
    return 'wrong-channel'
  }
  const { error } = await deps.complete(await stateHash(state), channel.id, channel.title.slice(0, 200), tokens.refreshToken, deps.expectedChannel)
  if (error) {
    await deps.google.revoke(tokens.refreshToken)
    return outcomeFor(error)
  }
  return 'connected'
}
