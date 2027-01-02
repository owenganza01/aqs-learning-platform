-- =============================================================================
-- Tests for migration 0053, part 2: what waits for a person in each course (course_tasks; issues 44, 61, 74, 75 and 86).
-- Synthetic data; rolled back.
-- People: PA 8b0 and PA2 8b7 | Org A: AADM 8b1 and AADM2 8b5 org admins, AINS 8b2 instructor (course staff),
--   OINS 8b3 instructor (not staff), AL 8b4 learner | Org B: BADM 8b6 org admin.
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
-- What a person is told: one line per course (to approve, declined, captions to check, corrections to decide).
create function pg_temp.tasks(p_who text, p_org uuid) returns text language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.u(p_who));
  return (select coalesce(string_agg(concat_ws(' ', t.course_title || ':', case when t.to_approve then 'approve' end, case when t.declined_at is not null then 'declined' end,
                                               nullif(t.captions_to_check, 0) || ' captions', nullif(t.corrections_to_decide, 0) || ' corrections'), ', ' order by t.course_title), 'nothing')
            from public.course_tasks(p_org) t);
end $$;
grant execute on function pg_temp.tasks(text, uuid) to authenticated;
-- A course with one reading lesson, made by this person.
create function pg_temp.course(p_who text, p_name text, p_org uuid, p_title text) returns void language plpgsql as $$
declare v_lesson uuid;
begin
  perform pg_temp.act_as(pg_temp.u(p_who));
  perform set_config('t.' || p_name, public.create_course(p_org, p_title, 'tasks-' || p_name)::text, true);
  v_lesson := public.add_lesson(public.add_course_module(pg_temp.id(p_name), 'Module'), 'Lesson', 'reading');
  perform public.set_lesson_body(v_lesson, 'Teh text');
  perform set_config('t.' || p_name || '_l', v_lesson::text, true);
end $$;
grant execute on function pg_temp.course(text, text, uuid, text) to authenticated;

select plan(43);

select ok(to_regprocedure('public.course_tasks(uuid)') is not null, 'the function exists');

insert into auth.users (id, email, raw_user_meta_data) values
  (pg_temp.u('8b0'), 'tpa@tasks.example.test',  '{"full_name": "Pat Platform"}'),
  (pg_temp.u('8b7'), 'tpa2@tasks.example.test', '{"full_name": "Paz Platform"}'),
  (pg_temp.u('8b1'), 'tadm@tasks.example.test', '{"full_name": "Ada Admin"}'),
  (pg_temp.u('8b5'), 'tad2@tasks.example.test', '{"full_name": "Abe Admin"}'),
  (pg_temp.u('8b2'), 'tins@tasks.example.test', '{"full_name": "Ina Instructor"}'),
  (pg_temp.u('8b3'), 'toth@tasks.example.test', '{"full_name": "Otto Instructor"}'),
  (pg_temp.u('8b4'), 'tlea@tasks.example.test', '{"full_name": "Lea Learner"}'),
  (pg_temp.u('8b6'), 'tbad@tasks.example.test', '{"full_name": "Bea Admin"}');
select private.grant_platform_admin(pg_temp.u('8b0'), 'AQS Owner (test)', 'PA for course task tests');
select private.grant_platform_admin(pg_temp.u('8b7'), 'AQS Owner (test)', 'second PA for course task tests');

set local role authenticated;
select pg_temp.act_as(pg_temp.u('8b0'));
select set_config('t.org_a', public.create_organization('Tasks Org A', 'tasks-org-a')::text, true);
select set_config('t.org_b', public.create_organization('Tasks Org B', 'tasks-org-b')::text, true);
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('8b1'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('8b5'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('8b2'), 'instructor');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('8b3'), 'instructor');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('8b4'), 'learner');
select public.grant_org_role(pg_temp.id('org_b'), pg_temp.u('8b6'), 'org_admin');
select pg_temp.p12_accept(pg_temp.id('org_a'), pg_temp.u('8b1'));
select pg_temp.p12_accept(pg_temp.id('org_b'), pg_temp.u('8b6'));
select public.set_organization_status(pg_temp.id('org_a'), 'active');
select public.set_organization_status(pg_temp.id('org_b'), 'active');

-- Declined by an admin -------------------------------------------------------------------------------
select pg_temp.course('8b2', 'quiet', pg_temp.id('org_a'), 'Quiet');
select is(pg_temp.tasks('8b2', pg_temp.id('org_a')) || ' / ' || pg_temp.tasks('8b1', pg_temp.id('org_a')), 'nothing / nothing', 'a draft with nothing to report is not listed');
select pg_temp.course('8b2', 'back', pg_temp.id('org_a'), 'Back');
select public.request_course_publication(pg_temp.id('back'));
select is(pg_temp.tasks('8b1', pg_temp.id('org_a')), 'Back: approve', 'a proposed course waits for the admins');
select is(pg_temp.tasks('8b2', pg_temp.id('org_a')), 'nothing', 'and not for the instructor who proposed it');
select pg_temp.act_as(pg_temp.u('8b1'));
select public.decline_course_publication(pg_temp.id('back'), 'Add the sources.');
select is(pg_temp.tasks(who, pg_temp.id('org_a')), want, 'declined: ' || who)
  from (values ('8b2', 'Back: declined'), ('8b1', 'Back: declined'), ('8b5', 'Back: declined'), ('8b3', 'nothing'), ('8b4', 'nothing'), ('8b6', 'nothing'), ('8b0', 'nothing')) v(who, want);
