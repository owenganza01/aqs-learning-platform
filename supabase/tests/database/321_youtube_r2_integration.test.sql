-- =============================================================================
-- 0032 integration: a lesson video submitted through R2, reviewed, uploaded to the AQS YouTube channel by the
-- worker, confirmed and attached at gate 2; the channel connection (Vault); withdrawal; access boundaries.
-- People: PA1 c01, PA2 c02 (Platform Admins) | Org A: ADM c03 org admin, INS c04 instructor, LRN c05 learner
--         Org B: BINS c06 instructor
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
-- Test-owner reads of rows no client role can read.
create function pg_temp.sf(p_sub uuid, p_field text) returns text language sql security definer as $$
  select coalesce((select to_jsonb(s) ->> p_field from public.video_submissions s where s.id = p_sub), '<none>');
$$;
create function pg_temp.job(p_sub uuid, p_field text) returns text language sql security definer as $$
  select coalesce((select to_jsonb(j) ->> p_field from private.youtube_upload_jobs j where j.submission_id = p_sub), '<none>');
$$;
create function pg_temp.conn(p_field text) returns text language sql security definer as $$
  select coalesce((select to_jsonb(c) ->> p_field from private.youtube_connection c), '<none>');
$$;
create function pg_temp.vault_value() returns text language sql security definer as $$
  select v.decrypted_secret from vault.decrypted_secrets v join private.youtube_connection c on c.refresh_token_vault_id = v.id;
$$;
create function pg_temp.yt(p_lesson uuid) returns text language sql security definer as $$
  select coalesce((select youtube_id from public.lesson_contents where lesson_id = p_lesson), '<none>');
$$;
create function pg_temp.pending(p_sub uuid) returns int language sql security definer as $$
  select count(*)::int from private.pending_uploads u join public.video_submissions s on s.object_path = u.object_name where s.id = p_sub;
$$;
create function pg_temp.expire_state(p_hash bytea) returns void language sql security definer as $$
  update private.youtube_oauth_states set expires_at = now() - interval '1 second' where state_hash = p_hash;
$$;
create function pg_temp.audits(p_action text) returns int language sql security definer as $$
  select count(*)::int from private.organization_audit where action = p_action;
$$;
grant execute on function pg_temp.u(text), pg_temp.act_as(uuid), pg_temp.id(text), pg_temp.p12_accept(uuid, uuid),
  pg_temp.sf(uuid, text), pg_temp.job(uuid, text), pg_temp.conn(text), pg_temp.vault_value(), pg_temp.yt(uuid),
  pg_temp.pending(uuid), pg_temp.expire_state(bytea), pg_temp.audits(text) to anon, authenticated, service_role;
create function pg_temp.req() returns jsonb language sql immutable as $$
  select '{"schema": "aqs.video_requirements.v1", "format_and_size": true, "spoken_language_stated": true,
           "captions_plan": true, "audio_intelligible": true, "content_matches_lesson": true,
           "no_third_party_personal_data": true, "rights_cleared": true, "non_sensitive": true,
           "no_external_advertising": true, "note": "Recorded in the AQS studio"}'::jsonb;
$$;
create function pg_temp.conf(p_lang text) returns jsonb language sql immutable as $$
  select jsonb_build_object('schema', 'aqs.video_publication.v1',
    'aqs_channel',         jsonb_build_object('confirmed', true, 'note', 'Uploaded by AQS to the AQS channel'),
    'visibility_unlisted', jsonb_build_object('confirmed', true, 'note', 'Unlisted, confirmed by the worker and in Studio'),
    'embedding_allowed',   jsonb_build_object('confirmed', true, 'note', 'Allow embedding is on'),
    'audience_set',        jsonb_build_object('confirmed', true, 'note', 'Audience setting chosen'),
    'captions_published',  jsonb_build_object('confirmed', true, 'note', 'Automatic captions checked', 'language', p_lang),
    'non_sensitive',       jsonb_build_object('confirmed', true, 'note', 'Nothing sensitive in the course or video'));
$$;
grant execute on function pg_temp.req(), pg_temp.conf(text) to authenticated, service_role;

select plan(62);

