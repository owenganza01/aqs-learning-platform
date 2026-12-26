-- One row that describes the application's database structure and who may use it. Read-only; no personal data, only
-- counts and checksums. Two databases with the same migrations give the same row, apart from service_role (see
-- docs/production-release-package.md). Used before and after a release.
with fn as (
  select n.nspname || '.' || p.proname || '/' || p.pronargs || '|' || md5(replace(p.prosrc, chr(13), '')) || '|' || p.prosecdef
    || '|' || has_function_privilege('anon', p.oid, 'execute') || '|' || has_function_privilege('authenticated', p.oid, 'execute') as line
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private', 'authz') and p.prokind = 'f'
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
), col as (
  select table_schema || '.' || table_name || '.' || column_name || '|' || data_type || '|' || is_nullable as line
  from information_schema.columns where table_schema in ('public', 'private', 'authz')
), rel as (
  select n.nspname || '.' || c.relname || '|' || c.relrowsecurity as line
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'private') and c.relkind = 'r'
), pol as (
  select schemaname || '.' || tablename || '.' || policyname || '|' || cmd || '|' || array_to_string(roles, ',') as line
  from pg_policies where schemaname in ('public', 'private', 'storage')
), con as (
  select n.nspname || '.' || c.relname || '.' || k.conname || '|' || k.contype::text as line
  from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private') and k.contype in ('c', 'f', 'p', 'u')
), trg as (
  select n.nspname || '.' || c.relname || '.' || t.tgname || '|' || t.tgenabled::text as line
  from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private') and not t.tgisinternal
), acl as (
  select table_schema || '.' || table_name || '.' || column_name || '|' || grantee || '|' || privilege_type as line
  from information_schema.column_privileges
  where table_schema in ('public', 'private') and grantee in ('anon', 'authenticated')
), every as (
  select 1 as o, 'functions' as part, line from fn union all select 2, 'columns', line from col union all select 3, 'tables', line from rel
  union all select 4, 'policies', line from pol union all select 5, 'constraints', line from con
  union all select 6, 'triggers', line from trg union all select 7, 'grants', line from acl
)
select string_agg(part || ' ' || n || ' ' || sum, ', ' order by o) as signature
from (select o, part, count(*) as n, left(md5(string_agg(line, chr(10) order by line collate "C")), 10) as sum from every group by o, part) s;
