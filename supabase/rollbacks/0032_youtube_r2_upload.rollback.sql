-- Rollback of 0032 (automatic YouTube upload with Cloudflare R2). Run only with the owner's or the delivery
-- owner's authorisation, in one transaction, and only if 0032 is applied and must be undone.
-- DATA: the R2 columns of video_submissions, the upload jobs, the YouTube connection and the connect states
-- are dropped. Before running it:
--   1. stop the youtube-upload schedule (pg_cron job aqs-youtube-upload) and the R2 cleanup;
--   2. export private.youtube_upload_jobs and the R2 columns of public.video_submissions if they must be kept;
--   3. submissions stored in R2 that are not yet published cannot be read by the 0019 functions afterwards:
--      withdraw them first (their files stay in R2 until removed in the Cloudflare dashboard);
--   4. the Vault secret holding the YouTube refresh token is not deleted here: revoke AQS's access in the
--      channel owner's Google account, then delete the secret named aqs_youtube_refresh_token_* in Vault.
-- Verified in the sandbox by scripts/db-sandbox/rollback-check.sh (schema identical to "never applied").
begin;

drop function public.youtube_connect_begin(bytea);
drop function public.youtube_connect_complete(bytea, text, text, text, text);
drop function public.youtube_connection_status();
drop function public.youtube_disconnect();
drop function public.youtube_worker_connection();
drop function public.youtube_connection_broken(text);
drop function public.begin_r2_video_submission(uuid, text, text, bigint, text, text);
drop function public.r2_mark_uploaded(uuid, bigint);
drop function public.r2_selftest_allowed();
drop function public.retry_youtube_upload(uuid);
drop function public.video_upload_status(uuid);
drop function public.r2_preview_target(uuid);
drop function public.r2_upload_target(uuid);
drop function public.r2_mark_deleted(uuid);
drop function public.r2_cleanup_batch(integer, integer, integer);
drop function public.youtube_mark_r2_deleted(uuid);
drop function public.youtube_record_failure(uuid, text, boolean, text, integer);
drop function public.youtube_record_ready(uuid, text, text, text, text, text, text);
drop function public.youtube_save_progress(uuid, text, text, text, bigint, text);
drop function private.youtube_job_leased(uuid, text);
drop function public.youtube_claim_job(text, integer);
drop function private.youtube_enqueue(uuid);
drop function private.clean_upload_error(text);

drop table private.youtube_oauth_states;
drop table private.youtube_upload_jobs;
drop table private.youtube_connection;