select pg_temp.act_as(pg_temp.u('8b2'));
select is((select declined_at from public.course_tasks(pg_temp.id('org_a'))), (select declined_at from public.course_last_decline(pg_temp.id('back'))), 'the time is that of course_last_decline');
select public.request_course_publication(pg_temp.id('back'));
select is(pg_temp.tasks('8b2', pg_temp.id('org_a')) || ' / ' || pg_temp.tasks('8b5', pg_temp.id('org_a')), 'nothing / Back: approve', 'proposed again, it no longer counts as declined');
select pg_temp.act_as(pg_temp.u('8b2'));
select public.withdraw_course_publication_request(pg_temp.id('back'));
select is(pg_temp.tasks('8b2', pg_temp.id('org_a')), 'Back: declined', 'withdrawn, it does again (issue 75)');

-- The admin who proposed a course is not asked to decide it (P22) --------------------------------------
select pg_temp.course('8b1', 'own', pg_temp.id('org_a'), 'Own');
select public.request_course_publication(pg_temp.id('own'));
select is(pg_temp.tasks('8b1', pg_temp.id('org_a')), 'Back: declined', 'an admin is not asked to approve their own proposal');
select is(pg_temp.tasks('8b5', pg_temp.id('org_a')), 'Back: declined, Own: approve', 'another admin is');

-- Captions to check: members-only drafts, videos whose captions are not confirmed for these files --------
select pg_temp.course('8b2', 'films', pg_temp.id('org_a'), 'Films');
reset role;
create function pg_temp.film(p_course text, p_title text, p_video boolean, p_confirmed text) returns void language plpgsql as $$
declare
  v_course uuid := pg_temp.id(p_course);
  v_lesson uuid := gen_random_uuid();
  v_video  text := v_course || '/' || v_lesson || '/film.mp4';
  v_track  text := v_course || '/' || v_lesson || '/captions-' || gen_random_uuid() || '.vtt';
begin
  insert into public.lessons (id, course_id, module_id, position, title, type)
  select v_lesson, v_course, m.id, (select count(*) from public.lessons l where l.module_id = m.id), p_title, 'video' from public.course_modules m where m.course_id = v_course;
  insert into public.lesson_contents (lesson_id, course_id, updated_by, video_path, video_content_type, video_size_bytes)
  values (v_lesson, v_course, pg_temp.u('8b2'), case when p_video then v_video end, case when p_video then 'video/mp4' end, case when p_video then 10 end);
  insert into public.lesson_caption_tracks (lesson_id, course_id, caption_path, language, uploaded_by, confirmed_by, confirmed_at, confirmation_note, confirmed_video_path, confirmed_caption_path)
  select v_lesson, v_course, v_track, 'en', pg_temp.u('8b2'), case when c then pg_temp.u('8b1') end, case when c then now() end, case when c then 'Checked' end,
         case when c then v_video end, case p_confirmed when 'yes' then v_track when 'older file' then 'older.vtt' end
    from (select p_confirmed <> 'no') x(c);
end $$;
select pg_temp.film('films', 'New', true, 'no'), pg_temp.film('films', 'Checked', true, 'yes'), pg_temp.film('films', 'Captions replaced', true, 'older file'), pg_temp.film('films', 'No video', false, 'no');
set local role authenticated;
select is(pg_temp.tasks('8b5', pg_temp.id('org_a')), 'Back: declined, Films: 2 captions, Own: approve', 'an admin sees videos whose captions are new or replaced, not confirmed ones or those without a video');
select is(pg_temp.tasks('8b2', pg_temp.id('org_a')), 'Back: declined', 'course staff are not asked to check captions');
select is(pg_temp.tasks('8b3', pg_temp.id('org_a')), 'nothing', 'nor is an instructor who is not on the staff');
reset role;
update public.courses set visibility = 'public' where id = pg_temp.id('films');
set local role authenticated;
select is(pg_temp.tasks('8b5', pg_temp.id('org_a')), 'Back: declined, Own: approve', 'a public course has no captions to check here');
reset role;
update public.courses set visibility = 'organization', publication_requested_at = now(), publication_requested_by = pg_temp.u('8b2') where id = pg_temp.id('films');
set local role authenticated;
select is(pg_temp.tasks('8b5', pg_temp.id('org_a')), 'Back: declined, Films: approve, Own: approve', 'nor has a course that already waits for approval');
reset role;
update public.courses set status = 'archived', publication_requested_at = null, publication_requested_by = null, archived_at = now(), archived_by = pg_temp.u('8b1') where id = pg_temp.id('films');
set local role authenticated;

