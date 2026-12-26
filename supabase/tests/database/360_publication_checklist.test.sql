-- Tests for migrations 0042 and 0043: the "Ready to publish" checklist (WP-4), and a reading's content (WP-8). For every publication rule, a
-- course that breaks it lists the matching item and is refused with the same words, and a course that
-- breaks none lists nothing and is accepted. The rules themselves are covered by 050, 070, 080, 086 and 087.
-- Synthetic data only ("ZZ", example.test); one transaction, rolled back.
--   Org A: adm e01 and adm2 e02 org admins | ins e03 instructor | oth e04 instructor, not staff | lrn e05 learner
--   Org B: badm e11 org admin | pa e00 Platform Admin | out e41 no membership
--   CO: organisation only; reading RE, quiz QU (question Q1), video VI with confirmed captions
--   CP: public; reading PR, video PV showing its published master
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
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('t.' || p_name)::uuid $$;
grant execute on function pg_temp.id(text) to anon, authenticated;
create function pg_temp.act_as(p_who text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_who), 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.act_as(text) to authenticated;

-- Runs p_break as the test owner (no triggers, so a state can be made directly), then compares the
-- checklist with a proposal as p_who. Everything is undone. Answers "codes => outcome", where the
-- outcome is accepted, refused as listed, or NOT AS LISTED with the refusal.
create function pg_temp.check(p_course text, p_who text, p_break text) returns text language plpgsql as $$
declare v_codes text; v_messages text[]; v_outcome text; v_answer text;
begin
  begin
    perform set_config('session_replication_role', 'replica', true);
    if p_break <> '' then execute p_break; end if;
    perform set_config('session_replication_role', 'origin', true);
    perform pg_temp.act_as(p_who);
    perform set_config('role', 'authenticated', true);
    select coalesce(string_agg(code, ' ' order by n), 'nothing'), coalesce(array_agg(message), '{}') into v_codes, v_messages
      from public.course_publication_checklist(pg_temp.id(p_course)) with ordinality t(code, module_id, lesson_id, lesson_title, detail, message, n);
    begin
      perform public.request_course_publication(pg_temp.id(p_course));
      v_outcome := case when v_codes = 'nothing' then 'accepted' else 'NOT AS LISTED: accepted' end;
    exception when sqlstate '22023' then
      v_outcome := case when substr(sqlerrm, 6) = any (v_messages) then 'refused as listed' else 'NOT AS LISTED: ' || sqlerrm end;
    end;
    v_answer := v_codes || ' => ' || v_outcome;
    raise exception 'undo' using errcode = 'ZX999';
  exception when sqlstate 'ZX999' then null;
  end;
  return v_answer;
end $$;

-- The outcome of reading CO's checklist: ok or the SQLSTATE.
create function pg_temp.try_as(p_who text) returns text language plpgsql as $$
begin
  perform pg_temp.act_as(p_who);
  perform count(*) from public.course_publication_checklist(pg_temp.id('co'));
  return 'ok';
exception when others then return sqlstate;
end $$;
grant execute on function pg_temp.try_as(text) to authenticated;

select plan(43);

-- Fixture ----------------------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select * from (values ('pa', 'e00'), ('adm', 'e01'), ('adm2', 'e02'), ('ins', 'e03'), ('oth', 'e04'), ('lrn', 'e05'),
                                 ('badm', 'e11'), ('out', 'e41')) v(who, suffix)
  loop
    perform set_config('t.' || r.who, '00000000-0000-4000-8000-000000000' || r.suffix, true);
    insert into auth.users (id, email, raw_user_meta_data)
    values (pg_temp.id(r.who), 'pc-' || r.who || '@example.test', json_build_object('full_name', 'ZZ ' || initcap(r.who))::jsonb);
  end loop;
