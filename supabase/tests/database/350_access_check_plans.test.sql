-- =============================================================================
-- Tests for migration 0040 (WP-3): the 11 course access checks keep their query plans.
-- Who may see what is covered by the existing suites (050, 056, 060, 061, 070, 280, 281, 900), which
-- run unchanged against the new versions. Here: the settings that make the checks safe are still in
-- place, missing input is still refused, and a right that is taken away stops at once in a session
-- that has already used the check (its plan is kept, its answer is not). Synthetic data only.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
             join pg_depend d on d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
             join pg_extension e on e.oid = d.refobjid and e.extname = 'pgtap'
  loop execute format('grant execute on function %s to anon, authenticated, service_role', f); end loop;
end $$;
select plan(12);

create temp table f on commit drop as
  select n.nspname || '.' || p.proname as name, p.*, l.lanname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_language l on l.oid = p.prolang
   where n.nspname || '.' || p.proname in (
     'authz.is_platform_admin', 'authz.has_org_role', 'authz.is_org_member', 'authz.is_course_staff',
     'authz.is_course_org_admin', 'authz.can_view_course', 'authz.can_view_course_content',
     'private.person_is_platform_admin', 'private.person_is_instructor_anywhere',
     'private.person_may_be_course_staff', 'private.caller_enrolment_opens_course');

select is((select count(*)::int from f where lanname = 'plpgsql'), 11, '0040: all 11 checks keep their plans (plpgsql)');
select is((select count(*)::int from f where provolatile = 's' and proconfig = array['search_path=""']), 11,
          '0040: all are STABLE with an empty search_path');
select is((select string_agg(name, ' ' order by name) from f where prosecdef),
          'authz.can_view_course authz.can_view_course_content authz.has_org_role authz.is_course_org_admin authz.is_course_staff authz.is_org_member authz.is_platform_admin',
          '0040: exactly the authz checks are SECURITY DEFINER');
select is((select count(*)::int from f where has_function_privilege('anon', oid, 'execute')), 0, '0040: visitors cannot call any of them');
select is((select count(*)::int from f where name like 'private.%' and has_function_privilege('authenticated', oid, 'execute')), 0,
          '0040: signed-in people cannot call the private ones');

-- A platform course in draft: visible to a Platform Admin, and to nobody else.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-000000000c01', 'ap-pa@example.test',  '{"full_name": "ZZ Pat Platform"}'),
  ('00000000-0000-4000-8000-000000000c02', 'ap-pa2@example.test', '{"full_name": "ZZ Pim Platform"}');
select private.grant_platform_admin('00000000-0000-4000-8000-000000000c01', 'AQS Owner (test)', 'PA for access check tests');
insert into public.courses (id, owner_type, title, slug, visibility, created_by)
values ('00000000-0000-4000-8000-000000000c0c', 'platform', 'ZZ Plan Course', 'zz-plan-course', 'public', '00000000-0000-4000-8000-000000000c02');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000c01", "role": "authenticated"}', true);
select ok(authz.can_view_course('00000000-0000-4000-8000-000000000c0c'), '0040: a Platform Admin sees the draft platform course');
select is(authz.can_view_course(null), false, '0040: no course given is refused, not unknown');
select is(authz.can_view_course('00000000-0000-4000-8000-00000000dead'), false, '0040: an unknown course is refused');
select is(authz.has_org_role(null, null), false, '0040: no organization given is refused');

-- Same session, plans already kept: another person, then the same person after losing the right.
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000c02", "role": "authenticated"}', true);
select is(authz.can_view_course('00000000-0000-4000-8000-000000000c0c'), false, '0040: the next person in the session gets their own answer');
reset role;
select private.revoke_platform_admin('00000000-0000-4000-8000-000000000c01', 'AQS Owner (test)', 'PA removed for access check tests');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000c01", "role": "authenticated"}', true);
select is(authz.can_view_course('00000000-0000-4000-8000-000000000c0c'), false, '0040: a removed right stops at once');
select is((select count(*)::int from public.courses where id = '00000000-0000-4000-8000-000000000c0c'), 0, '0040: and the row is no longer returned');
reset role;
select * from finish();
rollback;
