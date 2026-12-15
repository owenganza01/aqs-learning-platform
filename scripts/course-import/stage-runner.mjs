#!/usr/bin/env node
// Prepares the staging import of the final course packages. It WRITES FILES ONLY; it never connects to a database.
//
//   node scripts/course-import/stage-runner.mjs <final-package-dir> <private-out-dir> [--rehearsal <sandbox-test.sql>]
//
// Output (keep <private-out-dir> private: it holds course content and the one-time decryption key):
//   payload.json        the exact course plans the import writes (all 14 courses, one JSON array)
//   payload.sha256      SHA-256 of payload.json; the import refuses to run on any other text
//   payload.asc         payload.json encrypted with GnuPG (AES-256, armored) using a random one-time key
//   key                 the one-time key (mode 600). Used only inside the import call, never committed
//   sql/01-backup.sql   creates schema aqs_backup_course_import with a copy of every public table, locked to the
//                       database owner, and checks each copy against the live table (row count and MD5)
//   sql/02-fetch.sql    asks pg_net to fetch payload.asc from a temporary branch at a pinned commit
//   sql/03-import.sql   one transaction: decrypt, check SHA-256, act as the named Platform Admin, import all courses
//                       through the authoring functions; any error writes nothing
//   sql/04-verify.sql   per-course counts (read-only)
//   sql/05-fingerprint.sql  every public table, leaving out the imported courses (read-only); must equal the
//                       "before" fingerprint
//   sql/06-rollback.sql removes only the imported drafts, and only while they are drafts with no learner records.
//                       Run only with the owner's written approval.
// Placeholders filled in at run time: {{COMMIT}}, {{REQUEST_ID}}, {{KEY}}, {{ACTOR}} (an instructor or admin of the
// owner organisation), {{ORG}} (the owner organisation).
// --rehearsal writes a pgTAP test that runs 03, 04, 05 and 06 in the throwaway sandbox, with the pg_net response
// replaced by the same encrypted file, so the exact staging SQL is proved before it touches staging.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, chmodSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { normalize, validate } from './normalize.mjs'
import { importBlock, payload, sha256, verifyQuery, fingerprintQuery, courseTotals, PUBLIC_TABLES } from './sql.mjs'

export const BACKUP_SCHEMA = 'aqs_backup_course_import'
/** Owner decision 15 December 2026 (B2B): organisation-owned, members only, learners assigned by an organisation admin. */
export const ACCESS = { orgSql: "'{{ORG}}'::uuid", visibility: 'organization', enrollmentPolicy: 'assigned' }
export const PAYLOAD_PATH = 'course-import/payload.asc'
const REPO = 'owenganza01/aqs-learning-platform'

export function backupSql() {
  const copies = PUBLIC_TABLES.map(({ name }) => `create table ${BACKUP_SCHEMA}.${name} as table public.${name};`).join('\n')
  const checks = PUBLIC_TABLES.map(({ name }) =>
    `select '${name}' as table_name,
  (select count(*) from public.${name})::int as live_rows, (select count(*) from ${BACKUP_SCHEMA}.${name})::int as backup_rows,
  (select coalesce(md5(string_agg(t::text, '|' order by t::text)), 'empty') from public.${name} t) =
  (select coalesce(md5(string_agg(t::text, '|' order by t::text)), 'empty') from ${BACKUP_SCHEMA}.${name} t) as identical`).join('\nunion all ')
  return `-- Verified backup before the course import: a copy of every public table, readable only by the database owner.
begin;
create schema ${BACKUP_SCHEMA};
revoke all on schema ${BACKUP_SCHEMA} from public, anon, authenticated, service_role;
${copies}
revoke all on all tables in schema ${BACKUP_SCHEMA} from public, anon, authenticated, service_role;
commit;
-- Verification: every line must show identical = true.
${checks}
order by 1;`
}

export function fetchSql() {
  return `-- Fetch the encrypted payload from the temporary branch at a pinned commit (returns the pg_net request id).
select net.http_get('https://raw.githubusercontent.com/${REPO}/{{COMMIT}}/${PAYLOAD_PATH}') as request_id;`
}

export function importSql(courses, sha, { source = 'net' } = {}) {
  const from = source === 'net'
    ? `select content from net._http_response where id = {{REQUEST_ID}} and status_code = 200`
    : `select content from pg_temp.rehearsal_response`
  return `-- Course import: one transaction. Any error (wrong file, hash mismatch, existing slug, failed check) writes nothing.
begin;
create temp table course_import_payload on commit drop as
  select convert_from(extensions.pgp_sym_decrypt_bytea(extensions.dearmor((${from})), '{{KEY}}'), 'UTF8') as body;
grant select on course_import_payload to authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '{{ACTOR}}', 'role', 'authenticated')::text, true);
set local role authenticated;
${importBlock(courses, { expectedSha: sha, sourceSql: '(select body from pg_temp.course_import_payload)', access: ACCESS })}
reset role;
commit;`
}

