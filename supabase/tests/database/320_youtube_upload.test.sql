-- =============================================================================
-- Tests for 0032 (automatic YouTube upload, Cloudflare R2 temporary storage): worker, cleanup and access.
-- The submission, review, withdrawal and connection integration is tested in 321_youtube_r2_integration.
-- 13 Dec 2026: the fixture sets r2_uploaded_at on R2 submissions past "uploading" (new constraint
-- video_submissions_r2_submitted); no assertion changed.
-- People: PA a01 | Org A: ADM a02 org admin, INS a03 instructor (course staff), LRN a06 learner
--         Org B: BADM a04 org admin, BINS a05 instructor (course staff)
-- Submissions (inserted as the test owner, R2 unless noted):
--   S1 Org A L1 v1 approved | S2 Org A L3 v1 rejected 8 days ago | S3 Org A L3 v2 rejected 2 days ago
--   S4 Org A L2 v1 still uploading after 2 days | S5 Org B LB1 v1 approved, Supabase Storage (old path)
--   S6 Org B LB2 v1 approved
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
create function pg_temp.u(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000000' || p)::uuid $$;
create function pg_temp.act_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('t.' || p_name)::uuid $$;
create function pg_temp.p12_accept(p_org uuid, p_admin uuid) returns void language sql security definer as $p12$
  insert into public.invitations (org_id, email, role, token_hash, status, invited_by, accepted_by, accepted_at)
  select p_org, p.email, 'org_admin', sha256(convert_to('p12-fixture-' || p_org::text || p_admin::text, 'UTF8')),
         'accepted', p_admin, p_admin, now()
    from public.profiles p where p.id = p_admin;
$p12$;
grant execute on function pg_temp.u(text), pg_temp.act_as(uuid), pg_temp.id(text), pg_temp.p12_accept(uuid, uuid)
  to anon, authenticated, service_role;
-- Test-owner reads of rows no client role can read.
create function pg_temp.job(p_sub uuid, p_field text) returns text language sql security definer as $$
  select to_jsonb(j) ->> p_field from private.youtube_upload_jobs j where j.submission_id = p_sub;
$$;
create function pg_temp.r2_deleted(p_sub uuid) returns boolean language sql security definer as $$
  select r2_deleted_at is not null from public.video_submissions where id = p_sub;
$$;
create function pg_temp.due_now(p_sub uuid) returns void language sql security definer as $$
  update private.youtube_upload_jobs set next_attempt_at = now() - interval '1 second' where submission_id = p_sub;
$$;
create function pg_temp.job_id(p_sub uuid) returns uuid language sql security definer as $$
  select id from private.youtube_upload_jobs where submission_id = p_sub;
$$;
grant execute on function pg_temp.job(uuid, text), pg_temp.r2_deleted(uuid), pg_temp.due_now(uuid), pg_temp.job_id(uuid)
  to anon, authenticated, service_role;
create function pg_temp.req() returns jsonb language sql immutable as $$
  select '{"schema": "aqs.video_requirements.v1", "format_and_size": true, "spoken_language_stated": true,
           "captions_plan": true, "audio_intelligible": true, "content_matches_lesson": true,
           "no_third_party_personal_data": true, "rights_cleared": true, "non_sensitive": true,
           "no_external_advertising": true, "note": "Recorded in the AQS studio"}'::jsonb;
$$;

select plan(54);

-- Fixtures ----------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  (pg_temp.u('a01'), 'ypa@example.test',   '{"full_name": "ZZ Pat Admin"}'),
  (pg_temp.u('a02'), 'yadm@example.test',  '{"full_name": "ZZ Ada Admin"}'),
  (pg_temp.u('a03'), 'yins@example.test',  '{"full_name": "ZZ Ina Instructor"}'),
  (pg_temp.u('a04'), 'ybadm@example.test', '{"full_name": "ZZ Bea Admin"}'),
  (pg_temp.u('a05'), 'ybins@example.test', '{"full_name": "ZZ Ben Instructor"}'),
  (pg_temp.u('a06'), 'ylrn@example.test',  '{"full_name": "ZZ Lea Learner"}');
select private.grant_platform_admin(pg_temp.u('a01'), 'AQS Owner (test)', 'PA for 0032 tests');

