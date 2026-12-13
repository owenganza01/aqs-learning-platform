/*
 * youtube-connect (migration 0032): connects the AQS YouTube channel. Logic: connect.ts (unit-tested).
 *
 *   POST { action: 'start' }   signed-in Platform Admin (session checked here, role checked by the database)
 *                               -> { url } of Google's consent page; the browser goes there.
 *   GET  ?code&state           Google's redirect back (no session: the single-use state is the proof);
 *                               answers 303 to SITE_URL/admin/youtube?youtube=<outcome>.
 * Status and disconnect are plain database calls from the admin page (youtube_connection_status,
 * youtube_disconnect), not this function.
 *
 * Environment variables (names only): YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_CHANNEL_ID, SITE_URL,
 * ALLOWED_ORIGINS, SUPABASE_URL, the publishable key and the secret key. The Google OAuth client must list
 * <SUPABASE_URL>/functions/v1/youtube-connect as an authorised redirect URI.
 * Never logged or returned: the code, the tokens, the state.
 */
import { FunctionError } from '../_shared/core.ts'
import { adminClient, callerClient, env, jsonHandler } from '../_shared/http.ts'
import { callback, start, type Google } from './connect.ts'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'

function redirectUri(): string {
  return `${env('SUPABASE_URL').replace(/\/+$/, '')}/functions/v1/youtube-connect`
}

function google(clientId: string, clientSecret: string): Google {
  return {
    exchange: async (code, redirect) => {
      const res = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirect, grant_type: 'authorization_code' }),
      })
      if (!res.ok) {
        await res.body?.cancel()
        return null
      }
      const j = (await res.json()) as { access_token?: string; refresh_token?: string }
      return j.access_token ? { accessToken: j.access_token, refreshToken: j.refresh_token ?? null } : null
    },
    channel: async (token) => {
      const res = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { authorization: `Bearer ${token}` } })
      if (!res.ok) {
        await res.body?.cancel()
        return null
      }
      const j = (await res.json()) as { items?: Array<{ id?: string; snippet?: { title?: string } }> }
      const c = j.items?.[0]
      return c?.id ? { id: c.id, title: c.snippet?.title ?? '' } : null
    },
    revoke: async (token) => {
      try {
        const res = await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) })
        await res.body?.cancel()
      } catch {
        // best effort: the token was never stored
      }
    },
  }
}

function config() {
  const clientId = Deno.env.get('YOUTUBE_CLIENT_ID') ?? ''
  const clientSecret = Deno.env.get('YOUTUBE_CLIENT_SECRET') ?? ''
  const channel = (Deno.env.get('YOUTUBE_CHANNEL_ID') ?? '').trim()
  if (!clientId || !clientSecret || !/^UC[A-Za-z0-9_-]{22}$/.test(channel)) throw new FunctionError('unavailable', 'YouTube is not configured yet.')
  return { clientId, clientSecret, channel }
}

const handlePost = async (req: Request, body: Record<string, unknown>) => {
  if (body.action !== 'start') throw new FunctionError('invalid', 'Unknown action.')
  const caller = await callerClient(req)
  const cfg = config()
  return start({
    clientId: cfg.clientId,
    redirectUri: redirectUri(),
    randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
    begin: async (hash) => {
      const { error } = await caller.rpc('youtube_connect_begin', { p_state_hash: hash })
      if (error?.code === '42501') throw new FunctionError('forbidden', 'Only a Platform Admin can connect the YouTube channel.')
      return { error }
    },
  }).catch((e) => {
    if (e instanceof FunctionError) throw e
    throw new FunctionError('unavailable', 'Could not start the connection. Please try again.')
  })
}

async function handleGet(req: Request): Promise<Response> {
  const site = (Deno.env.get('SITE_URL') ?? '').replace(/\/+$/, '')
  let outcome = 'failed'
  try {
    const cfg = config()
    const db = adminClient()
    outcome = await callback(new URL(req.url).searchParams, {
      redirectUri: redirectUri(),
      expectedChannel: cfg.channel,
      google: google(cfg.clientId, cfg.clientSecret),
      complete: async (hash, channelId, title, refreshToken, expected) => {
        const { error } = await db.rpc('youtube_connect_complete', {
          p_state_hash: hash, p_channel_id: channelId, p_channel_title: title, p_refresh_token: refreshToken, p_expected_channel: expected,
        })
        return { error }
      },
    })
  } catch {
    outcome = 'failed'
  }
  console.log('youtube-connect callback', outcome)
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }
  if (!/^https:\/\/[^/]+$/.test(site) && !/^http:\/\/localhost(:\d+)?$/.test(site)) {
    return new Response(`YouTube connection: ${outcome}. You can close this tab.`, { status: 200, headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' } })
  }
  return new Response(null, { status: 303, headers: { ...headers, Location: `${site}/admin/youtube?youtube=${outcome}` } })
}

// GET is Google's redirect; everything else goes through the shared JSON handler (CORS, limits, errors).
const postHandler = jsonHandler(handlePost)
Deno.serve((req) => (req.method === 'GET' ? handleGet(req) : postHandler(req)))
