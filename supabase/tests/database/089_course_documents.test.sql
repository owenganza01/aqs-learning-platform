-- =============================================================================
-- Tests for migration 0030 (course-level documents, A10). Reference prepared 1 December 2026; NOT applied
-- to any hosted database. SIMULATED storage as in 088.
-- People: PA 9f0 | Org A: ADM 9f1 org admin | INS 9f2 instructor (staff) | IN2 9f3 instructor (not
--         staff) | LRN 9f4 learner | Org B: OTH 9f5 instructor, OAD 9f6 org admin
-- Course C (Org A, organization-only, draft): module M, reading lesson R
-- Tests 28-32: learners, after Course C is published and assigned (approval by the org admin).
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

select plan(32);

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

-- 1-6. Course staff add a course-level document --------------------------------------------------------
select set_config('t.p1', public.begin_course_resource_upload(pg_temp.id('c'), 'handbook.pdf', 'application/pdf', 4096), true);
select ok(pg_temp.s('p1') ~ ('^' || pg_temp.s('c') || '/[0-9a-f-]{36}/handbook\.pdf$'), 'the issued path has the 0007 format {course}/{id}/{name}');
select is(pg_temp.course_files(pg_temp.id('c')), '<none>', 'issuing a path adds no document yet');
select throws_ok($$ select public.finish_course_resource_upload(pg_temp.id('c'), pg_temp.s('p1'), true) $$, '22023',
  'AQS: the file did not arrive; upload it again', 'a file that did not arrive cannot be confirmed');
select lives_ok($$ select pg_temp.upload(pg_temp.s('p1')) $$, 'staff upload to the issued path');
select is(public.finish_course_resource_upload(pg_temp.id('c'), pg_temp.s('p1'), true)::text, split_part(pg_temp.s('p1'), '/', 2),
  'confirming creates the document with the id in its path');
select is(pg_temp.course_files(pg_temp.id('c')), 'handbook.pdf:true', 'the course now has one course-level document (lesson_id is null)');

-- 7-9. Lesson files and course files never cross over ------------------------------------------------------
select is(pg_temp.files_of(pg_temp.id('r')), '<none>', 'the course-level document is not listed under any lesson');
select set_config('t.pl', public.begin_lesson_resource_upload(pg_temp.id('r'), 'lesson.pdf', 'application/pdf', 4096), true);
select pg_temp.upload(pg_temp.s('pl'));
select throws_ok($$ select public.finish_course_resource_upload(pg_temp.id('c'), pg_temp.s('pl'), true) $$, '22023',
  'AQS: this upload was not started or was cancelled; upload the file again', 'a lesson file''s path cannot become a course document');
select set_config('t.p2', public.begin_course_resource_upload(pg_temp.id('c'), 'syllabus.pdf', 'application/pdf', 4096), true);
select pg_temp.upload(pg_temp.s('p2'));
select throws_ok($$ select public.finish_lesson_resource_upload(pg_temp.id('r'), pg_temp.s('p2'), true) $$, '22023', null,
  'a course document''s path cannot become a lesson file');
select lives_ok($$ select public.finish_course_resource_upload(pg_temp.id('c'), pg_temp.s('p2'), null) $$, 'it is confirmed as a course document');

-- 10-12. The existing limits apply ------------------------------------------------------------------------
select throws_ok($$ select public.begin_course_resource_upload(pg_temp.id('c'), 'page.html', 'text/html', 10) $$, '22023',
  'AQS: this type of file cannot be added to a course', 'a type the course-files bucket refuses is refused');
select throws_ok($$ select public.begin_course_resource_upload(pg_temp.id('c'), 'big.pdf', 'application/pdf', 104857601) $$, '22023',
  'AQS: files can be at most 100 MB', 'the 100 MB limit applies');
select is(pg_temp.course_files(pg_temp.id('c')), 'handbook.pdf:true,syllabus.pdf:false', 'L7(a): not downloadable unless chosen');

-- 13-17. Who may add documents -------------------------------------------------------------------------------
select pg_temp.act_as(pg_temp.u('9f3'));
select throws_ok($$ select public.begin_course_resource_upload(pg_temp.id('c'), 'x.pdf', 'application/pdf', 10) $$, '42501', null,
  'an instructor of the same organisation who is not course staff cannot add a document');
select pg_temp.act_as(pg_temp.u('9f4'));
select throws_ok($$ select public.begin_course_resource_upload(pg_temp.id('c'), 'x.pdf', 'application/pdf', 10) $$, '42501', null,
  'a learner cannot add a document');
select pg_temp.act_as(pg_temp.u('9f5'));
select throws_ok($$ select public.begin_course_resource_upload(pg_temp.id('c'), 'x.pdf', 'application/pdf', 10) $$, '42501', null,
  'isolation: an instructor of another organisation cannot add a document');
