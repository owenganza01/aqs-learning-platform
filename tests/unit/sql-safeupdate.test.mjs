// Supabase loads safeupdate for API calls: an UPDATE or DELETE without WHERE fails there, even inside a
// security definer function, while it passes in the SQL editor and the sandbox (staging finding D-4,
// 15 Dec 2026). Every such statement in a migration is refused here, except the ones already applied
// and replaced by a later migration (listed with the migration that replaces them).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

const DIR = new URL('../../supabase/migrations/', import.meta.url)
const REPLACED = new Map([['20261213120000_0032_youtube_r2_upload.sql', ['private.youtube_connection']]]) // 0034

export function unguardedStatements(sql) {
  const code = sql.replace(/--[^\n]*/g, '')
  const found = []
  for (const m of code.matchAll(/\b(update|delete\s+from)\s+([a-z_."]+)([\s\S]*?);/gi)) {
    const [, verb, table, rest] = m
    if (/^update/i.test(verb) && !/\bset\b/i.test(rest)) continue // e.g. "for update", "on update"
    if (!/\bwhere\b/i.test(rest)) found.push(table)
  }
  return found
}

test('the scanner finds an UPDATE without WHERE and accepts one with WHERE', () => {
  assert.deepEqual(unguardedStatements('update private.t set a = 1;'), ['private.t'])
  assert.deepEqual(unguardedStatements('update private.t set a = 1 where id;'), [])
  assert.deepEqual(unguardedStatements('delete from private.t;'), ['private.t'])
  assert.deepEqual(unguardedStatements('select 1 from private.t for update;'), [])
})

test('no migration has an UPDATE or DELETE without WHERE (safeupdate)', () => {
  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.sql'))) {
    const found = unguardedStatements(readFileSync(new URL(file, DIR), 'utf8'))
    assert.deepEqual(found, REPLACED.get(file) ?? [], file)
  }
})
