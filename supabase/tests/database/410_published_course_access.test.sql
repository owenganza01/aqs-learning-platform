-- =============================================================================
-- Tests for migration 0049 (opening a published course to everyone; decision D48). Synthetic data; rolled back.
-- People: PA 7f0 | Org A: AADM 7f1 org admin, AINS 7f2 instructor (course staff), AL 7f3 learner
--   | Org B: BADM 7f4 org admin, BL 7f5 learner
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

select plan(37);

insert into auth.users (id, email, raw_user_meta_data) values
  (pg_temp.u('7f0'), 'tpa@access.example.test',  '{"full_name": "Pat Platform"}'),
  (pg_temp.u('7f1'), 'tadm@access.example.test', '{"full_name": "Ada Admin"}'),
  (pg_temp.u('7f2'), 'tins@access.example.test', '{"full_name": "Ina Instructor"}'),
  (pg_temp.u('7f3'), 'tl1@access.example.test',  '{"full_name": "Lea One"}'),
  (pg_temp.u('7f4'), 'tbad@access.example.test', '{"full_name": "Bea Admin"}'),
  (pg_temp.u('7f5'), 'tbl@access.example.test',  '{"full_name": "Bo Learner"}');
select private.grant_platform_admin(pg_temp.u('7f0'), 'AQS Owner (test)', 'PA for course access tests');