-- The 0019 bodies, exactly.
create or replace function public.finish_video_submission(p_submission uuid, p_requirements jsonb, p_attest boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_active_user();
  v_s      public.video_submissions;
  v_course public.courses;
  v_size   bigint;
  v_err    text;
begin
  select * into v_s from public.video_submissions s where s.id = p_submission;
  v_course := private.lock_course_for_edit(v_s.course_id);
  select * into v_s from public.video_submissions s where s.id = p_submission for update;
  if v_course.visibility <> 'public' then
    raise exception 'AQS: video review through AQS is for public courses (D39)' using errcode = '22023';
  end if;
  if v_s.status <> 'uploading' then
    raise exception 'AQS: this submission is not being uploaded' using errcode = '22023';
  end if;
  if not private.storage_object_exists('course-video', v_s.object_path) then
    raise exception 'AQS: the video file did not arrive; upload it again' using errcode = '22023';
  end if;
  if v_s.caption_source = 'file'
     and (v_s.caption_path is null or not private.storage_object_exists('course-video', v_s.caption_path)) then
    raise exception 'AQS: the caption file did not arrive; upload it again' using errcode = '22023';
  end if;
  if not coalesce(p_attest, false) then
    raise exception 'AQS: confirm that the course and the video are not sensitive (Q-07-5)' using errcode = '22023';
  end if;
  v_err := private.requirements_error(p_requirements);
  if v_err is not null then
    raise exception 'AQS: the requirements checklist is incomplete or invalid at "%"', v_err using errcode = '22023';
  end if;
  select (o.metadata ->> 'size')::bigint into v_size
    from storage.objects o where o.bucket_id = 'course-video' and o.name = v_s.object_path;
  if v_size is not null and v_size not between 1 and 524288000 then
    raise exception 'AQS: videos can be at most 500 MB' using errcode = '22023';
  end if;
  update public.video_submissions
     set status = 'submitted', submitted_by = v_uid, submitted_at = now(), requirements_confirmed = p_requirements,
         non_sensitive_attested = true, size_bytes = coalesce(v_size, size_bytes), updated_at = now()
   where id = p_submission;
  update public.video_submissions set status = 'superseded', updated_at = now()
   where id = v_s.supersedes_id and status = 'changes_requested';
  delete from private.pending_uploads u
   where u.bucket_id = 'course-video' and u.object_name in (v_s.object_path, coalesce(v_s.caption_path, ''));
  perform private.course_audit('video.submit', v_course,
    jsonb_build_object('submission_id', p_submission, 'lesson_id', v_s.lesson_id, 'version', v_s.version));
end;
$$;

create or replace function public.decide_content_review(p_submission uuid, p_decision text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_active_user();
  v_s      public.video_submissions := private.admin_submission(p_submission, true);
  v_course public.courses;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_s.status <> 'in_review' then
    raise exception 'AQS: only a video in review can be decided' using errcode = '22023';
  end if;
  if p_decision is null or p_decision not in ('approved_for_publication', 'changes_requested', 'rejected') then
    raise exception 'AQS: unknown decision' using errcode = '22023';
  end if;
  if p_decision <> 'approved_for_publication' and v_reason is null then
    raise exception 'AQS: give a reason when requesting changes or rejecting' using errcode = '22023';
  end if;
  if char_length(coalesce(v_reason, '')) > 1000 then
    raise exception 'AQS: the reason can be at most 1000 characters' using errcode = '22023';
  end if;
  update public.video_submissions
     set status = p_decision, content_reviewer_id = v_uid, content_decided_at = now(),
         content_decision_reason = v_reason, updated_at = now()
   where id = p_submission;
  select * into v_course from public.courses c where c.id = v_s.course_id;
  perform private.course_audit('video.review_decision', v_course,
    jsonb_build_object('submission_id', p_submission, 'lesson_id', v_s.lesson_id, 'decision', p_decision,
                       'reason', v_reason));
end;
$$;

create or replace function public.withdraw_video_submission(p_submission uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_active_user();
  v_s      public.video_submissions;
  v_course public.courses;
begin
  select * into v_s from public.video_submissions s where s.id = p_submission for update;
  if not found or not authz.is_course_staff(v_s.course_id) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  if v_s.status not in ('uploading', 'submitted', 'in_review', 'approved_for_publication') then
    raise exception 'AQS: only a submission in progress can be withdrawn' using errcode = '22023';
  end if;
  select * into v_course from public.courses c where c.id = v_s.course_id;
  update public.video_submissions set status = 'withdrawn', updated_at = now() where id = p_submission;
  delete from private.pending_uploads u
   where u.bucket_id = 'course-video' and u.object_name in (v_s.object_path, coalesce(v_s.caption_path, ''));
  perform private.course_audit('video.withdraw', v_course,
    jsonb_build_object('submission_id', p_submission, 'lesson_id', v_s.lesson_id, 'version', v_s.version));
end;
$$;


alter table public.video_submissions
  drop constraint video_submissions_r2_submitted,
  drop constraint video_submissions_r2_uploaded,
  drop constraint video_submissions_r2_deleted,
  drop constraint video_submissions_r2_consistent,
  drop constraint video_submissions_r2_key_shape,
  drop column r2_deleted_at,
  drop column r2_uploaded_at,
  drop column r2_key,
  drop column storage_backend;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'supabase_migrations') then
    delete from supabase_migrations.schema_migrations where version = '20261213120000';
  end if;
end $$;

commit;