end $$;
select private.grant_platform_admin(pg_temp.id('pa'), 'AQS Owner (test)', 'PA for checklist tests');
create function pg_temp.p12_accept(p_org uuid, p_admin uuid) returns void language sql security definer as $p12$
  insert into public.invitations (org_id, email, role, token_hash, status, invited_by, accepted_by, accepted_at)
  select p_org, p.email, 'org_admin', sha256(convert_to('p12-fixture-' || p_org::text || p_admin::text, 'UTF8')),
         'accepted', p_admin, p_admin, now()
    from public.profiles p where p.id = p_admin;
$p12$;
grant execute on function pg_temp.p12_accept(uuid, uuid) to authenticated;
set local role authenticated;
select pg_temp.act_as('pa');
select set_config('t.org_a', public.create_organization('ZZ Checklist Org A', 'zz-checklist-a')::text, true);
select set_config('t.org_b', public.create_organization('ZZ Checklist Org B', 'zz-checklist-b')::text, true);
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.id(w), r::public.org_role)
  from (values ('adm', 'org_admin'), ('adm2', 'org_admin'), ('ins', 'instructor'), ('oth', 'instructor'), ('lrn', 'learner')) v(w, r);
select public.grant_org_role(pg_temp.id('org_b'), pg_temp.id('badm'), 'org_admin');
select pg_temp.p12_accept(pg_temp.id('org_a'), pg_temp.id('adm'));
select pg_temp.p12_accept(pg_temp.id('org_b'), pg_temp.id('badm'));
select public.set_organization_status(pg_temp.id('org_a'), 'active');
select public.set_organization_status(pg_temp.id('org_b'), 'active');

select pg_temp.act_as('ins');
select set_config('t.co', public.create_course(pg_temp.id('org_a'), 'ZZ Organisation course', 'zz-checklist-co')::text, true);
select set_config('t.ce', public.create_course(pg_temp.id('org_a'), 'ZZ Empty course', 'zz-checklist-ce')::text, true);
select set_config('t.cp', public.create_course(pg_temp.id('org_a'), 'ZZ Public course', 'zz-checklist-cp')::text, true);
select public.update_course_details(pg_temp.id('cp'), 'ZZ Public course', '', 'public', 'open');
select set_config('t.m1', public.add_course_module(pg_temp.id('co'), 'First')::text, true);
select set_config('t.m2', public.add_course_module(pg_temp.id('co'), 'Second')::text, true);
select set_config('t.re', public.add_lesson(pg_temp.id('m1'), 'Read', 'reading')::text, true);
select set_config('t.qu', public.add_lesson(pg_temp.id('m1'), 'Quiz', 'quiz')::text, true);
select set_config('t.vi', public.add_lesson(pg_temp.id('m2'), 'Watch', 'video')::text, true);
select set_config('t.qz', public.set_quiz_settings(pg_temp.id('qu'), null, null, null, null)::text, true);
select set_config('t.q1', public.add_quiz_question(pg_temp.id('qz'), 'Which exit?', 'single')::text, true);
select set_config('t.oa', public.add_quiz_option(pg_temp.id('q1'), 'Nearest', true)::text, true);
select set_config('t.ob', public.add_quiz_option(pg_temp.id('q1'), 'Any', false)::text, true);
select set_config('t.pm', public.add_course_module(pg_temp.id('cp'), 'Only')::text, true);
select set_config('t.pr', public.add_lesson(pg_temp.id('pm'), 'Read', 'reading')::text, true);
select set_config('t.pv', public.add_lesson(pg_temp.id('pm'), 'Watch', 'video')::text, true);
select public.set_lesson_body(pg_temp.id('re'), 'Read this.');
select public.set_lesson_body(pg_temp.id('pr'), 'Read this.');
select pg_temp.act_as('adm');
select public.add_course_staff(pg_temp.id('co'), pg_temp.id('adm'));
reset role;

