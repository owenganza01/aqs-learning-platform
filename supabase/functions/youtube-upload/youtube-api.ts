/*
 * YouTube Data API v3 client for the youtube-upload worker (0032). Pure apart from the injected fetch, so
 * youtube-api.test.mjs runs it against a fake. Implements the worker's Deps.youtube and the token exchange.
 *
 *   accessToken      refresh token -> access token (oauth2.googleapis.com/token); invalid_grant is AuthError
 *   createSession    videos.insert, resumable: privacy Unlisted, not made for kids, embeddable; returns the
 *                    session address (a credential: never logged, stored only in private.youtube_upload_jobs)
 *   queryOffset      PUT with "Content-Range: bytes * /total" (no space): 308 + Range = bytes received so far
 *   putChunk         PUT one chunk: 308 = more wanted, 200/201 = complete (the video id), 404/410 = session gone
 *   status           videos.list part=snippet,status,processingDetails: channel, privacy, upload and processing
 *   findByMarker     the AQS channel's uploads playlist (newest 100) searched for the submission marker in the
 *                    description, so a video YouTube already has is adopted instead of uploaded twice
 * Error mapping: 401 -> AuthError; 403 quotaExceeded / uploadLimitExceeded / rateLimitExceeded -> QuotaError;
 * other 4xx -> PermanentError (the job fails; its R2 file is kept); 5xx, 429 and network errors -> TransientError.
 */
import { AuthError, PermanentError, QuotaError, TransientError, type ChunkResult, type VideoStatus } from './worker.ts'

export type FetchLike = (url: string, init: { method: string; headers?: Record<string, string>; body?: Uint8Array | string }) => Promise<Response>

export const TOKEN_URL = 'https://oauth2.googleapis.com/token'
export const API = 'https://www.googleapis.com/youtube/v3'
export const UPLOAD_URL = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status'
const SESSION_PREFIX = 'https://www.googleapis.com/upload/youtube/v3/videos?'

async function reason(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: { errors?: Array<{ reason?: string }>; message?: string } | string; error_description?: string }
    if (typeof j.error === 'string') return j.error
    return j.error?.errors?.[0]?.reason ?? j.error?.message ?? `HTTP ${res.status}`
  } catch {
    return `HTTP ${res.status}`
  }
}

export async function failFor(res: Response): Promise<never> {
  const why = await reason(res)
  if (res.status === 401) throw new AuthError(why)
  if (res.status === 403 && /quotaExceeded|uploadLimitExceeded|rateLimitExceeded|dailyLimitExceeded/.test(why)) throw new QuotaError(why)
  if (res.status === 429 || res.status >= 500) throw new TransientError(why)
  throw new PermanentError(why)
}

async function call(fetchImpl: FetchLike, url: string, init: Parameters<FetchLike>[1]): Promise<Response> {
  try {
    return await fetchImpl(url, init)
  } catch {
    throw new TransientError('network error')
  }
}

export async function accessToken(fetchImpl: FetchLike, client: { id: string; secret: string }, refreshToken: string): Promise<string> {
  const body = new URLSearchParams({ client_id: client.id, client_secret: client.secret, refresh_token: refreshToken, grant_type: 'refresh_token' })
  const res = await call(fetchImpl, TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() })
  if (res.status === 400 || res.status === 401) {
    const why = await reason(res)
    if (/invalid_grant|unauthorized_client|invalid_client/.test(why)) throw new AuthError(why)
    throw new PermanentError(why)
  }
  if (!res.ok) await failFor(res)
  const j = (await res.json()) as { access_token?: string }
  if (!j.access_token) throw new TransientError('no access token')
  return j.access_token
}

/** Parse a resumable-upload answer. */
async function chunkResult(res: Response): Promise<ChunkResult> {
  if (res.status === 308) {
    const range = res.headers.get('range')
    const m = range ? /bytes=0-(\d+)/.exec(range) : null
    return { kind: 'incomplete', received: m ? Number(m[1]) + 1 : 0 }
  }
  if (res.status === 200 || res.status === 201) {
    const j = (await res.json()) as { id?: string }
    if (!j.id || !/^[A-Za-z0-9_-]{11}$/.test(j.id)) throw new TransientError('YouTube did not return a video id')
    return { kind: 'complete', videoId: j.id }
  }
  if (res.status === 404 || res.status === 410) {
    await res.body?.cancel()
    return { kind: 'expired' }
  }
  return failFor(res)
}