set local role authenticated;
select pg_temp.act_as(pg_temp.u('7f0'));
select set_config('t.org_a', public.create_organization('Access Org A', 'access-org-a')::text, true);
select set_config('t.org_b', public.create_organization('Access Org B', 'access-org-b')::text, true);
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('7f1'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('7f2'), 'instructor');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('7f3'), 'learner');
select public.grant_org_role(pg_temp.id('org_b'), pg_temp.u('7f4'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_b'), pg_temp.u('7f5'), 'learner');
select pg_temp.p12_accept(pg_temp.id('org_a'), pg_temp.u('7f1'));
select pg_temp.p12_accept(pg_temp.id('org_b'), pg_temp.u('7f4'));
select public.set_organization_status(pg_temp.id('org_a'), 'active');
select public.set_organization_status(pg_temp.id('org_b'), 'active');

-- C (Org A): reading, published for members, approved by AADM. V: the same with a stored video. D: a draft.
select pg_temp.act_as(pg_temp.u('7f2'));
select set_config('t.c', public.create_course(pg_temp.id('org_a'), 'Open me', 'open-me')::text, true);
select set_config('t.m', public.add_course_module(pg_temp.id('c'), 'Module one')::text, true);
select set_config('t.r', public.add_lesson(pg_temp.id('m'), 'Reading', 'reading')::text, true);
select public.set_lesson_body(pg_temp.id('r'), 'Lesson text');
select set_config('t.d', public.create_course(pg_temp.id('org_a'), 'Still a draft', 'still-a-draft')::text, true);
select public.request_course_publication(pg_temp.id('c'));
select pg_temp.act_as(pg_temp.u('7f1'));
select public.approve_course_publication(pg_temp.id('c'));
select public.assign_course(pg_temp.id('c'), pg_temp.u('7f3'));

create function pg_temp.access_of(p text) returns text language sql security definer as $$
  select visibility || '/' || enrollment_policy from public.courses where id = pg_temp.id(p) $$;
grant execute on function pg_temp.access_of(text) to authenticated;
create function pg_temp.sees(p text) returns int language sql as $$ select count(*)::int from public.courses where id = pg_temp.id(p) $$;
grant execute on function pg_temp.sees(text) to anon, authenticated;

-- 1-8. Who may not, and what may not ------------------------------------------------------------------
select pg_temp.act_as(pg_temp.u('7f2'));
select throws_ok($$ select public.set_published_course_access(pg_temp.id('c'), true) $$, '42501', 'AQS: not permitted', 'course staff who are not admins cannot open it');
select pg_temp.act_as(pg_temp.u('7f3'));
select throws_ok($$ select public.set_published_course_access(pg_temp.id('c'), true) $$, '42501', 'AQS: not permitted', 'a learner cannot');
select pg_temp.act_as(pg_temp.u('7f4'));
select throws_ok($$ select public.set_published_course_access(pg_temp.id('c'), true) $$, '42501', 'AQS: not permitted', 'another organization''s admin cannot');
select pg_temp.act_as(pg_temp.u('7f0'));
select throws_ok($$ select public.set_published_course_access(pg_temp.id('c'), true) $$, '42501', 'AQS: not permitted', 'a Platform Admin cannot, on an organization course');
select pg_temp.act_as(pg_temp.u('7f1'));
select throws_ok($$ select public.set_published_course_access(gen_random_uuid(), true) $$, '42501', 'AQS: not permitted', 'an unknown course gets the same refusal');
select throws_ok($$ select public.set_published_course_access(pg_temp.id('d'), true) $$, '22023', 'AQS: only a published course can be opened or limited here', 'a draft is changed in its details');
select throws_ok($$ select public.set_published_course_access(pg_temp.id('c'), null) $$, '22023', null, 'a choice is needed');
select is(pg_temp.access_of('c'), 'organization/assigned', 'the refusals changed nothing');

-- 9-12. Before: nobody outside sees it or can join ------------------------------------------------------
select pg_temp.act_as(pg_temp.u('7f5'));
select is(pg_temp.sees('c'), 0, 'before: a learner of another organization does not see it');
select throws_ok($$ select public.enrol_in_course(pg_temp.id('c')) $$, '42501', null, 'before: nor can they join');
select pg_temp.act_as(pg_temp.u('7f1'));
select lives_ok($$ select public.set_published_course_access(pg_temp.id('c'), true) $$, 'the owning organization''s admin opens it');
select is(pg_temp.access_of('c'), 'public/open', 'it is public and open to join');

-- 13-19. Closing while nobody outside has joined, and opening again ---------------------------------------
select lives_ok($$ select public.set_published_course_access(pg_temp.id('c'), true) $$, 'opening it twice is accepted');
select lives_ok($$ select public.set_published_course_access(pg_temp.id('c'), false) $$, 'a mistake can be undone while nobody has joined on their own');
select is(pg_temp.access_of('c'), 'organization/assigned', 'it is for members only again');
select pg_temp.act_as(pg_temp.u('7f5'));
select is(pg_temp.sees('c'), 0, 'and hidden from others again');
select pg_temp.act_as(pg_temp.u('7f1'));
select public.set_published_course_access(pg_temp.id('c'), true);
select pg_temp.act_as(pg_temp.u('7f5'));
select is(pg_temp.sees('c'), 1, 'after: a learner of another organization sees it');
select lives_ok($$ select public.enrol_in_course(pg_temp.id('c')) $$, 'after: and can join');
select is((select body from public.lesson_contents where lesson_id = pg_temp.id('r')), 'Lesson text', 'after: and can read the lesson');

-- 20-25. The course, its learners and its other rules stay as they were ------------------------------------
select pg_temp.act_as(pg_temp.u('7f3'));
select is((select source::text from public.enrollments where course_id = pg_temp.id('c') and user_id = pg_temp.u('7f3')), 'assigned', 'the assigned learner keeps the assignment');
select is((select body from public.lesson_contents where lesson_id = pg_temp.id('r')), 'Lesson text', 'and the lesson');
select pg_temp.act_as(pg_temp.u('7f1'));
select throws_ok($$ select public.set_published_course_access(pg_temp.id('c'), false) $$, '22023',
  'AQS: people have joined this course on their own and would lose it; it stays public', 'it cannot be closed on people who joined');
select is(pg_temp.access_of('c'), 'public/open', 'and stays public');
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select is(pg_temp.sees('c'), 1, 'a visitor sees the course');
select is((select count(*)::int from public.lesson_contents where lesson_id = pg_temp.id('r')), 0, 'but never the lesson text');
reset role;

-- 26-29. The published course stays frozen otherwise --------------------------------------------------------
select throws_ok($$ update public.courses set visibility = 'organization', enrollment_policy = 'assigned' where id = pg_temp.id('c') $$,
  'P0001', 'AQS: a published course cannot be changed (P5); archive it and publish a new course', 'no direct change outside the function');
select throws_ok($$ select set_config('aqs.course_access', pg_temp.id('c')::text, true);
                    update public.courses set enrollment_policy = 'assigned', summary = 'Changed' where id = pg_temp.id('c') $$,
  'P0001', 'AQS: a published course cannot be changed (P5); archive it and publish a new course', 'the exception never lets another column change');
select set_config('aqs.course_access', '', true);
set local role authenticated;
select pg_temp.act_as(pg_temp.u('7f2'));
select throws_ok($$ select public.update_course_details(pg_temp.id('c'), 'New title', '', 'public', 'open') $$, null, null, 'details stay locked');
select throws_ok($$ select public.set_lesson_body(pg_temp.id('r'), 'Other text') $$, null, null, 'lessons stay locked');

-- 30-33. A course that may not be public -----------------------------------------------------------------------
select set_config('t.v', public.clone_course(pg_temp.id('c'), 'Members video', 'members-video')::text, true);
select public.update_course_details(pg_temp.id('v'), 'Members video', '', 'organization', 'assigned');
select public.request_course_publication(pg_temp.id('v'));
select pg_temp.act_as(pg_temp.u('7f1'));
select public.approve_course_publication(pg_temp.id('v'));
reset role;
-- As if it had been published with a video stored for members, and then with a members-only cover.
set local session_replication_role = replica;
update public.lessons set type = 'video' where course_id = pg_temp.id('v');
update public.lesson_contents set video_path = course_id || '/' || lesson_id || '/video.mp4', video_content_type = 'video/mp4', video_size_bytes = 1000, body = '' where course_id = pg_temp.id('v');
set local session_replication_role = origin;
set local role authenticated;
select pg_temp.act_as(pg_temp.u('7f1'));
select throws_ok($$ select public.set_published_course_access(pg_temp.id('v'), true) $$, '22023', null, 'a course with a stored video cannot be opened');
select is(pg_temp.access_of('v'), 'organization/assigned', 'and nothing changed');
reset role;
set local session_replication_role = replica;
update public.lessons set type = 'reading' where course_id = pg_temp.id('v');
update public.lesson_contents set video_path = null, video_content_type = null, video_size_bytes = null, body = 'Text' where course_id = pg_temp.id('v');
update public.courses set thumbnail_path = 'course-files/' || id || '/thumbnail-00000000-0000-4000-8000-000000000001.png' where id = pg_temp.id('v');
set local session_replication_role = origin;
set local role authenticated;
select pg_temp.act_as(pg_temp.u('7f1'));
select throws_ok($$ select public.set_published_course_access(pg_temp.id('v'), true) $$, '22023',
  'AQS: the cover image was added for a different audience, so this cannot change; clone the course instead', 'nor one with a members-only cover');
select public.archive_course(pg_temp.id('v'), 'Done');
select throws_ok($$ select public.set_published_course_access(pg_temp.id('v'), true) $$, '22023', null, 'nor an archived course');
reset role;

-- 34-37. Audit, exposure ---------------------------------------------------------------------------------------------
select is((select count(*)::int from private.organization_audit where action = 'course.access_set' and detail ->> 'course_id' = pg_temp.id('c')::text), 3,
  'every stored change is audited, repeats and refusals are not');
select is((select detail ->> 'previous_visibility' from private.organization_audit where action = 'course.access_set' and detail ->> 'course_id' = pg_temp.id('c')::text limit 1) is not null, true, 'with what it was before');
select ok(has_function_privilege('authenticated', 'public.set_published_course_access(uuid, boolean)', 'EXECUTE'), 'signed-in people may call it');
select ok(not has_function_privilege('anon', 'public.set_published_course_access(uuid, boolean)', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.set_published_course_access(uuid, boolean)', 'EXECUTE'), 'nobody else may');
select * from finish();
rollback;