-- Fixtures ----------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  (pg_temp.u('c01'), 'zpa1@example.test', '{"full_name": "ZZ Pat One"}'),
  (pg_temp.u('c02'), 'zpa2@example.test', '{"full_name": "ZZ Pat Two"}'),
  (pg_temp.u('c03'), 'zadm@example.test', '{"full_name": "ZZ Ada Admin"}'),
  (pg_temp.u('c04'), 'zins@example.test', '{"full_name": "ZZ Ina Instructor"}'),
  (pg_temp.u('c05'), 'zlrn@example.test', '{"full_name": "ZZ Lea Learner"}'),
  (pg_temp.u('c06'), 'zbin@example.test', '{"full_name": "ZZ Ben Instructor"}');
select private.grant_platform_admin(pg_temp.u('c01'), 'AQS Owner (test)', 'PA1 for 0032 integration tests');
select private.grant_platform_admin(pg_temp.u('c02'), 'AQS Owner (test)', 'PA2 for 0032 integration tests');

set local role authenticated;
select pg_temp.act_as(pg_temp.u('c01'));
select set_config('t.org_a', public.create_organization('ZZ R2 Org A', 'zz-r2-org-a')::text, true);
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('c03'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('c04'), 'instructor');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('c05'), 'learner');
select pg_temp.p12_accept(pg_temp.id('org_a'), pg_temp.u('c03'));
select public.set_organization_status(pg_temp.id('org_a'), 'active');
select set_config('t.org_b', public.create_organization('ZZ R2 Org B', 'zz-r2-org-b')::text, true);
select public.grant_org_role(pg_temp.id('org_b'), pg_temp.u('c06'), 'instructor');

select pg_temp.act_as(pg_temp.u('c04'));
select set_config('t.cp', public.create_course(pg_temp.id('org_a'), 'ZZ R2 public course', 'zz-r2-public')::text, true);
select public.update_course_details(pg_temp.id('cp'), 'ZZ R2 public course', '', 'public', 'open');
select set_config('t.m', public.add_course_module(pg_temp.id('cp'), 'M')::text, true);
select set_config('t.v1', public.add_lesson(pg_temp.id('m'), 'Lecture one', 'video')::text, true);
select set_config('t.v2', public.add_lesson(pg_temp.id('m'), 'Lecture two', 'video')::text, true);

-- 1. Begin an R2 submission -------------------------------------------------------------------------
select set_config('t.s1', public.begin_r2_video_submission(pg_temp.id('v1'), 'lecture one.mp4', 'video/mp4', 300000000, 'en',
  'youtube_automatic')::text, true);
select is(pg_temp.sf(pg_temp.id('s1'), 'storage_backend'), 'r2', '1 an R2 submission is stored in R2');
select is(pg_temp.sf(pg_temp.id('s1'), 'r2_key'), 'videos/' || pg_temp.id('cp') || '/' || pg_temp.id('s1') || '/v1',
  '2 its object key is videos/<course>/<submission>/v<version>, built by the database');
select is(pg_temp.pending(pg_temp.id('s1')), 0, '3 no Supabase Storage upload path is issued for it');
select is(pg_temp.sf(pg_temp.id('s1'), 'status'), 'uploading', '4 it starts as uploading');
select throws_ok($$ select public.begin_r2_video_submission(pg_temp.id('v1'), 'again.mp4', 'video/mp4', 1000, 'en', 'youtube_automatic') $$,
  '22023', null, '5 the 0019 rules still apply: one open submission per lesson');
select throws_ok($$ select public.begin_r2_video_submission(pg_temp.id('v2'), 'x.mov', 'video/quicktime', 1000, 'en', 'youtube_automatic') $$,
  '22023', null, '6 the 0019 rules still apply: MP4 or WebM only');
select throws_ok($$ select public.begin_r2_video_submission(pg_temp.id('v2'), 'big.mp4', 'video/mp4', 524288001, 'en', 'youtube_automatic') $$,
  '22023', null, '7 the 0019 rules still apply: at most 500 MB');
select pg_temp.act_as(pg_temp.u('c06'));
select throws_ok($$ select public.begin_r2_video_submission(pg_temp.id('v2'), 'x.mp4', 'video/mp4', 1000, 'en', 'youtube_automatic') $$,
  null, null, '8 another organisation''s instructor cannot submit to this lesson');
select pg_temp.act_as(pg_temp.u('c05'));
select throws_ok($$ select public.begin_r2_video_submission(pg_temp.id('v2'), 'x.mp4', 'video/mp4', 1000, 'en', 'youtube_automatic') $$,
  null, null, '9 a learner cannot submit a video');