-- The stored video and confirmed captions of VI, and the published master of PV, made directly.
set local session_replication_role = replica;
select set_config('t.vpath', pg_temp.id('co') || '/' || pg_temp.id('vi') || '/v.mp4', true),
       set_config('t.cpath', pg_temp.id('co') || '/' || pg_temp.id('vi') || '/captions-' || gen_random_uuid() || '.vtt', true);
insert into storage.objects (bucket_id, name, metadata) values ('course-video', current_setting('t.vpath'), '{"size": 10}');
insert into public.lesson_contents (lesson_id, course_id, body, video_path, video_content_type, video_size_bytes, updated_by)
values (pg_temp.id('vi'), pg_temp.id('co'), '', current_setting('t.vpath'), 'video/mp4', 10, pg_temp.id('ins'))
on conflict (lesson_id) do update set video_path = excluded.video_path, video_content_type = excluded.video_content_type,
  video_size_bytes = excluded.video_size_bytes;
insert into public.lesson_caption_tracks (lesson_id, course_id, caption_path, language, uploaded_by, confirmed_by, confirmed_at,
                                          confirmation_note, confirmed_video_path, confirmed_caption_path)
values (pg_temp.id('vi'), pg_temp.id('co'), current_setting('t.cpath'), 'en', pg_temp.id('ins'), pg_temp.id('adm'), now(), 'Checked',
        current_setting('t.vpath'), current_setting('t.cpath'));
insert into public.video_submissions (course_id, lesson_id, version, submitted_by, submitted_at, object_path, content_type, size_bytes, file_name,
    spoken_language, caption_source, non_sensitive_attested, requirements_confirmed, status, content_reviewer_id, content_review_started_at,
    content_decided_at, youtube_id, publication_verifier_id, publication_verified_at, publication_confirmations, is_master)
select pg_temp.id('cp'), pg_temp.id('pv'), 1, pg_temp.id('ins'), now(), pg_temp.id('cp') || '/' || pg_temp.id('pv') || '/submission-1.mp4',
       'video/mp4', 10, 'v.mp4', 'en', 'youtube_automatic', true,
       '{"schema": "aqs.video_requirements.v1", "format_and_size": true, "spoken_language_stated": true, "captions_plan": true,
         "audio_intelligible": true, "content_matches_lesson": true, "no_third_party_personal_data": true, "rights_cleared": true,
         "non_sensitive": true, "no_external_advertising": true, "note": "Recorded in the AQS studio"}'::jsonb,
       'published', pg_temp.id('pa'), now(), now(), 'AAAAAAAAAAA', pg_temp.id('pa'), now(),
       (select jsonb_object_agg(k, jsonb_build_object('confirmed', true, 'note', 'Checked in YouTube Studio by the reviewer')
                                   || case when k = 'captions_published' then '{"language": "en"}'::jsonb else '{}'::jsonb end)
               || '{"schema": "aqs.video_publication.v1"}'::jsonb
          from unnest(array['aqs_channel', 'visibility_unlisted', 'embedding_allowed', 'audience_set', 'captions_published', 'non_sensitive']) k),
       true;
insert into public.lesson_contents (lesson_id, course_id, body, youtube_id, youtube_attested_by, updated_by)
values (pg_temp.id('pv'), pg_temp.id('cp'), '', 'AAAAAAAAAAA', pg_temp.id('pa'), pg_temp.id('ins'))
on conflict (lesson_id) do update set youtube_id = excluded.youtube_id, youtube_attested_by = excluded.youtube_attested_by;
set local session_replication_role = origin;

-- 1-3. Nothing unmet: the checklist is empty and the proposal is accepted ---------------------------
select is(pg_temp.check('co', 'ins', ''), 'nothing => accepted', 'a complete organisation course lists nothing and can be proposed');
select is(pg_temp.check('cp', 'ins', ''), 'nothing => accepted', 'a complete public course lists nothing and can be proposed');
select is(pg_temp.check('ce', 'ins', ''), 'no_lessons => refused as listed', 'an empty course needs a lesson');

