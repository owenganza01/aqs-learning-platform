/*
 * A10 (brief Part 9.3): which lesson documents can be uploaded, checked per file before anything is
 * stored. The limits are the EXISTING ones, never wider: the types the course-files bucket accepts
 * (migration 0010) and 1 byte to 100 MB (lesson_resources, 0007). The database checks them again
 * (0027 begin_lesson_resource_upload) and Storage checks them a third time; this only explains.
 * Supabase's Free plan refuses any upload over 50 MB whatever the bucket says (docs/decisions.md,
 * Q-07-8): such a file passes here and comes back from Storage as "Too large".
 *
 * The allowed types and the content check are shared with the server (supabase/functions/_shared/file-types.ts).
 * Pure, so the Node unit tests run it directly (tests/unit/document-files.test.mjs).
 */
import { BY_EXTENSION, documentContentType, extension } from '../../../../supabase/functions/_shared/file-types.ts'

export { contentMatches, documentContentType, SNIFF_BYTES } from '../../../../supabase/functions/_shared/file-types.ts'

export const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024
/** How many files one selection may add (a guard against dropping a whole folder by mistake). */
export const MAX_DOCUMENTS_PER_BATCH = 20

/** The `accept` attribute of the file picker. */
export const DOCUMENT_ACCEPT = Object.keys(BY_EXTENSION)
  .map((ext) => `.${ext}`)
  .join(',')

/** The hint under the drop zone, in plain words. */
export const DOCUMENT_HINT = 'PDF, Word, Excel, PowerPoint, text, CSV, images (PNG, JPEG, WebP), ZIP or audio (MP3, M4A). Up to 100 MB per file.'

export type DocumentIssue = { cause: 'empty' | 'too-large' | 'wrong-type' | 'name'; message: string }
export type DocumentCheck = { ok: true; contentType: string; label: string } | ({ ok: false } & DocumentIssue)

export const DOCUMENT_MESSAGES = {
  empty: 'This file is empty. Choose another file.',
  tooLarge: 'Files can be at most 100 MB. Choose a smaller file.',
  wrongType: "This type of file can't be added. Use PDF, Word, Excel, PowerPoint, text, CSV, PNG, JPEG, WebP, ZIP, MP3 or M4A.",
  name: 'File names can be at most 255 characters, without slashes.',
  mismatch: "This file's contents don't match its type. Choose the original file, or save it again in that format.",
} as const

/** Check one file before anything is stored. */
export function checkDocument(file: { name: string; size: number; type: string }): DocumentCheck {
  const name = file.name.trim()
  // eslint-disable-next-line no-control-regex
  if (name.length < 1 || name.length > 255 || /[/\\\u0000-\u001f\u007f]/.test(name)) return { ok: false, cause: 'name', message: DOCUMENT_MESSAGES.name }
  if (file.size === 0) return { ok: false, cause: 'empty', message: DOCUMENT_MESSAGES.empty }
  const contentType = documentContentType(name, file.type)
  if (!contentType) return { ok: false, cause: 'wrong-type', message: DOCUMENT_MESSAGES.wrongType }
  if (file.size > MAX_DOCUMENT_BYTES) return { ok: false, cause: 'too-large', message: DOCUMENT_MESSAGES.tooLarge }
  return { ok: true, contentType, label: typeLabel(contentType, name) }
}

/** A short type name for a stored file ("PDF", "Word"), from its content type and name. */
export function typeLabel(contentType: string, fileName = ''): string {
  const byName = BY_EXTENSION[extension(fileName)]
  if (byName && byName.mime === contentType) return byName.label
  const byType = Object.values(BY_EXTENSION).find((t) => t.mime === contentType)
  return byType?.label ?? 'File'
}

/** What the browser can show without downloading: PDFs and the allowed image types. */
export function previewKind(contentType: string): 'pdf' | 'image' | null {
  if (contentType === 'application/pdf') return 'pdf'
  if (['image/png', 'image/jpeg', 'image/webp'].includes(contentType)) return 'image'
  return null
}

// ---- The selection (queue) ----------------------------------------------------------------------

export type QueuedState =
  | { phase: 'invalid'; issue: DocumentIssue }
  | { phase: 'ready' }
  | { phase: 'uploading'; percent: number }
  | { phase: 'failed'; cause: string; message: string }

export interface Queued<F> {
  key: string
  file: F
  contentType: string | null
  label: string
  state: QueuedState
}

type FileLike = { name: string; size: number; type: string; lastModified?: number }

function sameFile(a: FileLike, b: FileLike): boolean {
  return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified
}

/**
 * Add files to the selection: each is checked, a file already in the selection is not added twice,
 * and at most MAX_DOCUMENTS_PER_BATCH files are held. Returns the new selection and how many files
 * were left out (duplicates are not counted).
 */
export function addToQueue<F extends FileLike>(queue: Queued<F>[], files: F[], makeKey: () => string): { queue: Queued<F>[]; leftOut: number } {
  const next = [...queue]
  let leftOut = 0
  for (const file of files) {
    if (next.some((q) => sameFile(q.file, file))) continue
    if (next.length >= MAX_DOCUMENTS_PER_BATCH) {
      leftOut += 1
      continue
    }
    const check = checkDocument(file)
    next.push(
      check.ok
        ? { key: makeKey(), file, contentType: check.contentType, label: check.label, state: { phase: 'ready' } }
        : { key: makeKey(), file, contentType: null, label: typeLabel('', file.name), state: { phase: 'invalid', issue: { cause: check.cause, message: check.message } } },
    )
  }
  return { queue: next, leftOut }
}

/** A sentence for the status line after a batch: what arrived and what did not. */
export function batchSummary(uploaded: number, failed: number): string {
  const files = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`
  if (failed === 0) return `${files(uploaded)} uploaded.`
  if (uploaded === 0) return `${files(failed)} could not be uploaded. Retry or remove ${failed === 1 ? 'it' : 'them'}.`
  return `${files(uploaded)} uploaded. ${files(failed)} could not be uploaded. Retry or remove ${failed === 1 ? 'it' : 'them'}.`
}