-- 2. Finish only after R2 confirmed the object --------------------------------------------------------
select pg_temp.act_as(pg_temp.u('c04'));
select throws_ok($$ select public.finish_video_submission(pg_temp.id('s1'), pg_temp.req(), true) $$,
  '22023', 'AQS: the video file did not arrive; upload it again', '10 finishing before the R2 upload was confirmed is refused');
select throws_ok($$ select public.r2_mark_uploaded(pg_temp.id('s1'), 300000000) $$,
  '42501', null, '11 a signed-in person cannot mark an upload complete (service role only)');
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);  -- as in production: no signed-in person
select throws_ok($$ select public.r2_mark_uploaded(pg_temp.id('s1'), 299999999) $$,
  '22023', 'AQS: the stored file is not the size that was declared; upload it again', '12 a stored size that differs from the declared size is refused');
select lives_ok($$ select public.r2_mark_uploaded(pg_temp.id('s1'), 300000000) $$, '13 the Edge Function records the confirmed upload');
select isnt(pg_temp.sf(pg_temp.id('s1'), 'r2_uploaded_at'), null, '14 the upload time is recorded');
reset role;
set local role authenticated;
select pg_temp.act_as(pg_temp.u('c04'));
select lives_ok($$ select public.finish_video_submission(pg_temp.id('s1'), pg_temp.req(), true) $$, '15 the instructor submits the video');
select is(pg_temp.sf(pg_temp.id('s1'), 'status'), 'submitted', '16 it is submitted for AQS review');
select throws_ok($$ select * from public.r2_upload_target(pg_temp.id('s1')) $$, '42501', null, '17 once submitted, nobody can write to the R2 file');

-- 3. Review: approving queues the YouTube upload ----------------------------------------------------
select pg_temp.act_as(pg_temp.u('c01'));
select lives_ok($$ select public.start_content_review(pg_temp.id('s1')) $$, '18 a Platform Admin starts the review');
select is((select public.r2_preview_target(pg_temp.id('s1'))), 'videos/' || pg_temp.id('cp') || '/' || pg_temp.id('s1') || '/v1',
  '19 the reviewer gets the preview target of the file under review');
select pg_temp.act_as(pg_temp.u('c03'));
select throws_ok($$ select public.r2_preview_target(pg_temp.id('s1')) $$, '42501', null, '20 an organisation admin cannot preview a file in AQS review');
select pg_temp.act_as(pg_temp.u('c01'));
select is(pg_temp.job(pg_temp.id('s1'), 'state'), '<none>', '21 nothing is uploaded before the decision');
select lives_ok($$ select public.decide_content_review(pg_temp.id('s1'), 'approved_for_publication', null) $$, '22 the reviewer approves');
select is(pg_temp.job(pg_temp.id('s1'), 'state'), 'queued', '23 approval queues the YouTube upload');
select is(pg_temp.audits('video.youtube_queued'), 1, '24 the queueing is audited');

-- 4. The channel connection -----------------------------------------------------------------------
select pg_temp.act_as(pg_temp.u('c04'));
select throws_ok($$ select public.youtube_connect_begin(sha256('state-1')) $$, null, null, '25 an instructor cannot connect the channel');
select throws_ok($$ select * from public.youtube_connection_status() $$, null, null, '26 an instructor cannot see the connection');
select pg_temp.act_as(pg_temp.u('c01'));
select is((select status from public.youtube_connection_status()), 'disconnected', '27 the channel starts disconnected');
select lives_ok($$ select public.youtube_connect_begin(sha256('state-1')) $$, '28 a Platform Admin starts the connection');
select lives_ok($$ select public.youtube_connect_begin(sha256('state-2')) $$, '29 a second attempt can be started');
select lives_ok($$ select public.youtube_connect_begin(sha256('state-3')) $$, '30 and a third');
select throws_ok($$ select * from public.youtube_worker_connection() $$, '42501', null, '31 a signed-in person can never read the refresh token');
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);  -- as in production: no signed-in person
select is((select count(*)::int from public.youtube_claim_job('w-1')), 0, '32 no job is handed out while the channel is not connected');
select throws_ok($$ select public.youtube_connect_complete(sha256('state-1'), 'UCotherOTHERotherOTHER11', 'Other', 'refresh-token-value-1', 'UCaqsAQSaqsAQSaqsAQSaqs1') $$,
  '22023', 'AQS: this is not the AQS YouTube channel; sign in with the account that owns it', '33 another channel is refused');
