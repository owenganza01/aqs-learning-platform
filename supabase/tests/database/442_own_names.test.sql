-- =============================================================================
-- Tests for migration 0053, part 3: a person's own records on their Profile (issues 73 and 97). Synthetic data; rolled back.
-- People: PA 8c0 | Org A: AADM 8c1 org admin, AINS 8c2 instructor, AL 8c3 active, SL 8c4 suspended, RL 8c5 removed learner
--   | Org S (suspended): SADM 8c7 org admin, AL too | OUT 8c6 no membership | DL 8c8 deactivated learner of Org A.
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
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('t.' || p_name)::uuid $$;
create function pg_temp.u(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000000' || p)::uuid $$;
create function pg_temp.p12_accept(p_org uuid, p_admin uuid) returns void language sql security definer as $p12$
  insert into public.invitations (org_id, email, role, token_hash, status, invited_by, accepted_by, accepted_at)
  select p_org, p.email, 'org_admin', sha256(convert_to('p12-fixture-' || p_org::text || p_admin::text, 'UTF8')),
         'accepted', p_admin, p_admin, now()
    from public.profiles p where p.id = p_admin;
$p12$;
grant execute on all functions in schema pg_temp to anon, authenticated;
grant execute on all functions in schema pg_temp to anon, authenticated;
create function pg_temp.names(p_who text) returns text language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.u(p_who));
  return (select coalesce(string_agg(n.name || case when n.org_id in (pg_temp.id('org_a'), pg_temp.id('org_s')) then '' else ' (wrong id)' end, ', ' order by n.name), 'nothing') from public.my_organization_names() n);
end $$;
grant execute on function pg_temp.names(text) to authenticated;

select plan(18);

select ok(to_regprocedure('public.my_organization_names()') is not null, 'the function exists');

insert into auth.users (id, email, raw_user_meta_data)
select pg_temp.u('8c' || n), 'n' || n || '@names.example.test', jsonb_build_object('full_name', name)
  from (values (0, 'Pat Platform'), (1, 'Ada Admin'), (2, 'Ina Instructor'), (3, 'Lea Old'), (4, 'Sam Suspended'), (5, 'Rob Removed'), (6, 'Olu Outside'), (7, 'Sue Admin'), (8, 'Dee Deactivated')) v(n, name);
select private.grant_platform_admin(pg_temp.u('8c0'), 'AQS Owner (test)', 'PA for name tests');

set local role authenticated;
select pg_temp.act_as(pg_temp.u('8c0'));
select set_config('t.org_a', public.create_organization('Names Org A', 'names-org-a')::text, true);
select set_config('t.org_s', public.create_organization('Names Org S', 'names-org-s')::text, true);
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u(who), r::public.org_role)
  from (values ('8c1', 'org_admin'), ('8c2', 'instructor'), ('8c3', 'learner'), ('8c4', 'learner'), ('8c5', 'learner'), ('8c8', 'learner')) v(who, r);
