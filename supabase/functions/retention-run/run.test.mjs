// Unit tests for retention-run (0038, OD-12). Fakes only; nothing here contacts Supabase.
// Run: node --experimental-strip-types --test supabase/functions/retention-run/run.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FunctionError } from '../_shared/core.ts'
import * as r from './run.ts'

const fake = (plan, removeResult = 'ok') => {
  const calls = { removed: [], applied: null, dry: 0 }
  return {
    calls,
    deps: {
      plan: async () => plan,
      removeFiles: async (paths) => {
        calls.removed.push(...paths)
        if (removeResult === 'error') throw new Error('storage down')
        return removeResult === 'ok' ? paths : removeResult
      },
      apply: async (ids) => {
        calls.applied = ids
        return { request_documents: ids.length, emails: 2 }
      },
      recordDryRun: async () => {
        calls.dry++
        return { request_documents: 1, emails: 2 }
      },
    },
  }
}
const plan = { request_documents: 2, documents: [{ id: 'd1', object_path: 'r1/a.pdf' }, { id: 'd2', object_path: 'r1/b.pdf' }] }

test('mode: dry-run by default and for anything unknown; delete only when asked exactly', () => {
  assert.equal(r.runMode({}), 'dry-run')
  assert.equal(r.runMode({ mode: 'DELETE' }), 'dry-run')
  assert.equal(r.runMode({ mode: 'delete' }), 'delete')
})

test('a dry run records counts and deletes nothing', async () => {
  const f = fake(plan)
  assert.deepEqual(await r.run('dry-run', f.deps), { mode: 'dry-run', counts: { request_documents: 1, emails: 2 } })
  assert.deepEqual(f.calls.removed, [])
  assert.equal(f.calls.applied, null)
})

test('delete: files are removed first; only documents whose files are gone are deleted in the database', async () => {
  const f = fake(plan, ['r1/a.pdf'])
  const out = await r.run('delete', f.deps)
  assert.deepEqual(f.calls.removed, ['r1/a.pdf', 'r1/b.pdf'])
  assert.deepEqual(f.calls.applied, ['d1'])
  assert.deepEqual(out, { mode: 'delete', counts: { request_documents: 1, emails: 2 }, filesFailed: 1 })
})

test('delete: if Storage fails, no document row is deleted but the other rules still run', async () => {
  const f = fake(plan, 'error')
  const out = await r.run('delete', f.deps)
  assert.deepEqual(f.calls.applied, [])
  assert.equal(out.filesFailed, 2)
})

test('delete: with no documents due, Storage is not called', async () => {
  const f = fake({ documents: [] })
  await r.run('delete', f.deps)
  assert.deepEqual(f.calls.removed, [])
  assert.deepEqual(f.calls.applied, [])
})

test('delete: at most 1000 documents per run', async () => {
  const many = { documents: Array.from({ length: 1005 }, (_, i) => ({ id: `d${i}`, object_path: `r/${i}.pdf` })) }
  const f = fake(many)
  await r.run('delete', f.deps)
  assert.equal(f.calls.applied.length, 1000)
})

test('caller: refused without a matching secret', async () => {
  await assert.rejects(r.checkCaller(null, async () => true), (e) => e instanceof FunctionError && e.status === 401)
  await assert.rejects(r.checkCaller('x'.repeat(40), async () => false), (e) => e instanceof FunctionError && e.status === 401)
  await r.checkCaller('x'.repeat(40), async () => true)
})