export function youtubeClient(fetchImpl: FetchLike, token: string, aqsChannelId: string) {
  const auth = { authorization: `Bearer ${token}` }
  const getJson = async <T>(url: string): Promise<T> => {
    const res = await call(fetchImpl, url, { method: 'GET', headers: auth })
    if (!res.ok) await failFor(res)
    return (await res.json()) as T
  }
  return {
    async createSession(meta: { title: string; description: string; bytesTotal: number; contentType: string }): Promise<string> {
      const body = JSON.stringify({
        snippet: { title: meta.title.slice(0, 100) || 'AQS lesson video', description: meta.description, categoryId: '27' },
        status: { privacyStatus: 'unlisted', selfDeclaredMadeForKids: false, embeddable: true },
      })
      const res = await call(fetchImpl, UPLOAD_URL, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-length': String(meta.bytesTotal), 'x-upload-content-type': meta.contentType },
        body,
      })
      if (!res.ok) await failFor(res)
      await res.body?.cancel()
      const location = res.headers.get('location') ?? ''
      if (!location.startsWith(SESSION_PREFIX)) throw new TransientError('YouTube did not return an upload session')
      return location
    },
    async queryOffset(sessionUri: string, bytesTotal: number): Promise<ChunkResult> {
      const res = await call(fetchImpl, sessionUri, { method: 'PUT', headers: { ...auth, 'content-range': `bytes */${bytesTotal}`, 'content-length': '0' } })
      return chunkResult(res)
    },
    async putChunk(sessionUri: string, bytes: Uint8Array, start: number, bytesTotal: number): Promise<ChunkResult> {
      const end = start + bytes.length - 1
      const res = await call(fetchImpl, sessionUri, {
        method: 'PUT',
        headers: { ...auth, 'content-range': `bytes ${start}-${end}/${bytesTotal}`, 'content-length': String(bytes.length) },
        body: bytes,
      })
      return chunkResult(res)
    },
    async status(videoId: string): Promise<VideoStatus | null> {
      const j = await getJson<{ items?: Array<{ snippet?: { channelId?: string }; status?: { privacyStatus?: string; uploadStatus?: string }; processingDetails?: { processingStatus?: string } }> }>(
        `${API}/videos?part=snippet,status,processingDetails&id=${encodeURIComponent(videoId)}`,
      )
      const v = j.items?.[0]
      if (!v) return null
      return {
        channelId: v.snippet?.channelId ?? '',
        privacyStatus: v.status?.privacyStatus ?? '',
        uploadStatus: v.status?.uploadStatus ?? '',
        processing: v.processingDetails?.processingStatus ?? '',
      }
    },
    async findByMarker(marker: string): Promise<string[]> {
      const ch = await getJson<{ items?: Array<{ id?: string; contentDetails?: { relatedPlaylists?: { uploads?: string } } }> }>(
        `${API}/channels?part=contentDetails&mine=true`,
      )
      const mine = ch.items?.[0]
      if (!mine || mine.id !== aqsChannelId) throw new AuthError('the connected account is not the AQS channel')
      const uploads = mine.contentDetails?.relatedPlaylists?.uploads
      if (!uploads) return []
      const found: string[] = []
      let page = ''
      for (let i = 0; i < 2; i++) {
        const list = await getJson<{ nextPageToken?: string; items?: Array<{ snippet?: { description?: string; resourceId?: { videoId?: string } } }> }>(
          `${API}/playlistItems?part=snippet&maxResults=50&playlistId=${encodeURIComponent(uploads)}${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`,
        )
        // The uploads playlist lists the newest first; the marker ends its own line in the description.
        for (const it of list.items ?? []) {
          const id = it.snippet?.resourceId?.videoId
          if (id && (it.snippet?.description ?? '').split('\n').some((line) => line.trim() === marker)) found.push(id)
        }
        if (!list.nextPageToken) break
        page = list.nextPageToken
      }
      return found
    },
  }
}

/**
 * The client with the access token fetched on first use and then reused for the run, so an idle run
 * (nothing to upload) never calls Google. A refused refresh token surfaces as AuthError from the first
 * YouTube call, which pauses the run and marks the connection broken.
 */
export function lazyYoutubeClient(fetchImpl: FetchLike, getToken: () => Promise<string>, aqsChannelId: string): ReturnType<typeof youtubeClient> {
  let client: Promise<ReturnType<typeof youtubeClient>> | null = null
  const get = () => (client ??= getToken().then((t) => youtubeClient(fetchImpl, t, aqsChannelId)))
  return {
    createSession: async (meta) => (await get()).createSession(meta),
    queryOffset: async (uri, total) => (await get()).queryOffset(uri, total),
    putChunk: async (uri, bytes, start, total) => (await get()).putChunk(uri, bytes, start, total),
    status: async (id) => (await get()).status(id),
    findByMarker: async (m) => (await get()).findByMarker(m),
  }
}