select public.grant_org_role(pg_temp.id('org_s'), pg_temp.u('8c7'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_s'), pg_temp.u('8c3'), 'learner');
select pg_temp.p12_accept(pg_temp.id('org_a'), pg_temp.u('8c1'));
select pg_temp.p12_accept(pg_temp.id('org_s'), pg_temp.u('8c7'));
select public.set_organization_status(pg_temp.id('org_a'), 'active');
select public.set_organization_status(pg_temp.id('org_s'), 'active');
select public.set_membership_status(pg_temp.id('org_a'), pg_temp.u('8c4'), 'suspended');
select public.set_membership_status(pg_temp.id('org_a'), pg_temp.u('8c5'), 'removed');
select public.set_organization_status(pg_temp.id('org_s'), 'suspended');

-- 97. The names of one's own organizations, whatever their state ----------------------------------------
select is(pg_temp.names(who), want, what)
  from (values ('8c1', 'Names Org A', 'an organization admin reads the name of their organization'), ('8c2', 'Names Org A', 'an instructor too'),
               ('8c3', 'Names Org A, Names Org S', 'an active learner reads both names, also of the suspended organization'),
               ('8c4', 'Names Org A', 'a suspended member still reads the name'), ('8c5', 'Names Org A', 'a removed member too'),
               ('8c7', 'Names Org S', 'the admin of a suspended organization reads only that name'),
               ('8c6', 'nothing', 'a person without a membership gets nothing'), ('8c0', 'nothing', 'a Platform Admin without a membership gets nothing')) v(who, want, what);
select pg_temp.act_as(pg_temp.u('8c5'));
select is((select count(*)::int from public.organizations), 0, 'the organization itself stays hidden from a removed member');
reset role;
update public.profiles set status = 'deactivated', deactivated_at = now() where id = pg_temp.u('8c8');
set local role authenticated;
select pg_temp.act_as(pg_temp.u('8c8'));
select throws_ok($$ select * from public.my_organization_names() $$, '42501', 'AQS: account is not active', 'a deactivated account is refused');
reset role;
select ok(has_function_privilege('authenticated', 'public.my_organization_names()', 'EXECUTE')
          and not has_function_privilege('anon', 'public.my_organization_names()', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.my_organization_names()', 'EXECUTE'), 'only signed-in people may call it');

-- 73. A certificate keeps the name it was given with ------------------------------------------------------
insert into public.certificate_templates (org_id, name, kind, file_path, file_size_bytes, page_width, page_height, placements, is_active, created_by, updated_by)
values (pg_temp.id('org_a'), 'Design', 'png', pg_temp.id('org_a') || '/' || gen_random_uuid() || '.png', 10, 800, 600, private.default_certificate_placements(), true, pg_temp.u('8c1'), pg_temp.u('8c1'));
insert into public.courses (id, owner_type, org_id, title, slug, status, visibility, enrollment_policy, created_by, publication_requested_by, publication_requested_at, published_by, published_at)
values (pg_temp.u('c53'), 'organization', pg_temp.id('org_a'), 'Names Course', 'names-course', 'published', 'organization', 'assigned', pg_temp.u('8c2'), pg_temp.u('8c2'), now(), pg_temp.u('8c1'), now());
insert into public.enrollments (course_id, user_id, org_id, source, status, assigned_by, completed_at)
values (pg_temp.u('c53'), pg_temp.u('8c3'), pg_temp.id('org_a'), 'assigned', 'completed', pg_temp.u('8c1'), now());
set local role authenticated;
select pg_temp.act_as(pg_temp.u('8c3'));
update public.profiles set full_name = 'Lea New' where id = pg_temp.u('8c3');
select is((select full_name from public.profiles where id = pg_temp.u('8c3')), 'Lea New', 'the learner changes their name after the course');
select is((select to_jsonb(c) ->> 'participant_name' from public.my_certificates() c), 'Lea Old', 'their certificate still gives the name they finished with');
select is((select array_agg(k order by k) from public.my_certificates() c, jsonb_object_keys(to_jsonb(c)) k),
  array['code', 'completed_at', 'course_id', 'course_title', 'generated_at', 'id', 'organization_name', 'participant_name', 'status'], 'that name is the only addition');
select pg_temp.act_as(pg_temp.u('8c4'));
select is((select count(*)::int from public.my_certificates()), 0, 'another learner gets none of it');
select pg_temp.act_as(pg_temp.u('8c6'));
select is((select count(*)::int from public.my_certificates()), 0, 'nor does an outsider');
reset role;
select ok(has_function_privilege('authenticated', 'public.my_certificates()', 'EXECUTE')
          and not has_function_privilege('anon', 'public.my_certificates()', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.my_certificates()', 'EXECUTE'), 'the rights of my_certificates are as before');

select * from finish();
rollback;