export function rollbackSql(courses) {
  const slugs = courses.map((c) => `'${c.slug}'`).join(', ')
  const byCourse = ['quiz_question_explanations', 'quiz_option_keys', 'quiz_options', 'quiz_questions', 'quizzes', 'lesson_resources', 'lesson_caption_tracks', 'lesson_contents', 'lessons', 'course_modules']
  return `-- Withdraw the course import. RUN ONLY WITH THE OWNER'S WRITTEN APPROVAL.
-- Courses are never deleted (database rule, private.courses_guard), so this does not delete course records. For
-- the imported courses only, and only while every one is still a draft with no enrolment, progress, attempt or
-- certificate, it removes their content (allowed for drafts) and renames each draft "ZZ Withdrawn import ..." with
-- a "zz-withdrawn-" slug, so the original slugs are free again. Drafts are never visible to learners.
begin;
create temp table rollback_ids on commit drop as select id from public.courses where org_id = ${ACCESS.orgSql} and slug::text in (${slugs});
do $rb$
begin
  if (select count(*) from pg_temp.rollback_ids) <> ${courses.length} then raise exception 'AQS rollback: expected ${courses.length} imported courses'; end if;
  if exists (select 1 from public.courses where id in (select id from pg_temp.rollback_ids) and (status <> 'draft' or publication_requested_at is not null)) then
    raise exception 'AQS rollback: an imported course is no longer a plain draft; archive it instead';
  end if;
  if exists (select 1 from public.enrollments where course_id in (select id from pg_temp.rollback_ids))
     or exists (select 1 from public.lesson_progress where course_id in (select id from pg_temp.rollback_ids))
     or exists (select 1 from public.quiz_attempts where course_id in (select id from pg_temp.rollback_ids))
     or exists (select 1 from public.certificates where course_id in (select id from pg_temp.rollback_ids)) then
    raise exception 'AQS rollback: learner records exist for an imported course; nothing changed';
  end if;
end
$rb$;
${byCourse.map((t) => `delete from public.${t} where course_id in (select id from pg_temp.rollback_ids);`).join('\n')}
update public.courses
   set title = left('ZZ Withdrawn import ' || title, 200),
       slug = left('zz-withdrawn-' || slug::text, 80)::extensions.citext,
       summary = '', updated_at = now()
 where id in (select id from pg_temp.rollback_ids);
commit;`
}

function main(argv) {
  const [pkg, out] = argv
  if (!pkg || !out) {
    console.error('usage: node scripts/course-import/stage-runner.mjs <final-package-dir> <private-out-dir> [--rehearsal <file>]')
    process.exit(2)
  }
  const plans = readdirSync(pkg).filter((f) => statSync(join(pkg, f)).isDirectory()).sort()
    .map((f) => normalize(JSON.parse(readFileSync(join(pkg, f, 'course.json'), 'utf8'))))
  for (const p of plans) {
    const { errors } = validate(p)
    if (errors.length) throw new Error(`${p.id}: ${errors.join('; ')}`)
  }
  const courses = plans.map((p) => p.course)
  const json = payload(courses)
  const sha = sha256(json)
  mkdirSync(join(out, 'sql'), { recursive: true })
  writeFileSync(join(out, 'payload.json'), json)
  writeFileSync(join(out, 'payload.sha256'), `${sha}  payload.json\n`)
  const keyFile = join(out, 'key')
  if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32).toString('hex'), { mode: 0o600 })
  chmodSync(keyFile, 0o600)
  execFileSync('gpg', ['--batch', '--yes', '--symmetric', '--cipher-algo', 'AES256', '--compress-algo', 'zlib', '--armor',
    '--passphrase-file', keyFile, '--pinentry-mode', 'loopback', '--output', join(out, 'payload.asc'), join(out, 'payload.json')], { stdio: 'pipe' })
  writeFileSync(join(out, 'sql/01-backup.sql'), backupSql())
  writeFileSync(join(out, 'sql/02-fetch.sql'), fetchSql())
  writeFileSync(join(out, 'sql/03-import.sql'), importSql(courses, sha))
  writeFileSync(join(out, 'sql/04-verify.sql'), verifyQuery(courses, { orgSql: ACCESS.orgSql }))
  writeFileSync(join(out, 'sql/05-fingerprint.sql'), fingerprintQuery(courses, { orgSql: ACCESS.orgSql }))
  writeFileSync(join(out, 'sql/06-rollback.sql'), rollbackSql(courses))
  const t = courseTotals(courses)
  console.log(`payload ${json.length} bytes, sha256 ${sha}; encrypted ${statSync(join(out, 'payload.asc')).size} bytes`)
  console.log(`will import ${t.courses} courses, ${t.modules} modules, ${t.lessons} lessons (${t.reading} reading, ${t.quizzes} quizzes), ${t.questions} questions, ${t.options} options, ${t.explained} explanations`)

  const ri = argv.indexOf('--rehearsal')
  if (ri >= 0) writeFileSync(argv[ri + 1], rehearsal(courses, sha, readFileSync(join(out, 'payload.asc'), 'utf8'), readFileSync(keyFile, 'utf8')))
}

