import { FunctionError } from '../_shared/core.ts'

/*
 * Reads the first `length` bytes of a stored file and its stored type, without downloading the rest.
 * Storage answers a range request with 206; if it ever answers 200 with the whole file, reading stops
 * after `length` bytes. No Deno or Supabase imports, so the Node unit tests run it with a fake fetch.
 */
export async function readStart(
  url: string,
  length: number,
  get: typeof fetch = fetch,
): Promise<{ contentType: string; bytes: Uint8Array } | null> {
  let response: Response
  try {
    response = await get(url, { headers: { Range: `bytes=0-${length - 1}` }, signal: AbortSignal.timeout(10_000) })
  } catch {
    throw unavailable()
  }
  if (response.status === 404 || response.status === 400) {
    await response.body?.cancel()
    return null
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw unavailable()
  }
  const bytes = new Uint8Array(length)
  let filled = 0
  const reader = response.body.getReader()
  try {
    while (filled < length) {
      const { done, value } = await reader.read()
      if (done) break
      const part = value.subarray(0, length - filled)
      bytes.set(part, filled)
      filled += part.length
    }
    await reader.cancel()
  } catch {
    throw unavailable()
  }
  return { contentType: response.headers.get('content-type') ?? '', bytes: bytes.subarray(0, filled) }
}

const unavailable = () => new FunctionError('unavailable', 'The file could not be opened. Please try again.')