-- 4-21. One broken rule at a time ---------------------------------------------------------------------
select is(pg_temp.check('co', 'ins', $$ insert into public.course_modules (course_id, position, title) values (pg_temp.id('co'), 9, 'Spare') $$),
  'module_empty => refused as listed', 'an empty module');
select is(pg_temp.check('ce', 'ins', $$ insert into public.course_modules (course_id, position, title) values (pg_temp.id('ce'), 1, 'Spare') $$),
  'no_lessons => refused as listed', 'a course without lessons says so once, not again for each module');
select is(pg_temp.check('co', 'ins', $$ delete from public.quiz_options; delete from public.quiz_questions where id = pg_temp.id('q1') $$),
  'quiz_empty => refused as listed', 'a quiz without questions');
select is(pg_temp.check('co', 'ins', $$ delete from public.quizzes where id = pg_temp.id('qz'); delete from public.quiz_questions where id = pg_temp.id('q1') $$),
  'quiz_empty => refused as listed', 'a quiz lesson that was never opened in the quiz builder');
select is(pg_temp.check('co', 'ins', $$ delete from public.quiz_options where id = pg_temp.id('oa') $$),
  'question_options => refused as listed', 'a question with one option (said once, though its answer is missing too)');
select is(pg_temp.check('co', 'ins', $$ update public.quiz_option_keys set is_correct = false where option_id = pg_temp.id('oa') $$),
  'question_correct => refused as listed', 'a single-choice question without a correct answer');
select is(pg_temp.check('co', 'ins', $$ update public.quiz_option_keys set is_correct = true where option_id = pg_temp.id('ob') $$),
  'question_correct => refused as listed', 'a single-choice question with two correct answers');
select is(pg_temp.check('co', 'ins', $$ update public.quiz_questions set type = 'multiple' where id = pg_temp.id('q1');
                                       update public.quiz_option_keys set is_correct = true where option_id = pg_temp.id('ob') $$),
  'nothing => accepted', 'a multiple-choice question may have two correct answers');
select is(pg_temp.check('co', 'ins', $$ update public.quiz_questions set type = 'multiple' where id = pg_temp.id('q1');
                                       update public.quiz_option_keys set is_correct = false where option_id = pg_temp.id('oa') $$),
  'question_correct => refused as listed', 'a multiple-choice question without a correct answer');
select is(pg_temp.check('co', 'ins', $$ update public.lesson_contents set video_path = null, video_content_type = null, video_size_bytes = null where lesson_id = pg_temp.id('vi') $$),
  'video_missing => refused as listed', 'a video lesson without a video');
select is(pg_temp.check('cp', 'ins', $$ delete from public.lesson_contents where lesson_id = pg_temp.id('pv') $$),
  'video_missing => refused as listed', 'a public video lesson without a video (said once, not also as "not approved")');
select is(pg_temp.check('co', 'ins', $$ update public.lesson_contents set video_path = null, video_content_type = null, video_size_bytes = null, youtube_id = 'BBBBBBBBBBB',
                                          youtube_attested_by = pg_temp.id('pa') where lesson_id = pg_temp.id('vi') $$),
  'youtube_not_public => refused as listed', 'a YouTube video in an organisation-only course');
select is(pg_temp.check('co', 'ins', $$ insert into storage.objects (bucket_id, name) values ('course-thumbnails', pg_temp.id('co') || '/thumbnail-00000000-0000-4000-8000-000000000001.png');
                                       update public.courses set thumbnail_path = 'course-thumbnails/' || pg_temp.id('co') || '/thumbnail-00000000-0000-4000-8000-000000000001.png' where id = pg_temp.id('co') $$),
  'cover_visibility => refused as listed', 'a cover image that no longer fits who can find the course');
