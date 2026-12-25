/*
 * A10 (brief Part 9.3): which lesson documents can be uploaded, checked per file before anything is
 * stored. The limits are the EXISTING ones, never wider: the types the course-files bucket accepts
 * (migration 0010) and 1 byte to 100 MB (lesson_resources, 0007). The database checks them again
 * (0027 begin_lesson_resource_upload) and Storage checks them a third time; this only explains.
 * Supabase's Free plan refuses any upload over 50 MB whatever the bucket says (docs/decisions.md,
 * Q-07-8): such a file passes here and comes back from Storage as "Too large".
 *
 * Pure (no imports), so the Node unit tests run it directly (tests/unit/document-files.test.mjs).
 */

export const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024
/** How many files one selection may add (a guard against dropping a whole folder by mistake). */
export const MAX_DOCUMENTS_PER_BATCH = 20

type DocumentType = { mime: string; label: string; /** Other names browsers give the same type. */ aliases?: string[] }

/** By file extension: the course-files bucket's allowed types (0010), and their usual browser aliases. */
const BY_EXTENSION: Record<string, DocumentType> = {
  pdf: { mime: 'application/pdf', label: 'PDF' },
  txt: { mime: 'text/plain', label: 'Text' },
  csv: { mime: 'text/csv', label: 'CSV', aliases: ['application/vnd.ms-excel', 'application/csv', 'text/x-csv', 'text/plain'] },
  png: { mime: 'image/png', label: 'PNG image' },
  jpg: { mime: 'image/jpeg', label: 'JPEG image', aliases: ['image/pjpeg'] },
  jpeg: { mime: 'image/jpeg', label: 'JPEG image', aliases: ['image/pjpeg'] },
  webp: { mime: 'image/webp', label: 'WebP image' },
  zip: { mime: 'application/zip', label: 'ZIP', aliases: ['application/x-zip-compressed', 'application/x-zip'] },
  mp3: { mime: 'audio/mpeg', label: 'MP3 audio', aliases: ['audio/mp3'] },
  m4a: { mime: 'audio/mp4', label: 'M4A audio', aliases: ['audio/x-m4a', 'audio/m4a'] },
  doc: { mime: 'application/msword', label: 'Word' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', label: 'Word' },
  xls: { mime: 'application/vnd.ms-excel', label: 'Excel' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', label: 'Excel' },
  ppt: { mime: 'application/vnd.ms-powerpoint', label: 'PowerPoint' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', label: 'PowerPoint' },
}

/** Browser types that say nothing about the content: the extension decides. */
const UNKNOWN_TYPES = ['', 'application/octet-stream']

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

/* ---- UAT-D04 (audit of 24 December 2026): the file's first bytes must match its type -------------
 * The extension and the browser's type are only labels: a program renamed "notes.pdf" passed and was
 * stored as a PDF. Each allowed type has a signature at the start of the file; text and CSV must not
 * contain NUL bytes. This runs in the browser before upload (user experience: Storage receives bytes
 * from the page, and no server code reads them; see the D04 note in the remediation report).
 */

/** How many bytes are read from the start of a file to check it. */
export const SNIFF_BYTES = 8192

const startsWith = (bytes: Uint8Array, sig: number[], at = 0) => bytes.length >= at + sig.length && sig.every((b, i) => bytes[at + i] === b)
const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0))
const ZIP = [[0x50, 0x4b, 0x03, 0x04], [0x50, 0x4b, 0x05, 0x06]]
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

const SIGNATURES: Record<string, (b: Uint8Array) => boolean> = {
  // PDF readers accept a short preamble before the header; the header must still be near the start.
  'application/pdf': (b) => { const at = indexOf(b.subarray(0, 1024), ascii('%PDF-')); return at >= 0 },
  'image/png': (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  'image/jpeg': (b) => startsWith(b, [0xff, 0xd8, 0xff]),
  'image/webp': (b) => startsWith(b, ascii('RIFF')) && startsWith(b, ascii('WEBP'), 8),
  'application/zip': (b) => ZIP.some((sig) => startsWith(b, sig)),
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': (b) => ZIP.some((sig) => startsWith(b, sig)),
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': (b) => ZIP.some((sig) => startsWith(b, sig)),
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': (b) => ZIP.some((sig) => startsWith(b, sig)),
  'application/msword': (b) => startsWith(b, OLE),
  'application/vnd.ms-excel': (b) => startsWith(b, OLE),
  'application/vnd.ms-powerpoint': (b) => startsWith(b, OLE),
  // MP3: an ID3 tag, or an MPEG audio frame (11 sync bits).
  'audio/mpeg': (b) => startsWith(b, ascii('ID3')) || (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  'audio/mp4': (b) => startsWith(b, ascii('ftyp'), 4),
  'text/plain': (b) => isText(b),
  'text/csv': (b) => isText(b),
}

function indexOf(bytes: Uint8Array, sig: number[]): number {
  for (let i = 0; i + sig.length <= bytes.length; i++) if (startsWith(bytes, sig, i)) return i
  return -1
}

/** Text is not empty, has no NUL bytes and does not start like a program. */
function isText(b: Uint8Array): boolean {
  return b.length > 0 && !b.includes(0) && !startsWith(b, ascii('MZ')) && !startsWith(b, [0x7f, 0x45, 0x4c, 0x46])
}

/** True when the first bytes of a file (SNIFF_BYTES of them, or the whole file) match its content type. */
export function contentMatches(contentType: string, head: Uint8Array): boolean {
  const check = SIGNATURES[contentType]
  return check ? check(head) : false
}

function extension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/**
 * The content type to store for a file, or null when it may not be added. The extension must be an
 * allowed one, and the type the browser reports must agree with it (or say nothing), so a renamed
 * web page ("notes.pdf" reported as text/html) is refused.
 */
export function documentContentType(name: string, browserType: string): string | null {
  const known = BY_EXTENSION[extension(name)]
  if (!known) return null
  const reported = browserType.trim().toLowerCase()
  if (UNKNOWN_TYPES.includes(reported) || reported === known.mime || known.aliases?.includes(reported)) return known.mime
  return null
}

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