/** pgTAP test running the exact staging SQL (03 import, 04 verify, 05 fingerprint, 06 rollback) in the sandbox. */
function rehearsal(courses, sha, armored, key) {
  const actor = '00000000-0000-4000-8000-0000000d0001'
  const pa = '00000000-0000-4000-8000-0000000d0002'
  const t = courseTotals(courses)
  const org = "current_setting('reh.org')::uuid"
  const fill = (s) => s.replaceAll('{{KEY}}', key).replaceAll('{{ACTOR}}', actor).replaceAll("'{{ORG}}'::uuid", org)
  const fp = fill(fingerprintQuery(courses, { orgSql: ACCESS.orgSql })).replace(/;\s*$/, '')
  const verify = fill(verifyQuery(courses, { orgSql: ACCESS.orgSql })).replace(/;\s*$/, '')
  const slugs = courses.map((c) => `'${c.slug}'`).join(', ')
  if (armored.includes('$asc$')) throw new Error('unexpected quote tag in armored payload')
  return `-- Generated by scripts/course-import/stage-runner.mjs --rehearsal (sandbox only; the sandbox is thrown away).
create extension if not exists pgtap with schema extensions;
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_depend d on d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
           join pg_extension e on e.oid = d.refobjid and e.extname = 'pgtap'
  loop execute format('grant execute on function %s to anon, authenticated, service_role', f); end loop; end $$;
select plan(9);
create temp table rehearsal_response as select $asc$${armored}$asc$::text as content;
insert into auth.users (id, email, raw_user_meta_data) values ('${actor}', 'zz-import-actor@example.test', '{"full_name": "ZZ Import Actor"}'),
  ('${pa}', 'zz-import-pa@example.test', '{"full_name": "ZZ Import Platform Admin"}');
select private.grant_platform_admin('${pa}', 'ZZ rehearsal', 'course import rehearsal');
select set_config('request.jwt.claims', json_build_object('sub', '${pa}', 'role', 'authenticated')::text, false);
set role authenticated;
select set_config('reh.org', public.create_organization('ZZ Rehearsal Org', 'zz-rehearsal-org')::text, false);
select public.grant_org_role(current_setting('reh.org')::uuid, '${actor}', 'instructor');
reset role;
create temp table fp_before as ${fp};
create temp table courses_before as select count(*)::int as n from public.courses;

${fill(importSql(courses, sha, { source: 'rehearsal' }))}

select is((select count(*)::int from public.courses where org_id = ${org} and status = 'draft' and visibility = 'organization' and enrollment_policy = 'assigned' and slug::text in (${slugs})), ${t.courses}, 'rehearsal: the staging import SQL created ${t.courses} organisation-only drafts');
select is((select sum(modules)::int from (${verify}) v), ${t.modules}, 'rehearsal: ${t.modules} modules');
select is((select sum(lessons)::int from (${verify}) v), ${t.lessons}, 'rehearsal: ${t.lessons} lessons');
select is((select sum(lesson_texts)::int from (${verify}) v), ${t.reading}, 'rehearsal: ${t.reading} lesson texts');
select is((select sum(correct_keys)::int from (${verify}) v), ${t.questions}, 'rehearsal: ${t.questions} correct keys, one per question');
select is((select count(distinct created_by)::int from public.courses where org_id = ${org} and slug::text in (${slugs}) and created_by = '${actor}'), 1, 'rehearsal: courses are recorded as created by the named instructor');
select is((select count(*)::int from (${fp}) a full join fp_before b using (table_name, rows, md5) where a.table_name is null or b.table_name is null), 0, 'rehearsal: fingerprint of existing data unchanged after the import');

create temp table imported_ids as select id from public.courses where org_id = ${org} and slug::text in (${slugs});
${fill(rollbackSql(courses))}

select is((select count(*)::int from public.courses where org_id = ${org} and slug::text in (${slugs})) + (select count(*)::int from public.course_modules where course_id in (select id from imported_ids)) + (select count(*)::int from public.lessons where course_id in (select id from imported_ids)), 0, 'rehearsal: rollback freed the slugs and removed all imported content');
select is((select count(*)::int from (${fill(fingerprintQuery(courses, { importedIdsSql: '(select id from imported_ids)', orgSql: ACCESS.orgSql })).replace(/;\s*$/, '')}) a full join fp_before b using (table_name, rows, md5) where a.table_name is null or b.table_name is null), 0, 'rehearsal: fingerprint of existing data unchanged after rollback');
select * from finish();
`
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2))
