/*
 * Email provider adapter (0024 email outbox; WS-EMAIL, 23 November 2026; Gmail SMTP added 7 December 2026).
 *
 * The sender (email-send) talks only to the EmailProvider interface, so the provider can be swapped by
 * writing one more adapter. Two adapters exist, chosen by EMAIL_PROVIDER (providerSettings below):
 *   - 'resend' (default): POST https://api.resend.com/emails with RESEND_API_KEY.
 *   - 'gmail_smtp' (owner decision, 7 December 2026: AQS has no domain yet, so development and staging send
 *     from the owner's Gmail account): smtp.gmail.com on port 465 (TLS from the start; Supabase Edge Functions
 *     block outgoing ports 25 and 587) with GMAIL_SMTP_USER and a Google App Password in GMAIL_SMTP_APP_PASSWORD.
 *     Gmail sends no delivery webhooks, so a Gmail email ends at "accepted" (sent); bounces arrive in the inbox. Pure apart from the injected fetch, so it runs
 * in Deno and in the Node unit tests. Results never include the recipient or the provider's response body
 * (which can echo addresses): only the HTTP status and a fixed reason.
 */

export type OutgoingEmail = {
  from: string
  to: string
  subject: string
  text: string
  html: string
  replyTo?: string
  /** Prevents the provider sending the same request twice (Resend: unique per request, kept 24 hours). */
  idempotencyKey?: string
  /** Files attached to the email (A11: the certificate PDF). */
  attachments?: Array<{ filename: string; content: Uint8Array }>
}

/** Base64 of a byte array, in chunks (Deno and Node). */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

export type SendResult =
  | { ok: true; id: string }
  /** retry: try again later (backoff). stopBatch: stop this run and put the unattempted emails back. */
  | { ok: false; retry: boolean; stopBatch: boolean; reason: string; status?: number }

export interface EmailProvider {
  readonly name: string
  send(message: OutgoingEmail): Promise<SendResult>
}

type FetchLike = (input: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{
  ok: boolean
  status: number
  json(): Promise<unknown>
}>

/**
 * How a Resend HTTP status is handled:
 *   400, 404, 405, 413, 422 and other 4xx: the message itself is refused -> permanent failure, no retry;
 *   401, 403: the API key or sending domain is refused -> retry later and stop the run (configuration);
 *   409: idempotency conflict or a concurrent identical request -> retry later;
 *   429: rate or daily quota limit -> retry later and stop the run;
 *   5xx: provider trouble -> retry later.
 */
export function classifyResendStatus(status: number): { retry: boolean; stopBatch: boolean; reason: string } {
  if (status === 401 || status === 403) return { retry: true, stopBatch: true, reason: `provider refused the API key or sender (${status})` }
  if (status === 429) return { retry: true, stopBatch: true, reason: 'provider rate or quota limit (429)' }
  if (status === 409) return { retry: true, stopBatch: false, reason: 'provider idempotency conflict (409)' }
  if (status >= 500) return { retry: true, stopBatch: false, reason: `provider error (${status})` }
  return { retry: false, stopBatch: false, reason: `provider rejected the message (${status})` }
}

export const RESEND_ENDPOINT = 'https://api.resend.com/emails'
const TIMEOUT_MS = 15_000

export function resendProvider(apiKey: string, fetchImpl: FetchLike = fetch as unknown as FetchLike): EmailProvider {
  return {
    name: 'resend',
    async send(message: OutgoingEmail): Promise<SendResult> {
      const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }
      if (message.idempotencyKey) headers['Idempotency-Key'] = message.idempotencyKey.slice(0, 256)
      const payload: Record<string, unknown> = {
        from: message.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
      }
      if (message.replyTo) payload.reply_to = message.replyTo
      if (message.attachments?.length) {
        payload.attachments = message.attachments.map((a) => ({ filename: a.filename, content: bytesToBase64(a.content) }))
      }
      let response
      try {
        const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(TIMEOUT_MS) : undefined
        response = await fetchImpl(RESEND_ENDPOINT, { method: 'POST', headers, body: JSON.stringify(payload), signal })
      } catch {
        return { ok: false, retry: true, stopBatch: false, reason: 'provider unreachable' }
      }
      if (response.ok) {
        let id: unknown
        try {
          id = ((await response.json()) as { id?: unknown } | null)?.id
        } catch {
          id = undefined
        }
        if (typeof id === 'string' && id.length > 0 && id.length <= 200) return { ok: true, id }
        return { ok: false, retry: true, stopBatch: false, reason: 'provider accepted without a message id', status: response.status }
      }
      return { ok: false, status: response.status, ...classifyResendStatus(response.status) }
    },
  }
}

/* ------------------------------------------------------------------ provider choice (7 December 2026) */

export type ProviderName = 'resend' | 'gmail_smtp'
export type ProviderSettings = {
  name: ProviderName
  /** The provider's credential (API key or App Password); '' when missing. Never logged. */
  credential: string
  /** The environment variable that holds the credential, for "missing settings" messages (names only). */
  credentialName: string
  /** Settings that are missing or inconsistent (environment variable names only, never values). */
  problems: string[]
  configured: boolean
}

/** The address inside an EMAIL_FROM value such as 'AQS E-Learning <me@gmail.com>' (lower case), or ''. */
export function fromAddress(from: string): string {
  const m = /<([^<>\s@]+@[^<>\s@]+)>\s*$/.exec(from.trim()) ?? /^([^<>\s@]+@[^<>\s@]+)$/.exec(from.trim())
  return m ? m[1].toLowerCase() : ''
}