set local role authenticated;
select pg_temp.act_as(pg_temp.u('a01'));
select set_config('t.org_a', public.create_organization('ZZ YT Org A', 'zz-yt-org-a')::text, true);
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('a02'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('a03'), 'instructor');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('a06'), 'learner');
select pg_temp.p12_accept(pg_temp.id('org_a'), pg_temp.u('a02'));
select public.set_organization_status(pg_temp.id('org_a'), 'active');
select set_config('t.org_b', public.create_organization('ZZ YT Org B', 'zz-yt-org-b')::text, true);
select public.grant_org_role(pg_temp.id('org_b'), pg_temp.u('a04'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_b'), pg_temp.u('a05'), 'instructor');
select pg_temp.p12_accept(pg_temp.id('org_b'), pg_temp.u('a04'));
select public.set_organization_status(pg_temp.id('org_b'), 'active');

select pg_temp.act_as(pg_temp.u('a03'));
select set_config('t.ca', public.create_course(pg_temp.id('org_a'), 'ZZ YT course A', 'zz-yt-a')::text, true);
select set_config('t.ma', public.add_course_module(pg_temp.id('ca'), 'M')::text, true);
select set_config('t.l1', public.add_lesson(pg_temp.id('ma'), 'Lecture one', 'video')::text, true);
select set_config('t.l2', public.add_lesson(pg_temp.id('ma'), 'Lecture two', 'video')::text, true);
select set_config('t.l3', public.add_lesson(pg_temp.id('ma'), 'Lecture three', 'video')::text, true);
select set_config('t.l4', public.add_lesson(pg_temp.id('ma'), 'Lecture four', 'video')::text, true);
select pg_temp.act_as(pg_temp.u('a05'));
select set_config('t.cb', public.create_course(pg_temp.id('org_b'), 'ZZ YT course B', 'zz-yt-b')::text, true);
select set_config('t.mb', public.add_course_module(pg_temp.id('cb'), 'M')::text, true);
select set_config('t.lb1', public.add_lesson(pg_temp.id('mb'), 'B lecture one', 'video')::text, true);
select set_config('t.lb2', public.add_lesson(pg_temp.id('mb'), 'B lecture two', 'video')::text, true);
reset role;

create function pg_temp.sub(p_id uuid, p_course uuid, p_lesson uuid, p_version int, p_status text, p_by uuid,
                            p_r2 boolean, p_age interval) returns void language sql as $$
  insert into public.video_submissions (id, course_id, lesson_id, version, submitted_by, submitted_at, object_path,
    content_type, size_bytes, file_name, spoken_language, caption_source, non_sensitive_attested, requirements_confirmed,
    status, content_reviewer_id, content_decided_at, content_decision_reason, storage_backend, r2_key, r2_uploaded_at, created_at, updated_at)
  values (p_id, p_course, p_lesson, p_version,
    case when p_status = 'uploading' then null else p_by end,
    case when p_status = 'uploading' then null else now() - p_age end,
    p_course || '/' || p_lesson || '/submission-' || p_id || '.mp4', 'video/mp4', 400000000, 'lecture.mp4', 'en',
    'youtube_automatic', p_status <> 'uploading', case when p_status = 'uploading' then null else pg_temp.req() end,
    p_status,
    case when p_status in ('approved_for_publication', 'rejected') then pg_temp.u('a01') end,
    case when p_status in ('approved_for_publication', 'rejected') then now() - p_age end,
    case when p_status = 'rejected' then 'Not suitable' end,
    case when p_r2 then 'r2' else 'supabase' end,
    case when p_r2 then 'videos/' || p_course || '/' || p_id || '/v' || p_version end,
    case when p_r2 and p_status not in ('uploading', 'withdrawn') then now() - p_age end,
    now() - p_age, now() - p_age);
$$;
select pg_temp.sub(pg_temp.u('b01'), pg_temp.id('ca'), pg_temp.id('l1'), 1, 'approved_for_publication', pg_temp.u('a03'), true, '1 hour');
select pg_temp.sub(pg_temp.u('b02'), pg_temp.id('ca'), pg_temp.id('l3'), 1, 'rejected', pg_temp.u('a03'), true, '8 days');
select pg_temp.sub(pg_temp.u('b03'), pg_temp.id('ca'), pg_temp.id('l3'), 2, 'rejected', pg_temp.u('a03'), true, '2 days');
select pg_temp.sub(pg_temp.u('b04'), pg_temp.id('ca'), pg_temp.id('l2'), 1, 'uploading', pg_temp.u('a03'), true, '2 days');
select pg_temp.sub(pg_temp.u('b05'), pg_temp.id('cb'), pg_temp.id('lb1'), 1, 'approved_for_publication', pg_temp.u('a05'), false, '1 hour');
select pg_temp.sub(pg_temp.u('b07'), pg_temp.id('ca'), pg_temp.id('l4'), 1, 'submitted', pg_temp.u('a03'), true, '1 hour');
select pg_temp.sub(pg_temp.u('b06'), pg_temp.id('cb'), pg_temp.id('lb2'), 1, 'approved_for_publication', pg_temp.u('a05'), true, '1 hour');
insert into private.youtube_connection (channel_id, channel_title, refresh_token_vault_id, status, connected_by, connected_at)
values ('UCaqsAQSaqsAQSaqsAQSaqs1', 'AQS E-Learning', gen_random_uuid(), 'connected', pg_temp.u('a01'), now());

-- R2 keys ---------------------------------------------------------------------------------------
select throws_ok($$ update public.video_submissions set r2_key = 'videos/../other' where id = pg_temp.u('b01') $$,
  '23514', null, 'an R2 key that is not videos/<course>/<submission>/v<version> is refused');

-- Which R2 file a person may use (the key always comes from the database) ---------------------------
set local role authenticated;
select pg_temp.act_as(pg_temp.u('a03'));
select is((select r2_key from public.r2_upload_target(pg_temp.u('b04'))),
  'videos/' || pg_temp.id('ca') || '/' || pg_temp.u('b04') || '/v1', 'the course instructor gets the upload target of their own unfinished upload');
select throws_ok($$ select * from public.r2_upload_target(pg_temp.u('b01')) $$, '42501', null, 'no upload target once the file is submitted and approved');
select pg_temp.act_as(pg_temp.u('a05'));
select throws_ok($$ select * from public.r2_upload_target(pg_temp.u('b04')) $$, '42501', null, 'another organisation''s instructor cannot write to this file');
select throws_ok($$ select * from public.r2_upload_target(gen_random_uuid()) $$, '42501', null, 'an unknown submission gives the same answer (no enumeration)');
select pg_temp.act_as(pg_temp.u('a06'));
select throws_ok($$ select * from public.r2_upload_target(pg_temp.u('b04')) $$, '42501', null, 'a learner of the same organisation cannot write to this file');
select pg_temp.act_as(pg_temp.u('a01'));
select is(public.r2_preview_target(pg_temp.u('b07')), 'videos/' || pg_temp.id('ca') || '/' || pg_temp.u('b07') || '/v1', 'a Platform Admin can preview a submitted video');
select throws_ok($$ select public.r2_preview_target(pg_temp.u('b02')) $$, '42501', null, 'no preview of a rejected video');
select pg_temp.act_as(pg_temp.u('a02'));
select throws_ok($$ select public.r2_preview_target(pg_temp.u('b07')) $$, '42501', null, 'an organisation admin cannot preview through the AQS review path');
reset role;

-- Enqueue ---------------------------------------------------------------------------------------
select set_config('t.j1', private.youtube_enqueue(pg_temp.u('b01'))::text, true);
select is(private.youtube_enqueue(pg_temp.u('b01')), pg_temp.id('j1'), 'enqueue is idempotent: one job per submission');
select throws_ok($$ insert into private.youtube_upload_jobs (submission_id) values (pg_temp.u('b01')) $$, '23505', null,
  'a second job for the same submission is impossible');
select throws_ok($$ select private.youtube_enqueue(pg_temp.u('b02')) $$, '22023', null, 'a rejected submission is never uploaded');
select throws_ok($$ select private.youtube_enqueue(pg_temp.u('b05')) $$, '22023', null, 'a file outside R2 is not queued');

-- Who may call the worker functions -------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as(pg_temp.u('a02'));
select throws_ok($$ select * from public.youtube_claim_job('evil', 60) $$, '42501', null, 'a signed-in person cannot claim upload jobs');
select throws_ok($$ select * from private.youtube_upload_jobs $$, '42501', null, 'a signed-in person cannot read upload jobs (session addresses)');
select throws_ok($$ select * from public.r2_cleanup_batch() $$, '42501', null, 'a signed-in person cannot list R2 files');
reset role;
set local role anon;
select throws_ok($$ select * from public.youtube_claim_job('evil', 60) $$, '42501', null, 'an anonymous caller cannot claim upload jobs');
reset role;

-- Leases: one worker at a time ------------------------------------------------------------------
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);  -- as in production: no signed-in person
select is((select job_id from public.youtube_claim_job('worker-1', 120)), pg_temp.id('j1'), 'worker 1 claims the job');
select is((select count(*)::int from public.youtube_claim_job('worker-2', 120)), 0, 'worker 2 gets nothing while worker 1 holds the lease');
select throws_ok($$ select public.youtube_save_progress(pg_temp.id('j1'), 'worker-2', 'uploading', null, 10, null) $$,
  '55P03', null, 'a worker without the lease cannot write progress');
select lives_ok($$ select public.youtube_save_progress(pg_temp.id('j1'), 'worker-1', 'uploading',
  'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=SECRETSESSION', 104857600, null) $$,
  'worker 1 saves progress and the session address');
select throws_ok($$ select public.youtube_save_progress(pg_temp.id('j1'), 'worker-1', 'uploading', 'https://evil.example/collect', 1, null) $$,
  '23514', null, 'only a YouTube upload address can be stored as the session');
select throws_ok($$ select public.youtube_save_progress(pg_temp.id('j1'), 'worker-1', 'uploading', null, 999999999999, null) $$,
  '22023', null, 'a byte count beyond the file size is refused');
reset role;

-- Progress for people: right course only, never the session address ------------------------------
set local role authenticated;
select pg_temp.act_as(pg_temp.u('a03'));
select is((select state || ' ' || percent from public.video_upload_status(pg_temp.id('ca')) where submission_id = pg_temp.u('b01')),
  'upload_uploading 26', 'the course instructor sees Uploading and the percentage');
select pg_temp.act_as(pg_temp.u('a02'));
select is((select count(*)::int from public.video_upload_status(pg_temp.id('ca'))), 5, 'the organisation admin sees the course''s submissions');
select pg_temp.act_as(pg_temp.u('a01'));
select is((select count(*)::int from public.video_upload_status(pg_temp.id('cb'))), 2, 'a Platform Admin sees any course''s upload progress');
select pg_temp.act_as(pg_temp.u('a04'));
select throws_ok($$ select * from public.video_upload_status(pg_temp.id('ca')) $$, '42501', null, 'another organisation''s admin gets nothing');
select pg_temp.act_as(pg_temp.u('a05'));
select throws_ok($$ select * from public.video_upload_status(pg_temp.id('ca')) $$, '42501', null, 'another organisation''s instructor gets nothing');
select pg_temp.act_as(pg_temp.u('a06'));
select throws_ok($$ select * from public.video_upload_status(pg_temp.id('ca')) $$, '42501', null, 'a learner of the same organisation gets nothing');
reset role;
select ok(pg_get_function_result('public.video_upload_status(uuid)'::regprocedure) !~ 'session',
  'the status function has no session column');

-- Interrupted upload: failure, back-off, resume with the same session ----------------------------
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);  -- as in production: no signed-in person
select lives_ok($$ select public.youtube_record_failure(pg_temp.id('j1'), 'worker-1', true,
  'connection reset while sending to https://www.googleapis.com/upload/youtube/v3/videos?upload_id=SECRETSESSION token ya29AbCdEfGhIjKlMnOpQrStUvWxYz0123456789', 2) $$,
  'a temporary failure is recorded');
