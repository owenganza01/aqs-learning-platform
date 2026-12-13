import { callFunction, rpc } from '../api'

/*
 * The AQS YouTube channel connection (migration 0032; Platform Admins). Connecting sends the admin to
 * Google's consent page through the youtube-connect Edge Function; Google sends them back to
 * /admin/youtube?youtube=<outcome>. The permission (a refresh token) is kept in Supabase Vault and never
 * reaches the browser; only the channel's id and name are shown.
 */

export type ChannelConnection = {
  status: 'connected' | 'broken' | 'disconnected'
  channelId: string | null
  channelTitle: string | null
  connectedAt: string | null
  connectedByName: string | null
  lastError: string | null
}

type Row = { status: ChannelConnection['status']; channel_id: string | null; channel_title: string | null; connected_at: string | null; connected_by_name: string | null; last_error: string | null }

export async function channelConnection(): Promise<ChannelConnection> {
  const rows = await rpc<Row[]>('youtube_connection_status', {})
  const r = rows[0]
  if (!r) return { status: 'disconnected', channelId: null, channelTitle: null, connectedAt: null, connectedByName: null, lastError: null }
  return { status: r.status, channelId: r.channel_id, channelTitle: r.channel_title, connectedAt: r.connected_at, connectedByName: r.connected_by_name, lastError: r.last_error }
}

/** Starts the connection: returns Google's consent address (the page navigates to it). */
export async function connectChannelUrl(): Promise<string> {
  const { url } = await callFunction<{ url: string }>('youtube-connect', { action: 'start' })
  if (!url.startsWith('https://accounts.google.com/')) throw new Error('Unexpected connection address.')
  return url
}

export const disconnectChannel = () => rpc('youtube_disconnect', {})

/** Outcome words from the youtube-connect callback, in plain language. */
export const CONNECT_OUTCOME: Record<string, { tone: 'success' | 'warning' | 'danger'; text: string }> = {
  connected: { tone: 'success', text: 'The AQS YouTube channel is connected. Approved videos will be uploaded to it as Unlisted.' },
  cancelled: { tone: 'warning', text: 'The connection was cancelled on Google’s page. Nothing changed.' },
  expired: { tone: 'warning', text: 'That connection attempt expired or was already used. Start again.' },
  'wrong-channel': { tone: 'danger', text: 'That Google account is not the AQS channel. Nothing was stored. Sign in with the account that owns the AQS channel.' },
  'no-channel': { tone: 'danger', text: 'That Google account has no YouTube channel. Nothing was stored.' },
  'not-permitted': { tone: 'danger', text: 'Only a Platform Admin can connect the channel.' },
  failed: { tone: 'danger', text: 'The connection did not complete. Nothing was stored. Try again.' },
}
