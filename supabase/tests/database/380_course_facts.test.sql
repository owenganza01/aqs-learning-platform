-- =============================================================================
-- Tests for migration 0046 (course facts, and archiving a draft; decision D46).
-- Identity simulated as the Data API does it; synthetic data; the whole file is rolled back.
--
-- People: PA 7c0 | Org A (active): AADM 7c1 org admin, AINS 7c2 instructor (course staff),
--   AL 7c3 learner | Org B: BADM 7c4 org admin, BL 7c5 learner
-- Courses: T (Org A, organization-only): published. D, E (Org A): drafts.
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

select plan(33);

insert into auth.users (id, email, raw_user_meta_data) values
  (pg_temp.u('7c0'), 'tpa@example.test',  '{"full_name": "Pat Platform"}'),
  (pg_temp.u('7c1'), 'tadm@example.test', '{"full_name": "Ada Admin"}'),
  (pg_temp.u('7c2'), 'tins@example.test', '{"full_name": "Ina Instructor"}'),
  (pg_temp.u('7c3'), 'tl1@example.test',  '{"full_name": "Lea One"}'),
  (pg_temp.u('7c4'), 'tbad@example.test', '{"full_name": "Bea Admin"}'),
  (pg_temp.u('7c5'), 'tbl@example.test',  '{"full_name": "Bo Learner"}');
select private.grant_platform_admin(pg_temp.u('7c0'), 'AQS Owner (test)', 'PA for course facts tests');

set local role authenticated;
select pg_temp.act_as(pg_temp.u('7c0'));
select set_config('t.org_a', public.create_organization('Facts Org A', 'facts-org-a')::text, true);
select set_config('t.org_b', public.create_organization('Facts Org B', 'facts-org-b')::text, true);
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
select set_config('t.t', public.create_course(pg_temp.id('org_a'), 'Facts course', 'facts-course')::text, true);
select set_config('t.m', public.add_course_module(pg_temp.id('t'), 'Module one')::text, true);
select set_config('t.r', public.add_lesson(pg_temp.id('m'), 'Reading', 'reading')::text, true);
select public.set_lesson_body(pg_temp.id('r'), 'Lesson text');

-- 1-9. A draft: its editors, and the shape rules ---------------------------------------------------
select lives_ok($$ select public.set_course_facts(pg_temp.id('t'), '  Business  ', 'Beginner', 45, array[' Plan a project. ', '', 'Track the work.']) $$,
  'course staff set the facts of a draft');
select is((select row(category, level, duration_minutes, outcomes)::text from public.courses where id = pg_temp.id('t')),
  row('Business', 'Beginner', 45, array['Plan a project.', 'Track the work.'])::text, 'facts are trimmed and blank outcomes dropped');
select throws_ok($$ select public.set_course_facts(pg_temp.id('t'), 'Business', 'Expert', 45, null) $$, '23514', null, 'an unknown level is refused');
select throws_ok($$ select public.set_course_facts(pg_temp.id('t'), 'Business', 'Beginner', 0, null) $$, '23514', null, 'a zero duration is refused');
select throws_ok($$ select public.set_course_facts(pg_temp.id('t'), repeat('x', 81), 'Beginner', 45, null) $$, '23514', null, 'a long category is refused');
select throws_ok($$ select public.set_course_facts(pg_temp.id('t'), 'Business', 'Beginner', 45, array[E'Two\nlines']) $$, '23514', null, 'an outcome is one line');
select throws_ok($$ select public.set_course_facts(pg_temp.id('t'), 'Business', 'Beginner', 45, (select array_agg('Outcome ' || g) from generate_series(1, 13) g)) $$,
  '23514', null, 'at most 12 outcomes');
select pg_temp.act_as(pg_temp.u('7c3'));
select throws_ok($$ select public.set_course_facts(pg_temp.id('t'), 'X', null, null, null) $$, '42501', 'AQS: not permitted', 'a learner cannot change a draft''s facts');
select throws_ok($$ select public.set_course_facts(gen_random_uuid(), 'X', null, null, null) $$, '42501', 'AQS: not permitted', 'an unknown course gets the same refusal');

-- 10. Waiting for approval: locked like every other field -------------------------------------------
select pg_temp.act_as(pg_temp.u('7c2'));
select public.request_course_publication(pg_temp.id('t'));
select throws_ok($$ select public.set_course_facts(pg_temp.id('t'), 'X', null, null, null) $$, 'P0001', null, 'a course waiting for approval is locked');
select pg_temp.act_as(pg_temp.u('7c1'));
select public.approve_course_publication(pg_temp.id('t'));
select public.assign_course(pg_temp.id('t'), pg_temp.u('7c3'));