reset role;
select ok(pg_temp.job(pg_temp.u('b01'), 'last_error') !~ '(googleapis|SECRETSESSION|ya29)', 'the stored error contains no link and no token');
select is(pg_temp.job(pg_temp.u('b01'), 'state'), 'uploading', 'a temporary failure keeps the job and its progress');
select is(pg_temp.job(pg_temp.u('b01'), 'lease_owner'), null, 'the lease is released after a failure');
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);  -- as in production: no signed-in person
select is((select count(*)::int from public.youtube_claim_job('worker-2', 120)), 0, 'nothing is retried before the back-off time');
reset role;
select pg_temp.due_now(pg_temp.u('b01'));
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);  -- as in production: no signed-in person
select is((select session_uri from public.youtube_claim_job('worker-2', 120)),
  'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=SECRETSESSION',
  'after the back-off, worker 2 resumes the same YouTube session (no second upload)');

-- Ready only when processed, Unlisted and on the AQS channel; R2 deleted only after that -------------
select throws_ok($$ select public.youtube_mark_r2_deleted(pg_temp.id('j1')) $$, '22023', null, 'the R2 copy cannot be deleted before the job is ready');
select ok(not exists (select 1 from public.r2_cleanup_batch() where submission_id = pg_temp.u('b01')), 'cleanup never lists a file that is still uploading');
select throws_ok($$ select public.youtube_record_ready(pg_temp.id('j1'), 'worker-2', 'abcdefghijk', 'UCotherOTHERotherOTHER11', 'unlisted', 'processed', 'succeeded') $$,
  '22023', null, 'a video on another channel is refused');