select is(pg_temp.check('cp', 'ins', $$ update public.courses set thumbnail_path = 'course-thumbnails/' || pg_temp.id('cp') || '/thumbnail-00000000-0000-4000-8000-000000000001.png' where id = pg_temp.id('cp') $$),
  'cover_file_missing => refused as listed', 'a cover image whose file is gone');
select is(pg_temp.check('co', 'ins', $$ update public.lessons set preview_requested_at = now(), preview_requested_by = pg_temp.id('ins'), is_preview = true,
                                          preview_approved_by = pg_temp.id('pa'), preview_approved_at = now() where id = pg_temp.id('re') $$),
  'preview_not_public => refused as listed', 'a public preview in an organisation-only course');
select is(pg_temp.check('co', 'ins', $$ update storage.objects set name = name || '.gone' where name = current_setting('t.vpath') $$),
  'video_file_missing => refused as listed', 'a video whose file is gone');
select is(pg_temp.check('co', 'ins', $$ insert into public.lesson_resources (id, lesson_id, course_id, storage_path, file_name, content_type, size_bytes, created_by)
                                         values ('00000000-0000-4000-8000-0000000000f1', pg_temp.id('re'), pg_temp.id('co'), pg_temp.id('co') || '/00000000-0000-4000-8000-0000000000f1/gone.pdf', 'gone.pdf', 'application/pdf', 5, pg_temp.id('ins')) $$),
  'file_missing => refused as listed', 'a lesson file that is gone');
select is(pg_temp.check('co', 'ins', $$ insert into public.lesson_resources (id, lesson_id, course_id, storage_path, file_name, content_type, size_bytes, created_by)
                                         values ('00000000-0000-4000-8000-0000000000f1', null, pg_temp.id('co'), pg_temp.id('co') || '/00000000-0000-4000-8000-0000000000f1/gone.pdf', 'gone.pdf', 'application/pdf', 5, pg_temp.id('ins')) $$),
  'file_missing => refused as listed', 'a course document that is gone');

-- 22-27. Video review and captions (D39) ----------------------------------------------------------------
select is(pg_temp.check('cp', 'ins', $$ update public.lesson_contents set youtube_id = 'BBBBBBBBBBB' where lesson_id = pg_temp.id('pv') $$),
  'video_not_approved => refused as listed', 'a public video that is not its published master');
select is(pg_temp.check('cp', 'ins', $$ insert into storage.objects (bucket_id, name) values ('course-video', pg_temp.id('cp') || '/' || pg_temp.id('pv') || '/v.mp4');
                                       update public.lesson_contents set youtube_id = null, youtube_attested_by = null, video_content_type = 'video/mp4', video_size_bytes = 10,
                                          video_path = pg_temp.id('cp') || '/' || pg_temp.id('pv') || '/v.mp4' where lesson_id = pg_temp.id('pv') $$),
  'video_needs_review => refused as listed', 'a public course with a stored video');
select is(pg_temp.check('co', 'ins', $$ delete from public.lesson_caption_tracks where lesson_id = pg_temp.id('vi') $$),
  'captions_missing => refused as listed', 'a stored video without captions');
select is(pg_temp.check('co', 'ins', $$ update public.lesson_caption_tracks set confirmed_by = null, confirmed_at = null, confirmation_note = null,
                                          confirmed_video_path = null, confirmed_caption_path = null where lesson_id = pg_temp.id('vi') $$),
  'captions_unconfirmed => refused as listed', 'captions nobody confirmed');
select is(pg_temp.check('co', 'ins', $$ update public.lesson_caption_tracks set confirmed_video_path = 'an earlier upload' where lesson_id = pg_temp.id('vi') $$),
  'captions_unconfirmed => refused as listed', 'captions confirmed before the latest upload');
select is(pg_temp.check('co', 'adm', ''), 'captions_self => refused as listed',
  'P22: the admin who confirmed the captions is told another admin must; the instructor is not (test 1)');

