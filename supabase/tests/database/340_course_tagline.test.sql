-- =============================================================================
-- Tests for migration 0039 (course tagline, owner approval of 21 December 2026).
-- Identity simulated as the Data API does it; synthetic data; the whole file is rolled back.
--
-- People: PA 7c0 | Org A (active): AADM 7c1 org admin, AINS 7c2 instructor (course staff),
--   AL 7c3 learner | Org B: BADM 7c4 org admin, BL 7c5 learner
-- Courses: T (Org A, organization-only): published by AADM. P (platform, public): published.
--
-- Checks: only the owning organization's Organization Admin (organization course) or a Platform Admin
-- (platform course) can set the tagline; staff, learners, other organizations and Platform Admins on an
-- organization course cannot; the shape rule holds; a published course stays frozen for everything else,
-- including a direct update of the tagline outside the function; archived courses refuse it; the tagline
-- is read only where the course row is (another organization and anon see nothing); it is audited.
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

select plan(24);

insert into auth.users (id, email, raw_user_meta_data) values
  (pg_temp.u('7c0'), 'tpa@example.test',  '{"full_name": "Pat Platform"}'),
  (pg_temp.u('7c1'), 'tadm@example.test', '{"full_name": "Ada Admin"}'),
  (pg_temp.u('7c2'), 'tins@example.test', '{"full_name": "Ina Instructor"}'),
  (pg_temp.u('7c3'), 'tl1@example.test',  '{"full_name": "Lea One"}'),
  (pg_temp.u('7c4'), 'tbad@example.test', '{"full_name": "Bea Admin"}'),
  (pg_temp.u('7c5'), 'tbl@example.test',  '{"full_name": "Bo Learner"}');
select private.grant_platform_admin(pg_temp.u('7c0'), 'AQS Owner (test)', 'PA for tagline tests');

