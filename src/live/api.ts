import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { noteCall } from './kept-data'
import { refusalText } from './refusal-text'

/*
 * Thin access layer for live data. Every write goes through a database function (T5); the
 * database decides who may do what (row rules and checked functions), and this file only
 * turns its answers into errors the pages can show. Hiding a button is never the security
 * control: a refused call comes back as AppError('forbidden').
 */

export type AppErrorKind = 'forbidden' | 'invalid' | 'rule' | 'changed' | 'not-found' | 'network' | 'unavailable' | 'unknown'

export class AppError extends Error {
  readonly kind: AppErrorKind
  constructor(kind: AppErrorKind, message: string) {
    super(message)
    this.kind = kind
    this.name = 'AppError'
  }
}

const GENERIC: Record<AppErrorKind, string> = {
  forbidden: 'You do not have permission to do that.',
  invalid: 'Please check what you entered and try again.',
  rule: "That didn't work. Please try again.",
  changed: 'This lesson has a newer version, so your changes are not saved yet.',
  'not-found': "We couldn't find what you were looking for.",
  network: 'We could not reach the server. Check your connection and try again.',
  unavailable: "This feature isn't available on this site right now.",
  unknown: 'Something went wrong. Please try again.',
}

type DbError = { code?: string; message?: string; details?: string | null; hint?: string | null }

/** Messages raised by AQS functions start with "AQS: " and are written for people. */
function friendly(message: string | undefined): string | null {
  if (!message) return null
  const match = /^AQS: (.+)$/s.exec(message.trim())
  if (!match) return null
  // 'not permitted' alone stays as it is: toAppError replaces it with a fuller sentence.
  return match[1] === 'not permitted' ? match[1] : refusalText(match[1])
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error
  if (error instanceof TypeError) return new AppError('network', GENERIC.network)
  const db = (error ?? {}) as DbError
  const text = friendly(db.message)
  switch (db.code) {
    case '42501':
      // A refusal never says why beyond what the function chose to say (no existence leaks).
      return new AppError('forbidden', text && text.toLowerCase() !== 'not permitted' ? text : GENERIC.forbidden)
    case '22023':
    case '23514':
    case '22P02':
      return new AppError('invalid', text ?? GENERIC.invalid)
    case '22007': // invalid date or time format
    case '22008': // date or time out of range (for example the year 12027)
      return new AppError('invalid', text ?? 'Please check the date and try again.')
    case '23505':
      // Already there. Only an organization's web address is chosen by a person and can be changed by them (issue 28).
      return new AppError('unknown', text ?? (db.message?.includes('organizations_slug') ? 'That web address is already in use. Choose another.' : GENERIC.unknown))
    case 'P0001':
      return new AppError('rule', text ?? GENERIC.rule)
    case 'PT409': // 0053: someone saved another version since this one was opened (issue 84)
      return new AppError('changed', GENERIC.changed)
    case 'PGRST116':
      return new AppError('not-found', GENERIC['not-found'])
    default:
      return new AppError('unknown', text ?? GENERIC.unknown)
  }
}

export function client(): SupabaseClient {
  if (!supabase) throw new AppError('unavailable', GENERIC.unavailable)
  return supabase
}

/** Call a database function and return its result, or throw an AppError. */
export async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  let result
  try {
    result = await client().rpc(fn, args ?? {})
  } catch (error) {
    throw toAppError(error)
  } finally {
    noteCall(fn)
  }
  if (result.error) throw toAppError(result.error)
  return result.data as T
}

/** Run a table query built from the client and return its rows, or throw an AppError. */
export async function query<T>(
  build: (db: SupabaseClient) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T> {
  let result
  try {
    result = await build(client())
  } catch (error) {
    throw toAppError(error)
  }
  if (result.error) throw toAppError(result.error)
  return result.data as T
}

/** Call an Edge Function with the signed-in person's token. */
export async function callFunction<T>(name: string, body: Record<string, unknown> | FormData): Promise<T> {
  let result
  try {
    result = await client().functions.invoke(name, { body })
  } catch (error) {
    throw toAppError(error)
  } finally {
    noteCall(name)
  }
  if (result.error) {
    // Edge Functions answer { error: { kind, message } } with a 4xx status.
    const context = (result.error as { context?: Response }).context
    if (context && typeof context.json === 'function') {
      try {
        const payload = (await context.json()) as { error?: { kind?: AppErrorKind; message?: string } }
        if (payload.error?.kind) {
          throw new AppError(payload.error.kind, payload.error.message ?? GENERIC[payload.error.kind])
        }
      } catch (inner) {
        if (inner instanceof AppError) throw inner
      }
    }
    throw new AppError('unknown', GENERIC.unknown)
  }
  return result.data as T
}

export function errorMessage(error: unknown): string {
  return toAppError(error).message
}

/** Calls a function that a database may not have yet (0018, 0042); `missing` before that. */
export async function rpcIfPresent<T>(fn: string, args: Record<string, unknown>): Promise<{ missing: true } | { missing: false; value: T }> {
  const { data, error } = await client().rpc(fn, args)
  noteCall(fn)
  if (error?.code === 'PGRST202') return { missing: true } // Transition only: remove once 0018 is applied everywhere.
  if (error) throw toAppError(error)
  return { missing: false, value: data as T }
}