select pg_temp.act_as(pg_temp.u('9f6'));
select throws_ok($$ select public.begin_course_resource_upload(pg_temp.id('c'), 'x.pdf', 'application/pdf', 10) $$, '42501', null,
  'isolation: an Organization Admin of another organisation cannot add a document');
select pg_temp.act_as(pg_temp.u('9f0'));
select throws_ok($$ select public.begin_course_resource_upload(pg_temp.id('c'), 'x.pdf', 'application/pdf', 10) $$, '42501', null,
  'a Platform Admin who is not course staff cannot add a document to an organisation course');

-- 18-22. Who may see and open them (unchanged 0007 and 0010 rules) ------------------------------------------------
select pg_temp.act_as(pg_temp.u('9f2'));
select is((select count(*)::int from public.lesson_resources where course_id = pg_temp.id('c') and lesson_id is null), 2,
  'course staff see the course documents');
select is((select count(*)::int from public.media_access('resource', (select id from public.lesson_resources where file_name = 'syllabus.pdf'))), 1,
  'course staff can open even a non-downloadable document (to check their upload)');
select pg_temp.act_as(pg_temp.u('9f5'));
select is((select count(*)::int from public.lesson_resources where course_id = pg_temp.id('c')), 0,
  'isolation: another organisation sees no document of this course');
select pg_temp.act_as(pg_temp.u('9f6'));
select is((select count(*)::int from public.lesson_resources where course_id = pg_temp.id('c')), 0,
  'isolation: another organisation''s admin sees none either');
reset role;
select is((select count(*)::int from public.lesson_resources r where r.lesson_id is null and r.storage_path not like r.course_id::text || '/' || r.id::text || '/%'), 0,
  'every course document keeps the {course}/{id}/{name} path');

-- 23-24. Integrity -----------------------------------------------------------------------------------------------
select throws_ok($$ insert into public.lesson_resources (lesson_id, course_id, storage_path, file_name, content_type, size_bytes, created_by)
                   values (null, gen_random_uuid(), 'x/y/z.pdf', 'z.pdf', 'application/pdf', 10, '00000000-0000-4000-8000-0000000009f2') $$,
  null, null, 'a course document must belong to an existing course (new foreign key)');
select ok(not private.storage_object_orphaned('course-files', pg_temp.s('p1'), now() - interval '30 days', 168),
  'the orphaned-file clean-up never selects a course document''s file');

-- 26-27. The existing edit and delete functions work for course documents (they are keyed on course_id)
set local role authenticated;
select pg_temp.act_as(pg_temp.u('9f2'));
select lives_ok($$ select public.update_lesson_resource((select id from public.lesson_resources where file_name = 'syllabus.pdf'), 'syllabus-2027.pdf', true) $$,
  'staff rename a course document and make it downloadable');
select lives_ok($$ select public.delete_lesson_resource((select id from public.lesson_resources where file_name = 'handbook.pdf')) $$,
  'staff delete a course document');
reset role;

-- 28-32. Learners: an enrolled learner of the published course sees the course documents and opens
-- the downloadable ones (A10 learner side; same 0007/0010 rules as lesson files) -------------------------
set local role authenticated;
select pg_temp.act_as(pg_temp.u('9f4'));
select is((select count(*)::int from public.lesson_resources where course_id = pg_temp.id('c') and lesson_id is null), 0,
  'a learner sees no course document while the course is a draft');
select pg_temp.act_as(pg_temp.u('9f2'));
select set_config('t.p3', public.begin_course_resource_upload(pg_temp.id('c'), 'notes.pdf', 'application/pdf', 4096), true);
select pg_temp.upload(pg_temp.s('p3'));
select public.finish_course_resource_upload(pg_temp.id('c'), pg_temp.s('p3'), false);
select public.request_course_publication(pg_temp.id('c'));
select pg_temp.act_as(pg_temp.u('9f1'));
select public.approve_course_publication(pg_temp.id('c'));
select public.assign_course(pg_temp.id('c'), pg_temp.u('9f4'));
select pg_temp.act_as(pg_temp.u('9f4'));
select is((select string_agg(file_name || ':' || downloadable, ',' order by file_name) from public.lesson_resources
            where course_id = pg_temp.id('c') and lesson_id is null), 'notes.pdf:false,syllabus-2027.pdf:true',
  'the assigned learner sees both course documents of the published course');
select is((select count(*)::int from public.media_access('resource', (select id from public.lesson_resources where file_name = 'syllabus-2027.pdf'))), 1,
  'the learner may open a downloadable course document');
select throws_ok($$ select * from public.media_access('resource', (select id from public.lesson_resources where file_name = 'notes.pdf')) $$,
  '42501', 'AQS: not permitted', 'the learner may not open a course document that is not downloadable (L7a)');
select pg_temp.act_as(pg_temp.u('9f3'));
select is((select count(*)::int from public.lesson_resources where course_id = pg_temp.id('c')), 0,
  'a member of the same organisation who is not enrolled sees no course document');
reset role;

select * from finish();
rollback;
