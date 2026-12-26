import { fromDbError, FunctionError, isUuid } from '../_shared/core.ts'
import { contentMatches, documentContentType, SNIFF_BYTES } from '../_shared/file-types.ts'

/*
 * media-url request handling, kept free of Deno and Supabase imports so the Node unit tests
 * (media-url/kinds.test.mjs) run it with a fake database and a fake signer.
 *
 * Every kind is resolved by a database function called AS THE CALLER, which decides access and
 * writes any audit row; only then is a URL signed with the secret key (index.ts).
 *   resource | video | thumbnail        -> public.media_access            (0010, unchanged)
 *   resource { id, download: false }    -> the same, signed to be shown rather than saved (A10)
 *   submission { id, download? }        -> public.submission_media_access 'submission' | 'submission-download'
 *   submission-captions { id }          -> public.submission_media_access 'submission-captions'
 *   lesson-captions { id: lesson }      -> public.submission_media_access 'lesson-captions'
 *   lesson-video-review { id: lesson }  -> public.submission_media_access 'lesson-video-review'
 * (0019, D39). Cross-organisation refusals and the Platform Admin refusal for organisation-only
 * content are enforced by those functions; this layer only maps a refusal to 403.
 *
 * A course file ('resource') is also checked before its URL is signed: its first bytes and stored type must
 * match its name. The upload page checks this too, but an upload can avoid the page; nobody can open a
 * course file without coming through here (learners cannot read private objects through Storage, 0010).
 */

export const LIFETIME_SECONDS = 15 * 60

const LEGACY_KINDS = ['resource', 'video', 'thumbnail'] as const
const REVIEW_KINDS = ['submission', 'submission-captions', 'lesson-captions', 'lesson-video-review'] as const
export type MediaKind = (typeof LEGACY_KINDS)[number] | (typeof REVIEW_KINDS)[number]

export type AccessCall = { fn: 'media_access' | 'submission_media_access'; args: { p_kind: string; p_id: string } }

/** Validate the request body and name the database function that decides access. */
export function accessCall(body: Record<string, unknown>): AccessCall {
  const kind = body.kind
  const known = (LEGACY_KINDS as readonly unknown[]).includes(kind) || (REVIEW_KINDS as readonly unknown[]).includes(kind)
  if (!known) throw new FunctionError('invalid', 'Unknown file kind.')
  if (!isUuid(body.id)) throw new FunctionError('invalid', 'Unknown file.')
  // `download` is a choice only for a submission (true or false) and, since A10, for a lesson file
  // (false only: shown in the browser instead of saved). Access is decided the same way either way.
  const downloadChoice = (kind === 'submission' && typeof body.download === 'boolean') || (kind === 'resource' && body.download === false)
  if (body.download !== undefined && !downloadChoice) {
    throw new FunctionError('invalid', 'Unknown file kind.')
  }
  if ((LEGACY_KINDS as readonly unknown[]).includes(kind)) {
    return { fn: 'media_access', args: { p_kind: kind as string, p_id: body.id } }
  }
  const dbKind = kind === 'submission' && body.download === true ? 'submission-download' : (kind as string)
  return { fn: 'submission_media_access', args: { p_kind: dbKind, p_id: body.id } }
}

export type Access = { bucket: string; object_path: string; download: boolean }
export type Deps = {
  /** An RPC made as the caller (their session; database rules apply). */
  callerRpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>
  /** Public URL of a thumbnail (the thumbnails bucket is public, 0010). */
  publicUrl: (bucket: string, path: string) => string
  /** A signed URL valid for `seconds`; null when the object cannot be signed. */
  signedUrl: (bucket: string, path: string, seconds: number, download: boolean) => Promise<string | null>
  /** The stored type and first `length` bytes of an object; null when there is no such object. */
  readStart: (bucket: string, path: string, length: number) => Promise<{ contentType: string; bytes: Uint8Array } | null>
  now?: () => number
}

export const MISMATCH = "This file can't be opened because its content doesn't match its type. Ask the course's instructor to replace it."

/** Refuses a course file that is not what its name says (a program renamed "notes.pdf", for example). */
async function checkCourseFile(access: Access, readStart: Deps['readStart']): Promise<void> {
  const start = await readStart(access.bucket, access.object_path, SNIFF_BYTES)
  if (!start) throw new FunctionError('not-found', 'The file is not available.')
  const name = access.object_path.split('/').pop() ?? ''
  const type = documentContentType(name, start.contentType.split(';')[0])
  if (!type || !contentMatches(type, start.bytes)) throw new FunctionError('rule', MISMATCH)
}

export async function mediaUrl(body: Record<string, unknown>, deps: Deps): Promise<{ url: string; expiresAt: string }> {
  const call = accessCall(body)
  const { data, error } = await deps.callerRpc(call.fn, call.args)
  if (error) throw fromDbError(error)
  const access = (data as Access[] | null)?.[0]
  if (!access) throw new FunctionError('forbidden', 'You do not have permission to do that.')
  const now = (deps.now ?? Date.now)()
  if (access.bucket === 'course-thumbnails') {
    return { url: deps.publicUrl(access.bucket, access.object_path), expiresAt: new Date(now + 365 * 864e5).toISOString() }
  }
  if (body.kind === 'resource') await checkCourseFile(access, deps.readStart)
  // A10: a lesson file asked for with download: false is signed without the download header, so the
  // browser shows it (PDF, image). The same person, the same object and the same 15-minute lifetime;
  // media_access has already refused anyone who may not download it (L7(a)).
  const inline = body.kind === 'resource' && body.download === false
  const url = await deps.signedUrl(access.bucket, access.object_path, LIFETIME_SECONDS, access.download && !inline)
  if (!url) throw new FunctionError('not-found', 'The file is not available.')
  return { url, expiresAt: new Date(now + LIFETIME_SECONDS * 1000).toISOString() }
}
