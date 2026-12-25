-- =============================================================================
-- Tests for migration 0048 (correcting an organization's name; decision D46). Synthetic data; rolled back.
-- People: PA 7e0 | Org A: AADM 7e1 org admin, AINS 7e2 instructor, AL 7e3 learner | Org B: BADM 7e4 org admin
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

select plan(13);

insert into auth.users (id, email, raw_user_meta_data) values
  (pg_temp.u('7e0'), 'etpa@example.test',  '{"full_name": "Pat Platform"}'),
  (pg_temp.u('7e1'), 'etadm@example.test', '{"full_name": "Ada Admin"}'),
  (pg_temp.u('7e2'), 'etins@example.test', '{"full_name": "Ina Instructor"}'),
  (pg_temp.u('7e3'), 'etl1@example.test',  '{"full_name": "Lea One"}'),
  (pg_temp.u('7e4'), 'etbad@example.test', '{"full_name": "Bea Admin"}'),
  (pg_temp.u('7e5'), 'etbl@example.test',  '{"full_name": "Bo Learner"}');
select private.grant_platform_admin(pg_temp.u('7e0'), 'AQS Owner (test)', 'PA for rename tests');

set local role authenticated;
select pg_temp.act_as(pg_temp.u('7e0'));
select set_config('t.org_a', public.create_organization('Facts Org A', 'name-org-a')::text, true);
select set_config('t.org_b', public.create_organization('Facts Org B', 'name-org-b')::text, true);
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('7e1'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('7e2'), 'instructor');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('7e3'), 'learner');
select public.grant_org_role(pg_temp.id('org_b'), pg_temp.u('7e4'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_b'), pg_temp.u('7e5'), 'learner');
select pg_temp.p12_accept(pg_temp.id('org_a'), pg_temp.u('7e1'));
select pg_temp.p12_accept(pg_temp.id('org_b'), pg_temp.u('7e4'));
select public.set_organization_status(pg_temp.id('org_a'), 'active');
select public.set_organization_status(pg_temp.id('org_b'), 'active');

create function pg_temp.name_of(p text) returns text language sql security definer as $$ select name || '|' || slug::text from public.organizations where id = pg_temp.id(p) $$;
grant execute on function pg_temp.name_of(text) to authenticated;

select pg_temp.act_as(pg_temp.u('7e0'));
select lives_ok($$ select public.rename_organization(pg_temp.id('org_a'), '  Harbour   Training Ltd ') $$, 'a Platform Admin corrects a name');
select is(pg_temp.name_of('org_a'), 'Harbour Training Ltd|name-org-a', 'spaces are tidied; the web address stays');
select throws_ok($$ select public.rename_organization(pg_temp.id('org_a'), ' x ') $$, '22023', null, 'one character is refused');
select throws_ok($$ select public.rename_organization(pg_temp.id('org_a'), null) $$, '22023', null, 'an empty name is refused');
select throws_ok($$ select public.rename_organization(pg_temp.id('org_a'), repeat('x', 201)) $$, '22023', null, '201 characters are refused');
select throws_ok($$ select public.rename_organization(gen_random_uuid(), 'Nobody') $$, '22023', 'AQS: no such organization', 'an unknown organization is refused');
select lives_ok($$ select public.rename_organization(pg_temp.id('org_a'), 'Harbour Training Ltd') $$, 'the same name is accepted');
select pg_temp.act_as(pg_temp.u('7e1'));
select throws_ok($$ select public.rename_organization(pg_temp.id('org_a'), 'Mine now') $$, '42501', null, 'its own Organization Admin cannot');
select pg_temp.act_as(pg_temp.u('7e2'));
select throws_ok($$ select public.rename_organization(pg_temp.id('org_a'), 'Mine now') $$, '42501', null, 'an instructor cannot');
select pg_temp.act_as(pg_temp.u('7e3'));
select throws_ok($$ select public.rename_organization(pg_temp.id('org_a'), 'Mine now') $$, '42501', null, 'a learner cannot');
select is(pg_temp.name_of('org_a'), 'Harbour Training Ltd|name-org-a', 'the refusals changed nothing');
reset role;
select is((select json_agg(detail)::text from private.organization_audit where action = 'organization.rename' and org_id = pg_temp.id('org_a')),
  '[{"to": "Harbour Training Ltd", "from": "Facts Org A"}]', 'one change, audited with both names; repeating it adds nothing');
select ok(has_function_privilege('authenticated', 'public.rename_organization(uuid, text)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.rename_organization(uuid, text)', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.rename_organization(uuid, text)', 'EXECUTE'), 'only signed-in people may call it');
select * from finish();
rollback;
