// AQS: turn the catalogue JSON from generate-types.sql into src/live/database.types.ts (agreement A-13).
// Usage: node scripts/db-sandbox/generate-types.mjs <catalogue.json>   (prints the TypeScript file)
// The output has the shape supabase-js expects for createClient<Database>(), so the frontend data layer
// and the e2e-live mocks can be typed from one source. Deterministic: same schema, same file.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const SCALARS = {
  text: 'string', varchar: 'string', bpchar: 'string', citext: 'string', name: 'string', uuid: 'string',
  date: 'string', time: 'string', timetz: 'string', timestamp: 'string', timestamptz: 'string',
  interval: 'string', bytea: 'string', inet: 'string', cidr: 'string',
  int2: 'number', int4: 'number', int8: 'number', float4: 'number', float8: 'number', numeric: 'number', oid: 'number',
  bool: 'boolean',
  json: 'Json', jsonb: 'Json',
  void: 'undefined',
}

/** TypeScript type for one catalogue type entry ({ base, array, elem }). Unknown types become `unknown`. */
export function tsType(t, enums) {
  if (t.array) return `${tsType({ base: t.elem, array: false }, enums)}[]`
  if (enums[t.base]) return `Database['public']['Enums']['${t.base}']`
  return SCALARS[t.base] ?? 'unknown'
}

function key(name) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : JSON.stringify(name)
}

function rowFields(columns, enums, indent, { optional = false, nullable = true } = {}) {
  return columns
    .map((c) => {
      const base = tsType(c, enums)
      const type = nullable && c.nullable ? `${base} | null` : base
      return `${indent}${key(c.name)}${optional ? '?' : ''}: ${type}`
    })
    .join('\n')
}

/** Args and Returns for one function; overloads are combined by the caller. */
export function functionShape(f, enums) {
  const inArgs = f.args.filter((a) => a.mode === 'i' || a.mode === 'b' || a.mode === 'v')
  const outArgs = f.args.filter((a) => a.mode === 'o' || a.mode === 'b' || a.mode === 't')
  const firstDefault = inArgs.length - f.ndefaults
  const args = inArgs.length
    ? `{ ${inArgs.map((a, i) => `${key(a.name || `arg${i + 1}`)}${i >= firstDefault ? '?' : ''}: ${tsType(a, enums)}`).join('; ')} }`
    : 'Record<PropertyKey, never>'
  let one
  if (outArgs.length > 0 && (f.returns.base === 'record' || outArgs.length > 1)) {
    one = `{ ${outArgs.map((a) => `${key(a.name)}: ${tsType(a, enums)} | null`).join('; ')} }`
  } else if (f.returns.typtype === 'c' && f.returns.relcols) {
    one = `{ ${f.returns.relcols.map((c) => `${key(c.name)}: ${tsType(c, enums)}${c.nullable ? ' | null' : ''}`).join('; ')} }`
  } else if (f.returns.base === 'record') {
    one = 'Record<string, unknown>'
  } else {
    one = tsType(f.returns, enums)
  }
  return { args, returns: f.setof ? `${one.includes(' | ') && !one.startsWith('{') ? `(${one})` : one}[]` : one }
}

export function render(catalogue) {
  const enums = catalogue.enums ?? {}
  const relations = catalogue.relations ?? []
  const tables = relations.filter((r) => r.kind === 'r' || r.kind === 'p')
  const views = relations.filter((r) => r.kind === 'v' || r.kind === 'm')
  const byName = new Map()
  for (const f of catalogue.functions ?? []) {
    const shape = functionShape(f, enums)
    if (!byName.has(f.name)) byName.set(f.name, [])
    const list = byName.get(f.name)
    if (!list.some((s) => s.args === shape.args && s.returns === shape.returns)) list.push(shape)
  }
  const lines = []
  lines.push('// GENERATED FILE. Do not edit by hand.')
  lines.push('// Source: supabase/migrations, read from a throwaway sandbox by scripts/db-sandbox/generate-types.sh.')
  lines.push('// Regenerate after every migration; owned by Owen (agreement A-12, A-13). Types describe shapes only:')
  lines.push('// they prove nothing about permissions or behaviour, which pgTAP tests check.')
  lines.push('')
  lines.push('export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]')
  lines.push('')
  lines.push('export type Database = {')
  lines.push('  public: {')
  lines.push('    Tables: {')
  for (const t of tables) {
    lines.push(`      ${key(t.name)}: {`)
    lines.push('        Row: {')
    lines.push(rowFields(t.columns, enums, '          '))
    lines.push('        }')
    lines.push('        Insert: {')
    lines.push(rowFields(t.columns, enums, '          ', { optional: true }))
    lines.push('        }')
    lines.push('        Update: {')
    lines.push(rowFields(t.columns, enums, '          ', { optional: true }))
    lines.push('        }')
    lines.push('        Relationships: []')
    lines.push('      }')
  }
  lines.push('    }')
  lines.push('    Views: {')
  for (const v of views) {
    lines.push(`      ${key(v.name)}: {`)
    lines.push('        Row: {')
    lines.push(rowFields(v.columns, enums, '          '))
    lines.push('        }')
    lines.push('        Relationships: []')
    lines.push('      }')
  }
  lines.push('    }')
  lines.push('    Functions: {')
  for (const [name, shapes] of [...byName.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (shapes.length === 1) {
      lines.push(`      ${key(name)}: { Args: ${shapes[0].args}; Returns: ${shapes[0].returns} }`)
    } else {
      lines.push(`      ${key(name)}:`)
      for (const s of shapes) lines.push(`        | { Args: ${s.args}; Returns: ${s.returns} }`)
    }
  }
  lines.push('    }')
  lines.push('    Enums: {')
  for (const [name, labels] of Object.entries(enums).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    lines.push(`      ${key(name)}: ${labels.map((l) => JSON.stringify(l)).join(' | ')}`)
  }
  lines.push('    }')
  lines.push('    CompositeTypes: Record<string, never>')
  lines.push('  }')
  lines.push('}')
  lines.push('')
  lines.push("export type Tables<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Row']")
  lines.push("export type Enums<T extends keyof Database['public']['Enums']> = Database['public']['Enums'][T]")
  lines.push("export type Functions = Database['public']['Functions']")
  lines.push("export type FunctionArgs<T extends keyof Functions> = Functions[T] extends { Args: infer A } ? A : never")
  lines.push("export type FunctionReturns<T extends keyof Functions> = Functions[T] extends { Returns: infer R } ? R : never")
  lines.push('')
  return lines.join('\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(render(JSON.parse(readFileSync(process.argv[2], 'utf8'))))
}
