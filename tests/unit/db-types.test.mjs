// AQS: checks for the generated database types (agreement A-13).
// 1. The generator maps PostgreSQL types and function shapes as documented.
// 2. Every database function the frontend calls exists in src/live/database.types.ts, so the committed
//    types file and the frontend agree on names. (Shapes are checked by the TypeScript build; behaviour
//    and permissions only by pgTAP.)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tsType, functionShape } from '../../scripts/db-sandbox/generate-types.mjs'

const enums = { org_role: ['org_admin', 'instructor', 'learner'] }

test('scalar, array and enum types map to TypeScript', () => {
  assert.equal(tsType({ base: 'uuid' }, enums), 'string')
  assert.equal(tsType({ base: 'timestamptz' }, enums), 'string')
  assert.equal(tsType({ base: 'int8' }, enums), 'number')
  assert.equal(tsType({ base: 'numeric' }, enums), 'number')
  assert.equal(tsType({ base: 'bool' }, enums), 'boolean')
  assert.equal(tsType({ base: 'jsonb' }, enums), 'Json')
  assert.equal(tsType({ base: '_uuid', array: true, elem: 'uuid' }, enums), 'string[]')
  assert.equal(tsType({ base: 'org_role' }, enums), "Database['public']['Enums']['org_role']")
  assert.equal(tsType({ base: 'tsvector' }, enums), 'unknown')
})

test('arguments with defaults are optional; set-returning table functions return arrays of rows', () => {
  const shape = functionShape(
    {
      name: 'example',
      setof: true,
      ndefaults: 1,
      args: [
        { name: 'p_org', mode: 'i', base: 'uuid' },
        { name: 'p_limit', mode: 'i', base: 'int4' },
        { name: 'user_id', mode: 't', base: 'uuid' },
        { name: 'roles', mode: 't', base: '_org_role', array: true, elem: 'org_role' },
      ],
      returns: { base: 'record' },
    },
    enums,
  )
  assert.equal(shape.args, '{ p_org: string; p_limit?: number }')
  assert.equal(shape.returns, "{ user_id: string | null; roles: Database['public']['Enums']['org_role'][] | null }[]")
})

test('a function with no arguments takes an empty object', () => {
  const shape = functionShape({ name: 'f', setof: false, ndefaults: 0, args: [], returns: { base: 'bool' } }, enums)
  assert.equal(shape.args, 'Record<PropertyKey, never>')
  assert.equal(shape.returns, 'boolean')
})

function sourceFiles(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path))
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('database.types.ts')) out.push(path)
  }
  return out
}

test('every database function the live app calls is in the generated types', () => {
  const types = readFileSync('src/live/database.types.ts', 'utf8')
  const declared = new Set([...types.matchAll(/^ {6}([a-z_0-9]+):/gm)].map((m) => m[1]))
  const called = new Set()
  for (const file of sourceFiles('src/live')) {
    const text = readFileSync(file, 'utf8')
    for (const m of text.matchAll(/rpc(?:<[^>]*>)?\(\s*'([a-z_0-9]+)'/g)) called.add(m[1])
    for (const m of text.matchAll(/rpcIfPresent(?:<[^>]*>)?\(\s*'([a-z_0-9]+)'/g)) called.add(m[1])
  }
  assert.ok(called.size > 40, `expected to find the live app's calls, found ${called.size}`)
  const missing = [...called].filter((name) => !declared.has(name)).sort()
  assert.deepEqual(missing, [], `called but not in database.types.ts: ${missing.join(', ')}`)
})