-- A reading without content (0043) -----------------------------------------------------------------------
select is(pg_temp.check('co', 'ins', $$ delete from public.lesson_contents where lesson_id = pg_temp.id('re') $$),
  'reading_empty => refused as listed', 'a reading that was never written');
select is(pg_temp.check('cp', 'ins', $$ update public.lesson_contents set body = '' where lesson_id = pg_temp.id('pr') $$),
  'reading_empty => refused as listed', 'the same in a public course');
select is(pg_temp.check('co', 'ins', $$ update public.lesson_contents set body = E' \n\t ' where lesson_id = pg_temp.id('re') $$),
  'reading_empty => refused as listed', 'spaces and empty lines are not text');
select is(pg_temp.check('co', 'ins', $$ update public.lesson_contents set body = E'# \n--- ** ' || U&'\200B\00A0\FEFF' where lesson_id = pg_temp.id('re') $$),
  'reading_empty => refused as listed', 'nor are formatting marks and invisible characters');
select is(pg_temp.check('co', 'ins', $$ update public.lesson_contents set body = U&'\4F60\597D' where lesson_id = pg_temp.id('re') $$),
  'nothing => accepted', 'text in another script is text');
select is(pg_temp.check('co', 'ins', $$ delete from public.lesson_contents where lesson_id = pg_temp.id('re');
    insert into storage.objects (bucket_id, name, metadata) values ('course-files', pg_temp.id('co') || '/00000000-0000-4000-8000-0000000000f2/guide.pdf', '{"size": 5}');
    insert into public.lesson_resources (id, lesson_id, course_id, storage_path, file_name, content_type, size_bytes, downloadable, created_by)
    values ('00000000-0000-4000-8000-0000000000f2', pg_temp.id('re'), pg_temp.id('co'), pg_temp.id('co') || '/00000000-0000-4000-8000-0000000000f2/guide.pdf', 'guide.pdf', 'application/pdf', 5, true, pg_temp.id('ins')) $$),
  'nothing => accepted', 'a file learners can download is enough on its own');
select is(pg_temp.check('co', 'ins', $$ delete from public.lesson_contents where lesson_id = pg_temp.id('re');
    insert into storage.objects (bucket_id, name, metadata) values ('course-files', pg_temp.id('co') || '/00000000-0000-4000-8000-0000000000f2/guide.pdf', '{"size": 5}');
    insert into public.lesson_resources (id, lesson_id, course_id, storage_path, file_name, content_type, size_bytes, downloadable, created_by)
    values ('00000000-0000-4000-8000-0000000000f2', pg_temp.id('re'), pg_temp.id('co'), pg_temp.id('co') || '/00000000-0000-4000-8000-0000000000f2/guide.pdf', 'guide.pdf', 'application/pdf', 5, false, pg_temp.id('ins')) $$),
  'reading_empty => refused as listed', 'a file learners cannot open is not (L7(a))');
select is(pg_temp.check('co', 'ins', $$ delete from public.lesson_contents where lesson_id = pg_temp.id('re');
    insert into public.lesson_resources (id, lesson_id, course_id, storage_path, file_name, content_type, size_bytes, downloadable, created_by)
    values ('00000000-0000-4000-8000-0000000000f2', pg_temp.id('re'), pg_temp.id('co'), pg_temp.id('co') || '/00000000-0000-4000-8000-0000000000f2/guide.pdf', 'guide.pdf', 'application/pdf', 5, true, pg_temp.id('ins')) $$),
  'file_missing => refused as listed', 'a file that is gone is named as such, once, and still stops the proposal');