/**
 * Which provider sends, and whether it is fully configured. get reads one environment variable.
 * Gmail rewrites the From address to the signed-in account, so EMAIL_FROM must use GMAIL_SMTP_USER's address;
 * a mismatch is reported rather than sent (the recipient would otherwise see a different sender).
 */
export function providerSettings(get: (name: string) => string | undefined): ProviderSettings {
  const v = (name: string) => (get(name) ?? '').trim()
  const choice = v('EMAIL_PROVIDER').toLowerCase() || 'resend'
  const from = v('EMAIL_FROM')
  if (choice === 'gmail_smtp') {
    const user = v('GMAIL_SMTP_USER').toLowerCase()
    const credential = get('GMAIL_SMTP_APP_PASSWORD') ?? ''
    const problems: string[] = []
    if (!user || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user)) problems.push('GMAIL_SMTP_USER')
    if (!credential) problems.push('GMAIL_SMTP_APP_PASSWORD')
    if (!from) problems.push('EMAIL_FROM')
    else if (user && fromAddress(from) !== user) problems.push('EMAIL_FROM (must use the GMAIL_SMTP_USER address)')
    return { name: 'gmail_smtp', credential, credentialName: 'GMAIL_SMTP_APP_PASSWORD', problems, configured: problems.length === 0 }
  }
  const problems: string[] = []
  if (choice !== 'resend') problems.push('EMAIL_PROVIDER (use resend or gmail_smtp)')
  const credential = get('RESEND_API_KEY') ?? ''
  if (!credential) problems.push('RESEND_API_KEY')
  if (!from) problems.push('EMAIL_FROM')
  return { name: 'resend', credential, credentialName: 'RESEND_API_KEY', problems, configured: problems.length === 0 }
}

/* ------------------------------------------------------------------ Gmail SMTP adapter (7 December 2026) */

export const GMAIL_SMTP = { host: 'smtp.gmail.com', port: 465, secure: true } as const

/** What the SMTP library returns or throws (nodemailer's shape), injected so tests need no network. */
export type SmtpSend = (message: {
  from: string
  to: string
  subject: string
  text: string
  html: string
  replyTo?: string
  attachments?: Array<{ filename: string; content: Uint8Array; contentType: string }>
}) => Promise<{ messageId?: unknown }>

/**
 * How an SMTP failure is handled (Gmail):
 *   authentication refused (EAUTH, 534, 535) or no credentials (ENOAUTH, nodemailer 8+): the App Password is
 *     wrong, revoked or missing -> retry later, stop the run;
 *   daily quota or rate limit (5.4.5, 421, 454, 4.7.x): retry later, stop the run;
 *   other temporary replies (4xx) and connection or timeout errors: retry later;
 *   permanent replies (5xx, e.g. an invalid recipient): the message is refused -> no retry.
 * Reasons never include the recipient or the server's full reply.
 */
export function classifySmtpError(error: unknown): { retry: boolean; stopBatch: boolean; reason: string; status?: number } {
  const e = (error ?? {}) as { code?: unknown; responseCode?: unknown; response?: unknown }
  const code = typeof e.code === 'string' ? e.code : ''
  const status = typeof e.responseCode === 'number' ? e.responseCode : undefined
  const reply = typeof e.response === 'string' ? e.response : ''
  if (code === 'EAUTH' || code === 'ENOAUTH' || status === 534 || status === 535) {
    return { retry: true, stopBatch: true, reason: `SMTP refused the sign-in (App Password)${status ? ` (${status})` : ''}`, status }
  }
  if (/\b5\.4\.5\b|\b4\.7\.\d+\b/.test(reply) || status === 421 || status === 454) {
    return { retry: true, stopBatch: true, reason: `SMTP sending limit reached${status ? ` (${status})` : ''}`, status }
  }
  if (status !== undefined && status >= 400 && status < 500) return { retry: true, stopBatch: false, reason: `SMTP temporary refusal (${status})`, status }
  if (status !== undefined && status >= 500) return { retry: false, stopBatch: false, reason: `SMTP rejected the message (${status})`, status }
  return { retry: true, stopBatch: false, reason: 'SMTP server unreachable or timed out' }
}

export function gmailSmtpProvider(smtpSend: SmtpSend): EmailProvider {
  return {
    name: 'gmail_smtp',
    async send(message: OutgoingEmail): Promise<SendResult> {
      try {
        const info = await smtpSend({
          from: message.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
          ...(message.replyTo ? { replyTo: message.replyTo } : {}),
          ...(message.attachments?.length
            ? { attachments: message.attachments.map((a) => ({ filename: a.filename, content: a.content, contentType: 'application/pdf' })) }
            : {}),
        })
        const id = info?.messageId
        if (typeof id === 'string' && id.length > 0 && id.length <= 200) return { ok: true, id }
        return { ok: false, retry: true, stopBatch: false, reason: 'SMTP accepted without a message id' }
      } catch (error) {
        return { ok: false, ...classifySmtpError(error) }
      }
    },
  }
}

/** Constant-time comparison of a presented secret with the configured one (configured must be >= 32 chars). */
export async function secretMatches(presented: string | null | undefined, configured: string): Promise<boolean> {
  if (!configured || configured.length < 32 || !presented) return false
  const enc = new TextEncoder()
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(presented)), crypto.subtle.digest('SHA-256', enc.encode(configured))])
  return bytesEqual(new Uint8Array(a), new Uint8Array(b))
}

/** Constant-time equality of two byte arrays (length difference is not secret). */
export function bytesEqual(x: Uint8Array, y: Uint8Array): boolean {
  if (x.length !== y.length) return false
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i]
  return diff === 0
}
