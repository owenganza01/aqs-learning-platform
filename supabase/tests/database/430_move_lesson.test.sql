-- =============================================================================
-- Tests for migration 0051 (moving a lesson to another module). Synthetic data; rolled back.
-- People: PA 8f0 | Org A: AADM 8f1 org admin, AINS 8f2 instructor (course staff), OINS 8f3 instructor (not staff),
--   AL 8f4 learner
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
create function pg_temp.outline(p_module text) returns text language sql as $$
  select coalesce(string_agg(title, ', ' order by position), '') from public.lessons where module_id = pg_temp.id(p_module)
$$;
create function pg_temp.p12_accept(p_org uuid, p_admin uuid) returns void language sql security definer as $p12$
  insert into public.invitations (org_id, email, role, token_hash, status, invited_by, accepted_by, accepted_at)
  select p_org, p.email, 'org_admin', sha256(convert_to('p12-fixture-' || p_org::text || p_admin::text, 'UTF8')),
         'accepted', p_admin, p_admin, now()
    from public.profiles p where p.id = p_admin;
$p12$;
grant execute on all functions in schema pg_temp to anon, authenticated;

select plan(20);

insert into auth.users (id, email, raw_user_meta_data) values
  (pg_temp.u('8f0'), 'mpa@move.example.test',  '{"full_name": "Pat Platform"}'),
  (pg_temp.u('8f1'), 'madm@move.example.test', '{"full_name": "Ada Admin"}'),
  (pg_temp.u('8f2'), 'mins@move.example.test', '{"full_name": "Ina Instructor"}'),
  (pg_temp.u('8f3'), 'moth@move.example.test', '{"full_name": "Otto Instructor"}'),
  (pg_temp.u('8f4'), 'mlea@move.example.test', '{"full_name": "Lea Learner"}');
select private.grant_platform_admin(pg_temp.u('8f0'), 'AQS Owner (test)', 'PA for move lesson tests');

set local role authenticated;
select pg_temp.act_as(pg_temp.u('8f0'));
select set_config('t.org', public.create_organization('Move Org', 'move-org')::text, true);
select public.grant_org_role(pg_temp.id('org'), pg_temp.u('8f1'), 'org_admin');
select public.grant_org_role(pg_temp.id('org'), pg_temp.u('8f2'), 'instructor');
select public.grant_org_role(pg_temp.id('org'), pg_temp.u('8f3'), 'instructor');
select public.grant_org_role(pg_temp.id('org'), pg_temp.u('8f4'), 'learner');
select pg_temp.p12_accept(pg_temp.id('org'), pg_temp.u('8f1'));
select public.set_organization_status(pg_temp.id('org'), 'active');

select pg_temp.act_as(pg_temp.u('8f3'));
select set_config('t.other', public.create_course(pg_temp.id('org'), 'Another course', 'move-other')::text, true);
select set_config('t.mx', public.add_course_module(pg_temp.id('other'), 'Elsewhere')::text, true);

select pg_temp.act_as(pg_temp.u('8f2'));
select set_config('t.c',  public.create_course(pg_temp.id('org'), 'Move things', 'move-things')::text, true);
select set_config('t.m1', public.add_course_module(pg_temp.id('c'), 'First')::text, true);
select set_config('t.m2', public.add_course_module(pg_temp.id('c'), 'Second')::text, true);
select set_config('t.a',  public.add_lesson(pg_temp.id('m1'), 'A', 'reading')::text, true);
select set_config('t.b',  public.add_lesson(pg_temp.id('m1'), 'B', 'reading')::text, true);
select set_config('t.q',  public.add_lesson(pg_temp.id('m1'), 'Q', 'quiz')::text, true);
select set_config('t.z',  public.add_lesson(pg_temp.id('m2'), 'Z', 'reading')::text, true);
select public.set_lesson_body(pg_temp.id('a'), 'Text of A');
select public.set_lesson_body(pg_temp.id('b'), 'Text of B');
select public.set_lesson_body(pg_temp.id('z'), 'Text of Z');
select set_config('t.quiz', public.set_quiz_settings(pg_temp.id('q'), 80, 3, false, 'never')::text, true);

select lives_ok($$ select public.move_lesson(pg_temp.id('a'), pg_temp.id('m2')) $$, 'course staff move a lesson');
select is(pg_temp.outline('m1'), 'B, Q', 'it leaves its module, whose order is kept');
select is(pg_temp.outline('m2'), 'Z, A', 'and goes to the end of the other module');
select is((select body from public.lesson_contents where lesson_id = pg_temp.id('a')), 'Text of A', 'its text goes with it');
select lives_ok($$ select public.move_lesson(pg_temp.id('q'), pg_temp.id('m2')) $$, 'a quiz lesson moves too');
select is((select count(*)::int from public.quizzes where id = pg_temp.id('quiz') and lesson_id = pg_temp.id('q')), 1, 'with its quiz');
select lives_ok($$ select public.reorder_lessons(pg_temp.id('m2'), array[pg_temp.id('a'), pg_temp.id('q'), pg_temp.id('z')]) $$,
  'the new module can be reordered afterwards');
select lives_ok($$ select public.move_lesson(pg_temp.id('a'), pg_temp.id('m2')) $$, 'moving to the module it is in is accepted');
select is(pg_temp.outline('m2'), 'A, Q, Z', 'and changes nothing');
select lives_ok($$ select public.move_lesson(pg_temp.id('b'), pg_temp.id('m2')) $$, 'the last lesson of a module can leave it');
select lives_ok($$ select public.move_lesson(pg_temp.id('b'), pg_temp.id('m1')) $$, 'and a lesson can go into an empty module');

select throws_ok($$ select public.move_lesson(pg_temp.id('a'), pg_temp.id('mx')) $$, '22023', 'AQS: choose a module of this course',
  'a module of another course is refused');
select throws_ok($$ select public.move_lesson(pg_temp.id('a'), gen_random_uuid()) $$, '22023', 'AQS: choose a module of this course',
  'with the same words as an unknown module');
select throws_ok($$ select public.move_lesson(gen_random_uuid(), pg_temp.id('m1')) $$, '42501', null, 'an unknown lesson is refused as not permitted');

select pg_temp.act_as(pg_temp.u('8f3'));
select throws_ok($$ select public.move_lesson(pg_temp.id('a'), pg_temp.id('m1')) $$, '42501', null, 'an instructor who is not course staff may not');
select pg_temp.act_as(pg_temp.u('8f4'));
select throws_ok($$ select public.move_lesson(pg_temp.id('a'), pg_temp.id('m1')) $$, '42501', null, 'a learner may not');
select pg_temp.act_as(pg_temp.u('8f0'));
select throws_ok($$ select public.move_lesson(pg_temp.id('a'), pg_temp.id('m1')) $$, '42501', null, 'a Platform Admin may not (L11)');
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select throws_ok($$ select public.move_lesson(pg_temp.id('a'), pg_temp.id('m1')) $$, '42501', null, 'a signed-out visitor may not');

set local role authenticated;
select pg_temp.act_as(pg_temp.u('8f2'));
select public.delete_lesson(pg_temp.id('q'));
select public.request_course_publication(pg_temp.id('c'));
select throws_ok($$ select public.move_lesson(pg_temp.id('a'), pg_temp.id('m1')) $$, null, null, 'nothing moves while the course waits for approval');
reset role;
select is(pg_temp.outline('m2'), 'A, Z', 'and the outline is as it was');

select * from finish();
rollback;
