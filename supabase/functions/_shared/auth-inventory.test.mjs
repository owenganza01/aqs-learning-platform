// AQS-SEC-10: every Edge Function runs with verify_jwt = false (supabase/config.toml), so each one must
// authenticate in its own code. This test lists every function with the way it authenticates, and fails
// when a function is added without an entry here, or when a listed check disappears from its source.
// It checks the wiring only; each function's own tests cover the behaviour of its check.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const functionsDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const configToml = readFileSync(join(functionsDir, '..', 'config.toml'), 'utf8')

// session:   a signed-in user; callerClient() verifies the JWT with getClaims and requires role authenticated.
// secret:    a scheduler; the named header is compared in constant time (secretMatches) with a secret of 32+ characters.
// vault-secret: a scheduler whose shared secret lives only in Vault; the database compares the named header
//            (public.retention_caller_ok, 32+ characters) and the function holds no secret of its own.
// signature: a provider webhook; the Svix signature is verified before anything is recorded.
// public:    callable without a session by design; the reason is recorded here.
const INVENTORY = {
  'certificate-generate': { kind: 'secret', header: 'x-certificate-secret' },
  'certificate-url': { kind: 'session' },
  'certificate-verify': { kind: 'public', reason: 'anyone may check a certificate code; the database returns only the public fields' },
  'domain-verify': { kind: 'session' },
  'email-send': { kind: 'secret', header: 'x-email-secret' },
  'email-webhook': { kind: 'signature' },
  invitations: { kind: 'session' },
  'media-url': { kind: 'session' },
  'organisation-request': {
    kind: 'public',
    reason: 'workspace requests come from people without an account; document_url needs a session',
    alsoSession: true,
  },
  'r2-upload': { kind: 'session' },
  'retention-run': { kind: 'vault-secret', header: 'x-retention-secret' },
  'storage-cleanup': { kind: 'secret', header: 'x-cleanup-secret' },
  'youtube-connect': { kind: 'session' },
  'youtube-upload': { kind: 'secret', header: 'x-youtube-secret' },
  'youtube-verify': { kind: 'session' },
}

const deployed = readdirSync(functionsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_') && existsSync(join(functionsDir, entry.name, 'index.ts')))
  .map((entry) => entry.name)
  .sort()

const source = (name) =>
  readdirSync(join(functionsDir, name))
    .filter((file) => file.endsWith('.ts') && !file.includes('.test.'))
    .map((file) => readFileSync(join(functionsDir, name, file), 'utf8'))
    .join('\n')

test('every function has an entry in the auth inventory, and every entry is a function', () => {
  assert.deepEqual(deployed, Object.keys(INVENTORY).sort())
})

test('config.toml has an explicit verify_jwt setting for every function', () => {
  for (const name of deployed) {
    assert.match(configToml, new RegExp(`\\[functions\\.${name}\\]\\s*\\nverify_jwt\\s*=\\s*(true|false)`), name)
  }
})

for (const [name, entry] of Object.entries(INVENTORY)) {
  test(`${name} authenticates as listed (${entry.kind})`, () => {
    const code = source(name)
    const index = readFileSync(join(functionsDir, name, 'index.ts'), 'utf8')
    if (entry.kind === 'session' || entry.alsoSession) {
      assert.match(index, /callerClient\(req\)/, `${name}: callerClient(req)`)
    }
    if (entry.kind === 'session') {
      assert.doesNotMatch(index, /secretMatches\(/, `${name}: a session function does not also accept a scheduler secret`)
    }
    if (entry.kind === 'secret') {
      assert.match(index, /secretMatches\(/, `${name}: secretMatches`)
      assert.ok(code.includes(`'${entry.header}'`), `${name}: reads ${entry.header}`)
      assert.doesNotMatch(index, /callerClient\(/, `${name}: a scheduler function never accepts a user session`)
    }
    if (entry.kind === 'vault-secret') {
      assert.ok(index.includes(`'${entry.header}'`), `${name}: reads ${entry.header}`)
      assert.match(index, /checkCaller\(/, `${name}: checks the caller before anything else`)
      assert.match(index, /'retention_caller_ok'/, `${name}: the database compares the secret`)
      assert.doesNotMatch(index, /callerClient\(/, `${name}: a scheduler function never accepts a user session`)
    }
    if (entry.kind === 'signature') {
      assert.ok(index.includes("'svix-signature'"), `${name}: passes the Svix signature`)
      assert.match(code, /RESEND_WEBHOOK_SECRET/, `${name}: verifies with the webhook secret`)
    }
    if (entry.kind === 'public') {
      assert.ok(entry.reason && entry.reason.length > 10, `${name}: a public function records why`)
    }
  })
}

test('callerClient rejects a request without a user session before any database call', () => {
  const http = readFileSync(join(functionsDir, '_shared', 'http.ts'), 'utf8')
  const body = http.slice(http.indexOf('export async function callerClient'), http.indexOf('export function adminClient'))
  assert.match(body, /if \(!token\) throw new FunctionError\('forbidden'/)
  assert.match(body, /getClaims\(token\)/)
  assert.match(body, /!isUserSession\(data\?\.claims\)\) throw/)
})
