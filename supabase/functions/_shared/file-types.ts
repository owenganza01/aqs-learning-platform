/*
 * Which course files are allowed, and whether a file is what its name says. One copy, used in two places:
 *   the upload form (src/live/components/DocumentUpload/document-files.ts), which explains a refusal;
 *   the media-url Edge Function, which decides: no link is given for a file that does not match.
 * Pure (no imports), so it runs in the browser, in Deno and in the Node unit tests.
 */

type DocumentType = { mime: string; label: string; /** Other names browsers give the same type. */ aliases?: string[] }

/** By file extension: the course-files bucket's allowed types (0010), and their usual browser aliases. */
export const BY_EXTENSION: Record<string, DocumentType> = {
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

export function extension(name: string): string {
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

/* ---- UAT-D04 (audit of 24 December 2026): the file's first bytes must match its type -------------
 * The extension and the browser's type are only labels: a program renamed "notes.pdf" passed and was
 * stored as a PDF. Each allowed type has a signature at the start of the file; text and CSV must not
 * contain NUL bytes. The browser checks before uploading, to explain; media-url checks again before it
 * hands out a link, because an upload can avoid the page. That second check is the control.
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