select is(pg_temp.check('co', 'ins', $$ delete from public.lesson_contents where lesson_id = pg_temp.id('re');
    insert into storage.objects (bucket_id, name, metadata) values ('course-files', pg_temp.id('co') || '/00000000-0000-4000-8000-0000000000f2/guide.pdf', '{"size": 5}');
    insert into public.lesson_resources (id, lesson_id, course_id, storage_path, file_name, content_type, size_bytes, downloadable, created_by)
    values ('00000000-0000-4000-8000-0000000000f2', null, pg_temp.id('co'), pg_temp.id('co') || '/00000000-0000-4000-8000-0000000000f2/guide.pdf', 'guide.pdf', 'application/pdf', 5, true, pg_temp.id('ins')) $$),
  'reading_empty => refused as listed', 'a course document does not fill a reading');
select is(pg_temp.check('co', 'ins', $$ delete from public.lesson_contents where lesson_id = pg_temp.id('re');
                                       delete from public.quiz_option_keys where option_id = pg_temp.id('oa') $$),
  'reading_empty question_correct => refused as listed', 'an empty reading is listed with the rest, in lesson order');

-- 28-29. Several at once: all of them, in course order, with where to fix each ------------------------
select is(pg_temp.check('co', 'ins', $$ insert into public.course_modules (course_id, position, title) values (pg_temp.id('co'), 9, 'Spare');
                                       update public.quiz_option_keys set is_correct = false where option_id = pg_temp.id('oa');
                                       delete from public.lesson_caption_tracks where lesson_id = pg_temp.id('vi');
                                       update public.courses set thumbnail_path = 'course-thumbnails/' || pg_temp.id('co') || '/thumbnail-00000000-0000-4000-8000-000000000001.png' where id = pg_temp.id('co') $$),
  'cover_visibility cover_file_missing question_correct captions_missing module_empty => refused as listed',
  'every unmet rule is listed at once, the course itself first and then in lesson order');
update public.quiz_option_keys set is_correct = false where option_id = pg_temp.id('oa');
set local role authenticated;
select pg_temp.act_as('ins');
select results_eq($$ select code, module_id, lesson_id, lesson_title, detail from public.course_publication_checklist(pg_temp.id('co')) $$,
  $$ values ('question_correct', pg_temp.id('m1'), pg_temp.id('qu'), 'Quiz', 'Which exit?') $$, 'an item names the module, the lesson and the question');

-- 30-33. Who may read it ----------------------------------------------------------------------------------
select is((select string_agg(w || '=' || (select pg_temp.try_as(w)), ' ' order by n) from (values (1, 'ins'), (2, 'adm'), (3, 'adm2'), (4, 'oth'), (5, 'lrn'),
           (6, 'pa'), (7, 'badm'), (8, 'out')) v(n, w)),
  'ins=ok adm=ok adm2=42501 oth=42501 lrn=42501 pa=42501 badm=42501 out=42501', 'only the course''s own staff');
select throws_ok($$ select * from public.course_publication_checklist('00000000-0000-4000-8000-00000000dead') $$, '42501', 'AQS: not permitted',
  'an unknown course gets the same refusal');
select pg_temp.act_as('ins');
reset role;
set local session_replication_role = replica;
update public.courses set status = 'archived', publication_requested_at = now(), publication_requested_by = pg_temp.id('ins'), published_at = now(), published_by = pg_temp.id('adm'), archived_at = now(), archived_by = pg_temp.id('adm') where id = pg_temp.id('co');
set local session_replication_role = origin;
set local role authenticated;
select throws_ok($$ select * from public.course_publication_checklist(pg_temp.id('co')) $$, 'P0001', 'AQS: only a draft course has a publication checklist',
  'a course that is no longer a draft has none');
reset role;
select ok(not has_function_privilege('authenticated', 'private.course_publication_problems(uuid, uuid)', 'execute')
          and not has_function_privilege('service_role', 'private.course_publication_problems(uuid, uuid)', 'execute')
          and not has_function_privilege('anon', 'public.course_publication_checklist(uuid)', 'execute')
          and not has_function_privilege('service_role', 'public.course_publication_checklist(uuid)', 'execute'),
  'the rule list is internal, and the checklist is for signed-in people only');
select * from finish();
rollback;