select pg_temp.expire_state(sha256('state-2'));
select throws_ok($$ select public.youtube_connect_complete(sha256('state-2'), 'UCaqsAQSaqsAQSaqsAQSaqs1', 'AQS', 'refresh-token-value-1', 'UCaqsAQSaqsAQSaqsAQSaqs1') $$,
  '22023', 'AQS: this connection request has expired; start again', '34 an expired state value is refused');
select is(public.youtube_connect_complete(sha256('state-3'), 'UCaqsAQSaqsAQSaqsAQSaqs1', 'AQS E-Learning', 'refresh-token-value-1', 'UCaqsAQSaqsAQSaqsAQSaqs1'),
  'UCaqsAQSaqsAQSaqsAQSaqs1', '35 the AQS channel connects');
select throws_ok($$ select public.youtube_connect_complete(sha256('state-3'), 'UCaqsAQSaqsAQSaqsAQSaqs1', 'AQS', 'refresh-token-value-2', 'UCaqsAQSaqsAQSaqsAQSaqs1') $$,
  '22023', 'AQS: this connection request has expired; start again', '36 a state value is single use');
select is(pg_temp.vault_value(), 'refresh-token-value-1', '37 the refresh token is stored in Vault');
reset role;  -- the private table is read by the test owner, not by a client role
select ok(pg_temp.conn('refresh_token_vault_id') <> '<none>' and not exists (
    select 1 from private.youtube_connection c where to_jsonb(c)::text like '%refresh-token-value%'),
  '38 the connection row holds only the Vault id, never the token');
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);  -- as in production: no signed-in person
select is((select refresh_token from public.youtube_worker_connection()), 'refresh-token-value-1', '39 the worker (service role) reads the token');
select is(pg_temp.audits('youtube.connect'), 1, '40 the connection is audited');
reset role;
set local role authenticated;
select pg_temp.act_as(pg_temp.u('c02'));
select is((select status || ' ' || channel_title || ' ' || connected_by_name from public.youtube_connection_status()),
  'connected AQS E-Learning ZZ Pat One', '41 Platform Admins see the connected channel and who connected it');

-- 5. The worker: lease, progress, confirmation ---------------------------------------------------
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);  -- as in production: no signed-in person
select set_config('t.j1', (select job_id from public.youtube_claim_job('w-1'))::text, true);
select is(pg_temp.job(pg_temp.id('s1'), 'id'), pg_temp.id('j1')::text, '42 the worker claims the queued job');
select is((select r2_key from public.youtube_claim_job('w-2') where submission_id = pg_temp.id('s1')), null,
  '43 a second worker does not get a job that is leased');
select lives_ok($$ select public.youtube_save_progress(pg_temp.id('j1'), 'w-1', 'processing', null, 300000000, 'abcdefghijk') $$,
  '44 the worker records that YouTube received the whole file');
select throws_ok($$ select public.youtube_record_ready(pg_temp.id('j1'), 'w-1', 'abcdefghijk', 'UCaqsAQSaqsAQSaqsAQSaqs1', 'private', 'processed', 'succeeded') $$,
  '22023', 'AQS: the video is not Unlisted', '45 a video that is not Unlisted is never accepted');
select throws_ok($$ select public.youtube_mark_r2_deleted(pg_temp.id('j1')) $$,
  '22023', null, '46 the R2 copy cannot be marked deleted before the video is ready');
select lives_ok($$ select public.youtube_record_ready(pg_temp.id('j1'), 'w-1', 'abcdefghijk', 'UCaqsAQSaqsAQSaqsAQSaqs1', 'unlisted', 'processed', 'succeeded') $$,
  '47 a processed, Unlisted video on the AQS channel is accepted');
select is(pg_temp.sf(pg_temp.id('s1'), 'technical_check'), '<none>', '48 the worker does not record the reviewer''s technical check (a person''s step, 0020)');
select is(pg_temp.job(pg_temp.id('s1'), 'youtube_id'), 'abcdefghijk', '49 the job keeps the confirmed video id for gate 2');
select is(pg_temp.yt(pg_temp.id('v1')), '<none>', '50 nothing is attached to the lesson before gate 2');
select lives_ok($$ select public.youtube_mark_r2_deleted(pg_temp.id('j1')) $$, '51 the R2 copy may now be deleted');

-- 6. Gate 2 (unchanged): a Platform Admin who is not the submitter attaches the video ------------------
reset role;
set local role authenticated;
select pg_temp.act_as(pg_temp.u('c04'));
select throws_ok($$ select public.attach_verified_youtube(pg_temp.id('s1'), 'abcdefghijk', pg_temp.conf('en')) $$,
  '42501', null, '52 the instructor cannot attach the video');
