-- =============================================================================
-- Tests for migration 0050 (C2): a removed member comes back only through a new invitation.
-- Identity simulated as the Data API does it; synthetic data; the whole file is rolled back.
--
-- People: PA c01 Platform Admin, OA c02 org admin, M c03 instructor and learner, L c04 learner.
-- Checks: neither an org admin nor a Platform Admin can set a removed membership to active, or to
-- suspended (which could then be lifted); a refusal changes nothing and writes no audit row; the person
-- gets no access; suspending, lifting a suspension and removing still work. The return by invitation,
-- with the invited role only, is covered by 030.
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

select plan(15);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('4200000' || right(p, 1) || '-0000-4000-8000-000000000' || p)::uuid $$;
create function pg_temp.act(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true) $$;
create function pg_temp.set_status(p text, s public.membership_status) returns void language sql as
  $$ select public.set_membership_status(current_setting('t.org')::uuid, pg_temp.u(p), s) $$;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  (pg_temp.u('c01'), 'zz-c01@example.test', '{"full_name": "ZZ Platform"}'),
  (pg_temp.u('c02'), 'zz-c02@example.test', '{"full_name": "ZZ Org Admin"}'),
  (pg_temp.u('c03'), 'zz-c03@example.test', '{"full_name": "ZZ Instructor"}'),
  (pg_temp.u('c04'), 'zz-c04@example.test', '{"full_name": "ZZ Learner"}');
select private.grant_platform_admin(pg_temp.u('c01'), 'AQS Owner (test)', 'PA for removed-member tests');

with o as (insert into public.organizations (name, slug, status, created_by, activated_at)
           values ('ZZ Return Org', 'zz-return-org', 'active', pg_temp.u('c01'), now()) returning id)
select set_config('t.org', id::text, true) from o;
with m as (insert into public.organization_memberships (org_id, user_id, created_by)
           select current_setting('t.org')::uuid, pg_temp.u(x), pg_temp.u('c01') from unnest(array['c02', 'c03', 'c04']) x
           returning id, user_id)
insert into public.membership_roles (membership_id, role, granted_by)
select m.id, r.role::public.org_role, pg_temp.u('c01') from m
  join (values ('c02', 'org_admin'), ('c03', 'instructor'), ('c03', 'learner'), ('c04', 'learner')) r (who, role)
    on m.user_id = pg_temp.u(r.who);

set local role authenticated;
select pg_temp.act('c02');
select lives_ok($$ select pg_temp.set_status('c03', 'removed') $$, 'an org admin removes an instructor');

reset role;
select set_config('t.audit', (select count(*)::text from private.organization_audit), true);
set local role authenticated;

select pg_temp.act('c02');
select throws_ok($$ select pg_temp.set_status('c03', 'active') $$, 'P0001',
  'AQS: this person was removed; invite them again to bring them back', 'an org admin cannot make a removed member active');
select throws_ok($$ select pg_temp.set_status('c03', 'suspended') $$, 'P0001',
  'AQS: this person was removed; invite them again to bring them back', 'nor suspended, which could then be lifted');
select lives_ok($$ select pg_temp.set_status('c03', 'removed') $$, 'removing a removed member again changes nothing');
select pg_temp.act('c01');
select throws_ok($$ select pg_temp.set_status('c03', 'active') $$, 'P0001', null, 'a Platform Admin cannot either');
select throws_ok($$ select pg_temp.set_status('c03', 'suspended') $$, 'P0001', null, 'nor suspended');
select pg_temp.act('c04');
select throws_ok($$ select pg_temp.set_status('c03', 'active') $$, '42501', 'AQS: not permitted',
  'someone who may not manage members still gets the ordinary refusal');

reset role;
select is((select status::text from public.organization_memberships where user_id = pg_temp.u('c03')), 'removed',
  'after the refusals the membership is still removed');
select is((select count(*)::text from private.organization_audit), current_setting('t.audit'), 'and no change was recorded');
set local role authenticated;
select pg_temp.act('c03');
select is(authz.is_org_member(current_setting('t.org')::uuid), false, 'the removed person has no access');

-- Suspension is unchanged (D45).
select pg_temp.act('c02');
select lives_ok($$ select pg_temp.set_status('c04', 'suspended') $$, 'an org admin suspends a member');
select lives_ok($$ select pg_temp.set_status('c04', 'active') $$, 'and lifts the suspension');
select pg_temp.act('c04');
select is(authz.is_org_member(current_setting('t.org')::uuid), true, 'that person has access again');
select pg_temp.act('c02');
select pg_temp.set_status('c04', 'suspended');
select lives_ok($$ select pg_temp.set_status('c04', 'removed') $$, 'a suspended member can be removed');
select throws_ok($$ select pg_temp.set_status('c04', 'active') $$, 'P0001', null, 'and is then not brought back by lifting');

select * from finish();
rollback;
