-- =============================================================================
-- Tests for migration 0047 (why a course was declined; decision D46). Synthetic data; rolled back.
-- People: PA 7d0 | Org A: AADM 7d1 org admin, AINS 7d2 instructor (course staff), AL 7d3 learner
--   | Org B: BADM 7d4 org admin, BL 7d5 learner. Course T (Org A) and P (platform): drafts.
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
create function pg_temp.act_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.act_as(uuid) to authenticated;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('t.' || p_name)::uuid $$;
grant execute on function pg_temp.id(text) to anon, authenticated;
create function pg_temp.u(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000000' || p)::uuid $$;
grant execute on function pg_temp.u(text) to anon, authenticated;
create function pg_temp.p12_accept(p_org uuid, p_admin uuid) returns void language sql security definer as $p12$
  insert into public.invitations (org_id, email, role, token_hash, status, invited_by, accepted_by, accepted_at)
  select p_org, p.email, 'org_admin', sha256(convert_to('p12-fixture-' || p_org::text || p_admin::text, 'UTF8')),
         'accepted', p_admin, p_admin, now()
    from public.profiles p where p.id = p_admin;
$p12$;
grant execute on function pg_temp.p12_accept(uuid, uuid) to authenticated;

select plan(17);

insert into auth.users (id, email, raw_user_meta_data) values
  (pg_temp.u('7d0'), 'dtpa@example.test',  '{"full_name": "Pat Platform"}'),
  (pg_temp.u('7d1'), 'dtadm@example.test', '{"full_name": "Ada Admin"}'),
  (pg_temp.u('7d2'), 'dtins@example.test', '{"full_name": "Ina Instructor"}'),
  (pg_temp.u('7d3'), 'dtl1@example.test',  '{"full_name": "Lea One"}'),
  (pg_temp.u('7d4'), 'dtbad@example.test', '{"full_name": "Bea Admin"}'),
  (pg_temp.u('7d5'), 'dtbl@example.test',  '{"full_name": "Bo Learner"}');
select private.grant_platform_admin(pg_temp.u('7d0'), 'AQS Owner (test)', 'PA for decline reason tests');

set local role authenticated;
select pg_temp.act_as(pg_temp.u('7d0'));
select set_config('t.org_a', public.create_organization('Facts Org A', 'decl-org-a')::text, true);
select set_config('t.org_b', public.create_organization('Facts Org B', 'decl-org-b')::text, true);
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('7d1'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('7d2'), 'instructor');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('7d3'), 'learner');
select public.grant_org_role(pg_temp.id('org_b'), pg_temp.u('7d4'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_b'), pg_temp.u('7d5'), 'learner');
select pg_temp.p12_accept(pg_temp.id('org_a'), pg_temp.u('7d1'));
select pg_temp.p12_accept(pg_temp.id('org_b'), pg_temp.u('7d4'));
select public.set_organization_status(pg_temp.id('org_a'), 'active');
select public.set_organization_status(pg_temp.id('org_b'), 'active');

-- Course T (Org A), published
select pg_temp.act_as(pg_temp.u('7d2'));
select set_config('t.t', public.create_course(pg_temp.id('org_a'), 'Facts course', 'decl-course')::text, true);
select set_config('t.m', public.add_course_module(pg_temp.id('t'), 'Module one')::text, true);
select set_config('t.r', public.add_lesson(pg_temp.id('m'), 'Reading', 'reading')::text, true);
select public.set_lesson_body(pg_temp.id('r'), 'Lesson text');

create function pg_temp.why(p_course uuid) returns text language sql as $$
  select coalesce((select reason || '|' || (declined_at is not null) from public.course_last_decline(p_course)), 'nothing') $$;
grant execute on function pg_temp.why(uuid) to authenticated;

select is(pg_temp.why(pg_temp.id('t')), 'nothing', 'a draft never proposed has no decline');
select public.request_course_publication(pg_temp.id('t'));
select is(pg_temp.why(pg_temp.id('t')), 'nothing', 'nor has one waiting for its first decision');

select pg_temp.act_as(pg_temp.u('7d1'));
select public.decline_course_publication(pg_temp.id('t'), '  Add the emergency numbers.  ');
select is(pg_temp.why(pg_temp.id('t')), 'Add the emergency numbers.|true', 'the owning organization''s admin reads the reason');
select pg_temp.act_as(pg_temp.u('7d2'));
select is(pg_temp.why(pg_temp.id('t')), 'Add the emergency numbers.|true', 'the proposer, on the course staff, reads the reason');
select is(pg_temp.why(gen_random_uuid()), 'nothing', 'an unknown course gives nothing');
select pg_temp.act_as(pg_temp.u('7d3'));
select is(pg_temp.why(pg_temp.id('t')), 'nothing', 'a learner of the organization gets nothing');
select pg_temp.act_as(pg_temp.u('7d4'));
select is(pg_temp.why(pg_temp.id('t')), 'nothing', 'another organization''s admin gets nothing');
select pg_temp.act_as(pg_temp.u('7d0'));
select is(pg_temp.why(pg_temp.id('t')), 'nothing', 'a Platform Admin gets nothing about an organization''s course');

-- The latest decision only
select pg_temp.act_as(pg_temp.u('7d2'));
select public.request_course_publication(pg_temp.id('t'));
select is(pg_temp.why(pg_temp.id('t')), 'nothing', 'proposing again clears it');
select public.withdraw_course_publication_request(pg_temp.id('t'));
select is(pg_temp.why(pg_temp.id('t')), 'Add the emergency numbers.|true', 'withdrawing brings the reason back');
select public.request_course_publication(pg_temp.id('t'));
select pg_temp.act_as(pg_temp.u('7d1'));
select public.decline_course_publication(pg_temp.id('t'), 'Second reason.');
select is(pg_temp.why(pg_temp.id('t')), 'Second reason.|true', 'a second decline shows the second reason');
select pg_temp.act_as(pg_temp.u('7d2'));
select public.request_course_publication(pg_temp.id('t'));
select pg_temp.act_as(pg_temp.u('7d1'));
select public.approve_course_publication(pg_temp.id('t'));
select is(pg_temp.why(pg_temp.id('t')), 'nothing', 'a published course has none');

-- A platform course
select pg_temp.act_as(pg_temp.u('7d0'));
select set_config('t.p', public.create_course(null, 'Platform course', 'decl-platform')::text, true);
select is(pg_temp.why(pg_temp.id('p')), 'nothing', 'a platform draft: nothing yet, and no error');
reset role;
select private.course_audit('course.publication_decline', c, '{"reason": "Too short."}') from public.courses c where c.id = pg_temp.id('p');
set local role authenticated;
select is(pg_temp.why(pg_temp.id('p')), 'Too short.|true', 'a Platform Admin reads why a platform course was declined');
select pg_temp.act_as(pg_temp.u('7d1'));
select is(pg_temp.why(pg_temp.id('p')), 'nothing', 'an Organization Admin gets nothing about a platform course');
reset role;

select ok(has_function_privilege('authenticated', 'public.course_last_decline(uuid)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.course_last_decline(uuid)', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.course_last_decline(uuid)', 'EXECUTE'),
  'only signed-in people may call it');
select ok(not has_table_privilege('authenticated', 'private.organization_audit', 'SELECT'), 'the audit log itself stays closed');
select * from finish();
rollback;