-- 11-16. Published: the owner's admins only ---------------------------------------------------------
select pg_temp.act_as(pg_temp.u('7c2'));
select throws_ok($$ select public.set_course_facts(pg_temp.id('t'), 'X', null, null, null) $$, '42501', null, 'staff who are not admins cannot change a published course''s facts');
select pg_temp.act_as(pg_temp.u('7c3'));
select throws_ok($$ select public.set_course_facts(pg_temp.id('t'), 'X', null, null, null) $$, '42501', null, 'a learner cannot');
select pg_temp.act_as(pg_temp.u('7c4'));
select throws_ok($$ select public.set_course_facts(pg_temp.id('t'), 'X', null, null, null) $$, '42501', null, 'another organization''s admin cannot');
select pg_temp.act_as(pg_temp.u('7c0'));
select throws_ok($$ select public.set_course_facts(pg_temp.id('t'), 'X', null, null, null) $$, '42501', null, 'a Platform Admin cannot, on an organization course');
select pg_temp.act_as(pg_temp.u('7c1'));
select lives_ok($$ select public.set_course_facts(pg_temp.id('t'), 'Business', 'Intermediate', 30, array['Plan a project.']) $$, 'the owning organization''s admin can');
select is((select row(level, duration_minutes)::text from public.courses where id = pg_temp.id('t')), row('Intermediate', 30)::text, 'and the change is stored');

-- 17-19. The published course stays frozen otherwise -------------------------------------------------
reset role;
select throws_ok($$ update public.courses set category = 'Direct' where id = pg_temp.id('t') $$,
  'P0001', 'AQS: a published course cannot be changed (P5); archive it and publish a new course', 'no direct change outside set_course_facts');
select throws_ok($$ select set_config('aqs.course_facts', pg_temp.id('t')::text, true);
                    update public.courses set category = 'Sneaky', summary = 'Changed' where id = pg_temp.id('t') $$,
  'P0001', 'AQS: a published course cannot be changed (P5); archive it and publish a new course', 'the exception never lets another column change');
select set_config('aqs.course_facts', '', true);
select is((select body from public.lesson_contents where lesson_id = pg_temp.id('r')), 'Lesson text', 'lesson text is unchanged');

-- 20-22. Who can read, and call ----------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as(pg_temp.u('7c3'));
select is((select category from public.courses where id = pg_temp.id('t')), 'Business', 'a member of the organization reads the facts');
select pg_temp.act_as(pg_temp.u('7c5'));
select is((select count(category)::int from public.courses where id = pg_temp.id('t')), 0, 'another organization''s learner does not');
reset role;
select ok(not has_function_privilege('anon', 'public.set_course_facts(uuid, text, text, integer, text[])', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.set_course_facts(uuid, text, text, integer, text[])', 'EXECUTE')
          and not has_function_privilege('authenticated', 'private.course_outcomes_ok(text[])', 'EXECUTE'), 'only signed-in users can call it; the helper is private');

-- 23. Audit: two changes of T, no refused one ---------------------------------------------------------
select is((select count(*)::int from private.organization_audit where action = 'course.facts_set' and detail ->> 'course_id' = pg_temp.id('t')::text), 2,
  'every stored change is audited');

-- 24. A clone keeps the facts --------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as(pg_temp.u('7c2'));
select set_config('t.e', public.clone_course(pg_temp.id('t'), 'Facts course two', 'facts-course-two')::text, true);
select is((select row(category, level, duration_minutes, outcomes)::text from public.courses where id = pg_temp.id('e')),
  row('Business', 'Intermediate', 30, array['Plan a project.'])::text, 'a clone keeps the facts');

-- 25-33. Archiving a draft --------------------------------------------------------------------------------
select set_config('t.d', public.create_course(pg_temp.id('org_a'), 'Abandoned draft', 'abandoned-draft')::text, true);
select throws_ok($$ select public.archive_course(pg_temp.id('d'), 'Not needed') $$, '42501', 'AQS: not permitted', 'staff who are not admins cannot archive a draft');
select public.request_course_publication(pg_temp.id('e'));
select pg_temp.act_as(pg_temp.u('7c1'));
select throws_ok($$ select public.archive_course(pg_temp.id('e'), 'Not needed') $$, 'P0001',
  'AQS: withdraw or decline the publication request before archiving this draft', 'a draft waiting for approval cannot be archived');
select throws_ok($$ select public.archive_course(pg_temp.id('d'), ' ') $$, '22023', null, 'archiving a draft needs a reason');
select lives_ok($$ select public.archive_course(pg_temp.id('d'), 'Not needed') $$, 'the organization''s admin archives a draft');
select is((select status::text from public.courses where id = pg_temp.id('d')), 'archived', 'the draft is archived');
select throws_ok($$ select public.archive_course(pg_temp.id('d'), 'Again') $$, 'P0001', 'AQS: this course is already archived', 'it cannot be archived twice');
select throws_ok($$ select public.set_course_facts(pg_temp.id('d'), 'X', null, null, null) $$, '22023', 'AQS: an archived course cannot be changed', 'an archived course''s facts are frozen');
select pg_temp.act_as(pg_temp.u('7c3'));
select is((select count(*)::int from public.courses where id = pg_temp.id('d')), 0, 'learners never see an archived draft');
reset role;
select throws_ok($$ update public.courses set status = 'draft', archived_at = null, archived_by = null where id = pg_temp.id('d') $$,
  'P0001', 'AQS: an archived course cannot be reopened', 'an archived draft cannot be reopened');

select * from finish();
rollback;
