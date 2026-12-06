-- =============================================================================
-- 091: course-level documents (0030, A10): isolation and refusal cases not covered by 089 (A-20).
-- From the independent review of 2 December 2026. SIMULATED storage as in 088 and 089.
-- People: PA 9f0 | Org A: ADM 9f1 org admin | INS 9f2 instructor (staff) | IN2 9f3 instructor (not
--         staff) | LRN 9f4 learner | Org B: OTH 9f5 instructor, OAD 9f6 org admin
-- Course C (Org A, organization-only, draft): module M, reading lesson R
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
create function pg_temp.s(p_name text) returns text language sql as $$ select current_setting('t.' || p_name) $$;
grant execute on function pg_temp.s(text) to anon, authenticated;
create function pg_temp.u(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000000' || p)::uuid $$;
grant execute on function pg_temp.u(text) to anon, authenticated;
create function pg_temp.p12_accept(p_org uuid, p_admin uuid) returns void language sql security definer as $p12$
  insert into public.invitations (org_id, email, role, token_hash, status, invited_by, accepted_by, accepted_at)
  select p_org, p.email, 'org_admin', sha256(convert_to('p12-fixture-' || p_org::text || p_admin::text, 'UTF8')),
         'accepted', p_admin, p_admin, now()
    from public.profiles p where p.id = p_admin;
$p12$;
grant execute on function pg_temp.p12_accept(uuid, uuid) to authenticated;
-- An upload through the Storage API with the person's token (the API applies the same row rules).
create function pg_temp.upload(p_name text) returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('course-files', p_name, auth.uid()::text, jsonb_build_object('size', 4096));
$$;
grant execute on function pg_temp.upload(text) to anon, authenticated;
-- Test-owner reads of private state.
create function pg_temp.pending_count(p_course uuid) returns int language sql security definer as $$
  select count(*)::int from private.pending_uploads where course_id = p_course and kind = 'resource';
$$;
grant execute on function pg_temp.pending_count(uuid) to authenticated;
create function pg_temp.files_of(p_lesson uuid) returns text language sql security definer as $$
  select coalesce(string_agg(file_name || ':' || content_type || ':' || size_bytes || ':' || downloadable, ',' order by file_name), '<none>')
    from public.lesson_resources where lesson_id = p_lesson;
$$;
grant execute on function pg_temp.files_of(uuid) to authenticated;
create function pg_temp.age_pending(p_course uuid) returns void language sql security definer as $$
  update private.pending_uploads set created_at = now() - interval '25 hours' where course_id = p_course and kind = 'resource';
$$;
grant execute on function pg_temp.age_pending(uuid) to authenticated;
create function pg_temp.course_files(p_course uuid) returns text language sql security definer as $$
  select coalesce(string_agg(file_name || ':' || downloadable, ',' order by file_name), '<none>')
    from public.lesson_resources where course_id = p_course and lesson_id is null;
$$;
grant execute on function pg_temp.course_files(uuid) to authenticated;

select plan(9);

insert into auth.users (id, email, raw_user_meta_data) values
  (pg_temp.u('9f0'), 'cpa@example.test',  '{"full_name": "Pat Platform"}'),
  (pg_temp.u('9f1'), 'cadm@example.test', '{"full_name": "Ada Admin"}'),
  (pg_temp.u('9f2'), 'cins@example.test', '{"full_name": "Ina Instructor"}'),
  (pg_temp.u('9f3'), 'cin2@example.test', '{"full_name": "Ian Other"}'),
  (pg_temp.u('9f4'), 'clrn@example.test', '{"full_name": "Lea Learner"}'),
  (pg_temp.u('9f5'), 'coth@example.test', '{"full_name": "Otto Other"}'),
  (pg_temp.u('9f6'), 'coad@example.test', '{"full_name": "Olga Admin"}');
select private.grant_platform_admin(pg_temp.u('9f0'), 'AQS Owner (test)', 'PA for course-document tests');

set local role authenticated;
select pg_temp.act_as(pg_temp.u('9f0'));
select set_config('t.org', public.create_organization('Course Docs Org', 'course-docs-org')::text, true);
select public.grant_org_role(pg_temp.id('org'), pg_temp.u('9f1'), 'org_admin');
select public.grant_org_role(pg_temp.id('org'), pg_temp.u('9f2'), 'instructor');
select public.grant_org_role(pg_temp.id('org'), pg_temp.u('9f3'), 'instructor');
select public.grant_org_role(pg_temp.id('org'), pg_temp.u('9f4'), 'learner');
select pg_temp.p12_accept(pg_temp.id('org'), pg_temp.u('9f1'));
select public.set_organization_status(pg_temp.id('org'), 'active');
select set_config('t.orgb', public.create_organization('Other Course Docs Org', 'other-course-docs-org')::text, true);
select public.grant_org_role(pg_temp.id('orgb'), pg_temp.u('9f5'), 'instructor');
select public.grant_org_role(pg_temp.id('orgb'), pg_temp.u('9f6'), 'org_admin');
select pg_temp.p12_accept(pg_temp.id('orgb'), pg_temp.u('9f6'));
select public.set_organization_status(pg_temp.id('orgb'), 'active');
select pg_temp.act_as(pg_temp.u('9f2'));
select set_config('t.c', public.create_course(pg_temp.id('org'), 'Course docs', 'course-docs')::text, true);
select set_config('t.m', public.add_course_module(pg_temp.id('c'), 'M')::text, true);
select set_config('t.r', public.add_lesson(pg_temp.id('m'), 'Reading', 'reading')::text, true);
select public.set_lesson_body(pg_temp.id('r'), 'Text');
-- A: one limit of 50 pending paths per course, whatever the kind (0030, review L2)
select pg_temp.act_as(pg_temp.u('9f2'));
do $$ begin for i in 1..50 loop perform public.begin_course_resource_upload(current_setting('t.c')::uuid, 'f'||i||'.pdf', 'application/pdf', 10); end loop; end $$;
select throws_ok($$ select public.begin_course_resource_upload(pg_temp.id('c'), 'x.pdf', 'application/pdf', 10) $$, '22023', null, 'the 51st pending course document is refused');
select throws_ok($$ select public.begin_lesson_resource_upload(pg_temp.id('r'), 'y.pdf', 'application/pdf', 10) $$, '22023', null, 'a lesson upload is refused too while 50 course documents are pending');
-- C: another organisation cannot finish an upload
reset role;
delete from private.pending_uploads where kind='course_resource';
set local role authenticated;
select pg_temp.act_as(pg_temp.u('9f2'));
select set_config('t.p2', public.begin_course_resource_upload(pg_temp.id('c'), 'doc.pdf', 'application/pdf', 10), true);
select pg_temp.upload(pg_temp.s('p2'));
select pg_temp.act_as(pg_temp.u('9f5'));
select throws_ok($$ select public.finish_course_resource_upload(pg_temp.id('c'), pg_temp.s('p2'), true) $$, '42501', 'AQS: not permitted', 'an instructor of another organisation cannot finish the upload');
select pg_temp.act_as(pg_temp.u('9f2'));
select lives_ok($$ select public.finish_course_resource_upload(pg_temp.id('c'), pg_temp.s('p2'), true) $$, 'course staff can finish it');
-- B: waiting for approval, then published, assigned and suspended
reset role;
delete from private.pending_uploads where course_id = pg_temp.id('c');
set local role authenticated;
select pg_temp.act_as(pg_temp.u('9f2'));
select public.request_course_publication(pg_temp.id('c'));
select throws_ok($$ select public.begin_course_resource_upload(pg_temp.id('c'), 'w.pdf', 'application/pdf', 10) $$, 'P0001', 'AQS: this course is waiting for approval; withdraw the request to edit it (Q-07-3)', 'no upload while the course waits for approval');
select pg_temp.act_as(pg_temp.u('9f1'));
select public.approve_course_publication(pg_temp.id('c'));
select public.assign_course(pg_temp.id('c'), pg_temp.u('9f4'));
select pg_temp.act_as(pg_temp.u('9f4'));
select is((select count(*)::int from public.lesson_resources where course_id = pg_temp.id('c') and lesson_id is null), 1, 'an assigned learner sees the course document');
select pg_temp.act_as(pg_temp.u('9f0'));
select public.set_organization_status(pg_temp.id('org'), 'suspended');
select pg_temp.act_as(pg_temp.u('9f4'));
select is((select count(*)::int from public.lesson_resources where course_id = pg_temp.id('c') and lesson_id is null), 0, 'after the organisation is suspended, the learner sees no course document');
select throws_ok($$ select * from public.media_access('resource', (select id from public.lesson_resources where file_name='doc.pdf' limit 1)) $$, '42501', null, 'after suspension, the file cannot be opened');
-- The same check by id
reset role;
select set_config('t.doc', (select id::text from public.lesson_resources where file_name='doc.pdf'), true);
set local role authenticated;
select pg_temp.act_as(pg_temp.u('9f4'));
select throws_ok($$ select * from public.media_access('resource', pg_temp.id('doc')) $$, '42501', 'AQS: not permitted', 'after suspension, the file cannot be opened by its id either');
reset role;
select * from finish();
rollback;