select pg_temp.act_as(pg_temp.u('c02'));
-- The reviewing Platform Admin runs the technical check: youtube-verify asks as that person, then
-- records the lookup with the secret key naming them (0035, AQS-SEC-04).
select public.youtube_check_target(pg_temp.id('s1'));
reset role;
set local role service_role;
select public.record_youtube_check(pg_temp.id('s1'), pg_temp.u('c02'), 'abcdefghijk', 'found', '{"channel_match": true}'::jsonb);
reset role;
set local role authenticated;
select pg_temp.act_as(pg_temp.u('c02'));
select lives_ok($$ select public.attach_verified_youtube(pg_temp.id('s1'), 'abcdefghijk', pg_temp.conf('en')) $$,
  '53 a Platform Admin confirms the publication');
select is(pg_temp.yt(pg_temp.id('v1')), 'abcdefghijk', '54 the YouTube video is attached to the lesson');
select is(pg_temp.sf(pg_temp.id('s1'), 'status'), 'published', '55 the submission is published');

-- 7. Withdrawal stops an unfinished upload --------------------------------------------------------
select pg_temp.act_as(pg_temp.u('c04'));
select set_config('t.s2', public.begin_r2_video_submission(pg_temp.id('v2'), 'two.mp4', 'video/mp4', 1000, 'en', 'youtube_automatic')::text, true);
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);  -- as in production: no signed-in person
select public.r2_mark_uploaded(pg_temp.id('s2'), 1000);
reset role;
set local role authenticated;
select pg_temp.act_as(pg_temp.u('c04'));
select public.finish_video_submission(pg_temp.id('s2'), pg_temp.req(), true);
select pg_temp.act_as(pg_temp.u('c01'));
select public.start_content_review(pg_temp.id('s2'));
select public.decide_content_review(pg_temp.id('s2'), 'approved_for_publication', null);
select pg_temp.act_as(pg_temp.u('c04'));
select lives_ok($$ select public.withdraw_video_submission(pg_temp.id('s2')) $$, '56 the instructor withdraws an approved video');
select is(pg_temp.job(pg_temp.id('s2'), 'state') || ' / ' || pg_temp.job(pg_temp.id('s2'), 'last_error'),
  'failed / Withdrawn by the course team', '57 its upload job stops');
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);  -- as in production: no signed-in person
select is((select count(*)::int from public.youtube_claim_job('w-3') where submission_id = pg_temp.id('s2')), 0,
  '58 the worker never uploads a withdrawn video');
reset role;
set local role authenticated;
select pg_temp.act_as(pg_temp.u('c01'));
select throws_ok($$ select public.retry_youtube_upload(pg_temp.id('s2')) $$, '22023',
  'AQS: only a failed upload of an approved video, with its file still stored, can be retried',
  '59 a withdrawn video''s stopped upload cannot be retried');

-- 8. A completed upload that is not yet submitted is kept, and cannot be finished once removed --------
select pg_temp.act_as(pg_temp.u('c04'));
select set_config('t.s3', public.begin_r2_video_submission(pg_temp.id('v2'), 'three.mp4', 'video/mp4', 1000, 'en', 'youtube_automatic')::text, true);
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.r2_mark_uploaded(pg_temp.id('s3'), 1000);
reset role;
update public.video_submissions set created_at = now() - interval '2 days', r2_uploaded_at = now() - interval '2 days' where id = pg_temp.id('s3');
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select ok(not exists (select 1 from public.r2_cleanup_batch() where submission_id = pg_temp.id('s3')),
  '60 a completed upload waiting to be submitted is not treated as abandoned after a day');
reset role;
update public.video_submissions set r2_uploaded_at = now() - interval '8 days' where id = pg_temp.id('s3');
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is((select reason from public.r2_cleanup_batch() where submission_id = pg_temp.id('s3')), 'abandoned',
  '61 ... but is cleaned up when it was never submitted within the keep period');
select public.r2_mark_deleted(pg_temp.id('s3'));
reset role;
set local role authenticated;
select pg_temp.act_as(pg_temp.u('c04'));
select throws_ok($$ select public.finish_video_submission(pg_temp.id('s3'), pg_temp.req(), true) $$, '22023',
  'AQS: the video file did not arrive; upload it again', '62 a submission whose R2 file was removed cannot be finished');

select * from finish();
rollback;