set local role authenticated;
select pg_temp.act_as(pg_temp.u('7c0'));
select set_config('t.org_a', public.create_organization('Tag Org A', 'tag-org-a')::text, true);
select set_config('t.org_b', public.create_organization('Tag Org B', 'tag-org-b')::text, true);
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('7c1'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('7c2'), 'instructor');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('7c3'), 'learner');
select public.grant_org_role(pg_temp.id('org_b'), pg_temp.u('7c4'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_b'), pg_temp.u('7c5'), 'learner');
select pg_temp.p12_accept(pg_temp.id('org_a'), pg_temp.u('7c1'));
select pg_temp.p12_accept(pg_temp.id('org_b'), pg_temp.u('7c4'));
select public.set_organization_status(pg_temp.id('org_a'), 'active');
select public.set_organization_status(pg_temp.id('org_b'), 'active');

-- Course T (Org A), published
select pg_temp.act_as(pg_temp.u('7c2'));
select set_config('t.t', public.create_course(pg_temp.id('org_a'), 'Tagline course', 'tagline-course')::text, true);
select set_config('t.m', public.add_course_module(pg_temp.id('t'), 'Module one')::text, true);
select set_config('t.r', public.add_lesson(pg_temp.id('m'), 'Reading', 'reading')::text, true);
select public.set_lesson_body(pg_temp.id('r'), 'Lesson text');
select public.request_course_publication(pg_temp.id('t'));
select pg_temp.act_as(pg_temp.u('7c1'));
select public.approve_course_publication(pg_temp.id('t'));
select public.assign_course(pg_temp.id('t'), pg_temp.u('7c3'));
select set_config('t.summary', coalesce((select summary from public.courses where id = pg_temp.id('t')), ''), true);

-- 1-2. Exposure ------------------------------------------------------------------------------------
reset role;
select has_column('public', 'courses', 'tagline', '0039: courses.tagline exists');
select ok(not has_function_privilege('anon', 'public.set_course_tagline(uuid, text)', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.set_course_tagline(uuid, text)', 'EXECUTE')
          and has_function_privilege('authenticated', 'public.set_course_tagline(uuid, text)', 'EXECUTE'),
  'only signed-in users can call set_course_tagline');

-- 3-8. Who may set it ------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as(pg_temp.u('7c2'));
select throws_ok($$ select public.set_course_tagline(pg_temp.id('t'), 'A line.') $$,
  '42501', null, 'course staff who are not admins cannot set the tagline');
select pg_temp.act_as(pg_temp.u('7c3'));
select throws_ok($$ select public.set_course_tagline(pg_temp.id('t'), 'A line.') $$,
  '42501', null, 'a learner cannot set the tagline');
select pg_temp.act_as(pg_temp.u('7c4'));
select throws_ok($$ select public.set_course_tagline(pg_temp.id('t'), 'A line.') $$,
  '42501', null, 'another organization''s admin cannot set the tagline');
select pg_temp.act_as(pg_temp.u('7c0'));
select throws_ok($$ select public.set_course_tagline(pg_temp.id('t'), 'A line.') $$,
  '42501', null, 'L11 P3: a Platform Admin cannot set an organization course''s tagline');
select pg_temp.act_as(pg_temp.u('7c1'));
select lives_ok($$ select public.set_course_tagline(pg_temp.id('t'), '  Plan and track the work.  ') $$,
  'the owning organization''s admin sets the tagline on a published course');
select is((select tagline from public.courses where id = pg_temp.id('t')), 'Plan and track the work.',
  'the tagline is stored trimmed');

-- 9-11. Shape --------------------------------------------------------------------------------------
select throws_ok($$ select public.set_course_tagline(pg_temp.id('t'), repeat('x', 161)) $$,
  '23514', null, 'a tagline longer than 160 characters is refused');
select throws_ok($$ select public.set_course_tagline(pg_temp.id('t'), E'Two\nlines') $$,
  '23514', null, 'a tagline is one line');
select throws_ok($$ select public.set_course_tagline(gen_random_uuid(), 'A line.') $$,
  '42501', 'AQS: only an admin of this course''s owner can set its tagline',
  'an unknown course gets the same refusal as another owner''s course (0041)');

-- 12-15. The published course stays frozen otherwise ------------------------------------------------
reset role;
select throws_ok($$ update public.courses set tagline = 'Direct' where id = pg_temp.id('t') $$,
  'P0001', 'AQS: a published course cannot be changed (P5); archive it and publish a new course',
  'outside set_course_tagline the tagline of a published course cannot change, even for the table owner');
select throws_ok($$ select set_config('aqs.course_tagline', pg_temp.id('t')::text, true);
                    update public.courses set tagline = 'Sneaky', summary = 'Changed' where id = pg_temp.id('t') $$,
  'P0001', 'AQS: a published course cannot be changed (P5); archive it and publish a new course',
  'the tagline exception never lets any other column change');
select set_config('aqs.course_tagline', '', true);
select is((select coalesce(summary, '') from public.courses where id = pg_temp.id('t')), current_setting('t.summary'),
  'the summary is unchanged');
select is((select body from public.lesson_contents where lesson_id = pg_temp.id('r')), 'Lesson text',
  'lesson text is unchanged');

-- 16-18. Clearing, and no-op -----------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as(pg_temp.u('7c1'));
select lives_ok($$ select public.set_course_tagline(pg_temp.id('t'), 'Plan and track the work.') $$,
  'setting the same tagline again is a no-op');
select lives_ok($$ select public.set_course_tagline(pg_temp.id('t'), '   ') $$, 'a blank tagline clears it');
select is((select tagline from public.courses where id = pg_temp.id('t')), null::text, 'the tagline is cleared');
select public.set_course_tagline(pg_temp.id('t'), 'Plan and track the work.');

-- 19-21. Who can read it ---------------------------------------------------------------------------
select pg_temp.act_as(pg_temp.u('7c3'));
select is((select tagline from public.courses where id = pg_temp.id('t')), 'Plan and track the work.',
  'an assigned member of the organization reads the tagline');
select pg_temp.act_as(pg_temp.u('7c5'));
select is((select count(*)::int from public.courses where id = pg_temp.id('t')), 0,
  'a learner of another organization cannot see the course or its tagline');
reset role;
set local role anon;
select is((select count(*)::int from public.courses where id = pg_temp.id('t')), 0,
  'a signed-out visitor cannot see an organization course or its tagline');

-- 22. Audit ----------------------------------------------------------------------------------------
reset role;
select is((select count(*)::int from private.organization_audit
            where action = 'course.tagline_set' and detail ->> 'course_id' = pg_temp.id('t')::text), 3,
  'every change of the tagline is audited (set, clear, set)');

-- 23-24. Archived courses stay frozen ---------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as(pg_temp.u('7c1'));
select public.archive_course(pg_temp.id('t'), 'tagline test');
select throws_ok($$ select public.set_course_tagline(pg_temp.id('t'), 'Another line.') $$,
  '22023', 'AQS: an archived course cannot be changed', 'an archived course refuses a tagline change');
select is((select tagline from public.courses where id = pg_temp.id('t')), 'Plan and track the work.',
  'the archived course keeps its tagline');

select * from finish();
rollback;