select throws_ok($$ select public.youtube_record_ready(pg_temp.id('j1'), 'worker-2', 'abcdefghijk', 'UCaqsAQSaqsAQSaqsAQSaqs1', 'public', 'processed', 'succeeded') $$,
  '22023', null, 'a Public video is refused');
select throws_ok($$ select public.youtube_record_ready(pg_temp.id('j1'), 'worker-2', 'abcdefghijk', 'UCaqsAQSaqsAQSaqsAQSaqs1', 'unlisted', 'uploaded', 'processing') $$,
  '22023', null, 'a video still processing is not ready');
select lives_ok($$ select public.youtube_record_ready(pg_temp.id('j1'), 'worker-2', 'abcdefghijk', 'UCaqsAQSaqsAQSaqsAQSaqs1', 'unlisted', 'processed', 'succeeded') $$,
  'a processed Unlisted video on the AQS channel is ready');
reset role;
select is(pg_temp.job(pg_temp.u('b01'), 'session_uri'), null, 'the session address is erased when the job is ready');
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);  -- as in production: no signed-in person
select is((select reason from public.r2_cleanup_batch() where submission_id = pg_temp.u('b01')), 'ready', 'a ready job''s file is due for deletion');
select lives_ok($$ select public.youtube_mark_r2_deleted(pg_temp.id('j1')) $$, 'the worker records the R2 copy as deleted');
reset role;
select ok(pg_temp.r2_deleted(pg_temp.u('b01')), 'the R2 copy is recorded as deleted');