-- Corrections to decide (G4) ------------------------------------------------------------------------------
select pg_temp.act_as(pg_temp.u('8b5'));
select public.approve_course_publication(pg_temp.id('own'));
select pg_temp.act_as(pg_temp.u('8b1'));
select public.add_course_staff(pg_temp.id('own'), pg_temp.u('8b2'));
select public.propose_course_correction('course_title', pg_temp.id('own'), 'Owned', 'typo', true);
select pg_temp.act_as(pg_temp.u('8b2'));
select set_config('t.k', public.propose_course_correction('lesson_body', pg_temp.id('own_l'), 'The text', 'typo', true)::text, true);
select is(pg_temp.tasks(who, pg_temp.id('org_a')), want, 'corrections: ' || who)
  from (values ('8b1', 'Back: declined, Own: 1 corrections'), ('8b5', 'Back: declined, Own: 2 corrections'), ('8b2', 'Back: declined'), ('8b6', 'nothing'), ('8b0', 'nothing')) v(who, want);
-- The costly parts are read only for courses the caller may see tasks of, and once: otherwise the time taken tells an outsider
-- that an organization exists. Counted in calls of course_last_decline; Org A has two open drafts here (Quiet, Back).
reset role;
set local track_functions = 'all';
create function pg_temp.reads(p_who text) returns bigint language plpgsql as $$
declare
  v_before bigint := coalesce(pg_stat_get_xact_function_calls('public.course_last_decline(uuid)'::regprocedure), 0);
begin
  perform pg_temp.act_as(pg_temp.u(p_who));
  perform * from public.course_tasks(pg_temp.id('org_a'));
  return coalesce(pg_stat_get_xact_function_calls('public.course_last_decline(uuid)'::regprocedure), 0) - v_before;
end $$;
grant execute on function pg_temp.reads(text) to authenticated;
set local role authenticated;
select is(pg_temp.reads(who), want::bigint, 'drafts read for ' || who || ': ' || want)
  from (values ('8b3', 0), ('8b4', 0), ('8b6', 0), ('8b0', 0), ('8b1', 2)) v(who, want);
select pg_temp.act_as(pg_temp.u('8b5'));
select public.decide_course_correction(pg_temp.id('k'), true);
select is(pg_temp.tasks('8b5', pg_temp.id('org_a')), 'Back: declined, Own: 1 corrections', 'a decided correction no longer counts');

-- AQS courses: Platform Admins only (null) --------------------------------------------------------------------
select pg_temp.course('8b0', 'aqs', null, 'AQS course');
select public.request_course_publication(pg_temp.id('aqs'));
select is(pg_temp.tasks(who, null), want, 'AQS courses: ' || who)
  from (values ('8b0', 'nothing'), ('8b7', 'AQS course: approve'), ('8b1', 'nothing'), ('8b2', 'nothing'), ('8b4', 'nothing')) v(who, want);
select pg_temp.act_as(pg_temp.u('8b7'));
select public.approve_course_publication(pg_temp.id('aqs'));
select public.propose_course_correction('course_title', pg_temp.id('aqs'), 'AQS courses', 'typo', true);
select is(pg_temp.tasks('8b0', null) || ' / ' || pg_temp.tasks('8b7', null), 'AQS course: 1 corrections / nothing', 'a correction waits for the Platform Admin who did not propose it');

-- Nobody without a right learns anything -----------------------------------------------------------------------
select is(pg_temp.tasks('8b1', gen_random_uuid()), 'nothing', 'an unknown organization gives nothing, and no error');
select is(pg_temp.tasks('8b1', pg_temp.id('org_b')), 'nothing', 'nor does another organization');
select pg_temp.act_as(pg_temp.u('8b0'));
select public.set_organization_status(pg_temp.id('org_a'), 'suspended');
select is(pg_temp.tasks('8b1', pg_temp.id('org_a')) || ' / ' || pg_temp.tasks('8b2', pg_temp.id('org_a')), 'nothing / nothing', 'a suspended organization''s admin and instructor get nothing');
reset role;
update public.profiles set status = 'deactivated', deactivated_at = now() where id = pg_temp.u('8b2');
set local role authenticated;
select pg_temp.act_as(pg_temp.u('8b2'));
select throws_ok($$ select * from public.course_tasks(pg_temp.id('org_a')) $$, '42501', 'AQS: account is not active', 'a deactivated account is refused');
reset role;
select ok(has_function_privilege('authenticated', 'public.course_tasks(uuid)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.course_tasks(uuid)', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.course_tasks(uuid)', 'EXECUTE'), 'only signed-in people may call it');

select * from finish();
rollback;