-- Cleanup of rejected, recent and abandoned files ------------------------------------------------
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);  -- as in production: no signed-in person
select is((select array_agg(reason || ':' || right(submission_id::text, 3) order by submission_id) from public.r2_cleanup_batch()),
  array['rejected:b02', 'abandoned:b04'], 'cleanup lists the old rejected file and the abandoned upload, not the recent rejection');

-- Permanent failure keeps the file; only a Platform Admin can retry ----------------------------------
reset role;
select set_config('t.j6', private.youtube_enqueue(pg_temp.u('b06'))::text, true);
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);  -- as in production: no signed-in person
select is((select job_id from public.youtube_claim_job('worker-3', 120)), pg_temp.id('j6'), 'the Org B job is claimed');
select lives_ok($$ select public.youtube_record_failure(pg_temp.id('j6'), 'worker-3', false, 'YouTube refused the video', null) $$, 'a permanent failure is recorded');
select ok(not exists (select 1 from public.r2_cleanup_batch() where submission_id = pg_temp.u('b06')), 'a failed upload keeps its R2 file for a retry');
reset role;
set local role authenticated;
select pg_temp.act_as(pg_temp.u('a04'));
select throws_ok($$ select public.retry_youtube_upload(pg_temp.u('b06')) $$, '42501', null, 'an organisation admin cannot requeue uploads');
select pg_temp.act_as(pg_temp.u('a01'));
select lives_ok($$ select public.retry_youtube_upload(pg_temp.u('b06')) $$, 'a Platform Admin requeues the failed upload');
reset role;
select is(pg_temp.job(pg_temp.u('b06'), 'state'), 'queued', 'the retried job is queued again');

-- A broken channel connection stops all claims -------------------------------------------------
update private.youtube_connection set status = 'broken';
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);  -- as in production: no signed-in person
select is((select count(*)::int from public.youtube_claim_job('worker-4', 120)), 0, 'no job is claimed while the channel connection is broken');
reset role;

select * from finish();
rollback;
