-- =============================================================================
-- DRAFT migration 0032: automatic YouTube upload with Cloudflare R2 as temporary storage.
-- STATUS: proposal only. NOT in supabase/migrations, NOT applied anywhere. Needs Owen's written
-- approval ("0032 approved") before it becomes a migration. Tested only in the throwaway sandbox
-- (docs/proposals/0032/tests/320_youtube_upload.DRAFT.test.sql).
--
-- Owner decisions (7 December 2026): one AQS-owned YouTube channel; every approved organisation video
-- is uploaded automatically as Unlisted; no client YouTube accounts; the submitted file lives in a
-- private R2 bucket only until YouTube confirms processing, and is kept when an upload fails.
--
-- What this draft adds:
--   1. video_submissions: storage_backend ('supabase' | 'r2'), r2_key, r2_deleted_at.
--   2. private.youtube_connection: the one AQS channel (Vault id of the refresh token, never the token).
--   3. private.youtube_upload_jobs: one job per approved submission, worker leases, the resumable
--      session address (never readable by any client role), progress, result and errors.
--   4. Service-only functions for the youtube-upload worker (claim with a lease, save progress,
--      record ready, record failure, mark the R2 copy deleted) and for R2 cleanup.
--   5. public.video_upload_status(course): progress for that course's staff, its organisation's
--      admins and Platform Admins; nothing for anyone else; never the session address.
--   6. public.retry_youtube_upload(submission): Platform Admins requeue a failed upload while the R2
--      copy still exists.
-- Integration points (later, in the same migration once approved): decide_content_review('approve')
-- calls private.youtube_enqueue; begin/finish_video_submission set storage_backend = 'r2' and r2_key;
-- record_ready also publishes the submission and attaches the YouTube id to its lesson.
-- =============================================================================

-- 1. Where each submitted file lives ------------------------------------------------------------
alter table public.video_submissions
  add column storage_backend text not null default 'supabase' check (storage_backend in ('supabase', 'r2')),
  add column r2_key text unique,
  add column r2_deleted_at timestamptz,
  add constraint video_submissions_r2_key_shape check (
    r2_key is null or r2_key = 'videos/' || course_id::text || '/' || id::text || '/v' || version::text),
  add constraint video_submissions_r2_consistent check ((storage_backend = 'r2') = (r2_key is not null)),
  add constraint video_submissions_r2_deleted check (r2_deleted_at is null or r2_key is not null);

-- 2. The one AQS channel ------------------------------------------------------------------------
create table private.youtube_connection (
  id                     boolean primary key default true check (id),
  channel_id             text check (channel_id ~ '^UC[A-Za-z0-9_-]{22}$'),
  channel_title          text check (channel_title is null or char_length(channel_title) <= 200),
  refresh_token_vault_id uuid,  -- vault.secrets id; the token itself is only in Vault
  status                 text not null default 'disconnected' check (status in ('connected', 'disconnected', 'broken')),
  connected_by           uuid references public.profiles (id) on delete restrict,
  connected_at           timestamptz,
  last_error             text check (last_error is null or char_length(last_error) <= 300),
  constraint youtube_connection_complete check (status <> 'connected' or (channel_id is not null and refresh_token_vault_id is not null))
);
alter table private.youtube_connection enable row level security;
revoke all on table private.youtube_connection from public, anon, authenticated, service_role;

-- 3. Upload jobs ----------------------------------------------------------------------------------
create table private.youtube_upload_jobs (
  id              uuid primary key default gen_random_uuid(),
  submission_id   uuid not null unique references public.video_submissions (id) on delete restrict,
  state           text not null default 'queued'
                  check (state in ('queued', 'uploading', 'processing', 'ready', 'failed')),
  session_uri     text check (session_uri is null or session_uri like 'https://www.googleapis.com/upload/youtube/v3/videos?%'),
  bytes_sent      bigint not null default 0 check (bytes_sent >= 0),
  youtube_id      text check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  attempts        integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  lease_owner     text check (lease_owner is null or lease_owner ~ '^[A-Za-z0-9._:-]{1,80}$'),
  lease_until     timestamptz,
  last_error      text check (last_error is null or char_length(last_error) <= 300),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint youtube_jobs_ready_has_video check (state <> 'ready' or youtube_id is not null),
  constraint youtube_jobs_finished_no_session check (state not in ('ready', 'failed') or session_uri is null),
  constraint youtube_jobs_lease_pair check ((lease_owner is null) = (lease_until is null))
);
create index youtube_upload_jobs_due on private.youtube_upload_jobs (next_attempt_at)
  where state in ('queued', 'uploading', 'processing');
alter table private.youtube_upload_jobs enable row level security;
revoke all on table private.youtube_upload_jobs from public, anon, authenticated, service_role;

-- Error text shown to people and stored: no links (the resumable session address is a credential),
-- no long hex or base64 runs (tokens), one line, at most 300 characters.
create function private.clean_upload_error(p_text text) returns text
language sql immutable set search_path = '' as $$
  select nullif(left(btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(p_text, ''),
           'https?://[^[:space:]]+', '[link removed]', 'g'),
           '[A-Za-z0-9_-]{32,}', '[removed]', 'g'),
           '[[:cntrl:]]+', ' ', 'g')), 300), '');
$$;

-- Called by decide_content_review('approve') once integrated. Idempotent: one job per submission.
create function private.youtube_enqueue(p_submission uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_job uuid; v_sub public.video_submissions;
begin
  select * into v_sub from public.video_submissions where id = p_submission for update;
  if not found or v_sub.status <> 'approved_for_publication' then
    raise exception 'AQS: only an approved submission can be uploaded' using errcode = '22023';
  end if;
  if v_sub.storage_backend <> 'r2' or v_sub.r2_deleted_at is not null then
    raise exception 'AQS: the submitted file is not in temporary storage' using errcode = '22023';
  end if;
  insert into private.youtube_upload_jobs (submission_id) values (p_submission)
  on conflict (submission_id) do nothing returning id into v_job;
  if v_job is null then select id into v_job from private.youtube_upload_jobs where submission_id = p_submission; end if;
  return v_job;
end $$;
revoke all on function private.youtube_enqueue(uuid) from public, anon, authenticated, service_role;

-- 4. Worker functions (service role only) -------------------------------------------------------
-- Claim the next due job with a lease. A job whose lease is still valid is never handed to a second
-- worker (FOR UPDATE SKIP LOCKED plus the lease check), so two runs never upload the same video.
create function public.youtube_claim_job(p_worker text, p_lease_seconds integer default 150)
returns table (job_id uuid, submission_id uuid, state text, session_uri text, bytes_sent bigint, youtube_id text,
               attempts integer, r2_key text, bytes_total bigint, content_type text, title text)
language plpgsql security definer set search_path = '' as $$
declare v_job private.youtube_upload_jobs;
begin
  if p_lease_seconds not between 30 and 900 then raise exception 'AQS: lease must be 30 to 900 seconds' using errcode = '22023'; end if;
  if (select status from private.youtube_connection) is distinct from 'connected' then return; end if;
  select * into v_job from private.youtube_upload_jobs j
   where j.state in ('queued', 'uploading', 'processing') and j.next_attempt_at <= now()
     and (j.lease_until is null or j.lease_until < now())
   order by j.next_attempt_at
   limit 1 for update skip locked;
  if not found then return; end if;
  update private.youtube_upload_jobs
     set lease_owner = p_worker, lease_until = now() + make_interval(secs => p_lease_seconds), updated_at = now()
   where id = v_job.id;
  return query
    select v_job.id, s.id, v_job.state, v_job.session_uri, v_job.bytes_sent, v_job.youtube_id, v_job.attempts,
           s.r2_key, s.size_bytes, s.content_type, left(l.title, 100)
      from public.video_submissions s join public.lessons l on l.id = s.lesson_id
     where s.id = v_job.submission_id;
end $$;

-- Every write below requires the caller's valid lease on that job.
create function private.youtube_job_leased(p_job uuid, p_worker text) returns private.youtube_upload_jobs
language plpgsql security definer set search_path = '' as $$
declare v_job private.youtube_upload_jobs;
begin
  select * into v_job from private.youtube_upload_jobs where id = p_job for update;
  if not found or v_job.lease_owner is distinct from p_worker or v_job.lease_until < now() then
    raise exception 'AQS: this worker does not hold the job' using errcode = '55P03';
  end if;
  return v_job;
end $$;
revoke all on function private.youtube_job_leased(uuid, text) from public, anon, authenticated, service_role;

create function public.youtube_save_progress(p_job uuid, p_worker text, p_state text, p_session_uri text,
                                              p_bytes_sent bigint, p_youtube_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_job private.youtube_upload_jobs; v_total bigint;
begin
  v_job := private.youtube_job_leased(p_job, p_worker);
  if p_state not in ('uploading', 'processing') then raise exception 'AQS: invalid state' using errcode = '22023'; end if;
  if p_state = 'processing' and p_youtube_id is null then raise exception 'AQS: processing needs the video id' using errcode = '22023'; end if;
  select size_bytes into v_total from public.video_submissions where id = v_job.submission_id;
  if p_bytes_sent < 0 or p_bytes_sent > v_total then raise exception 'AQS: invalid byte count' using errcode = '22023'; end if;
  update private.youtube_upload_jobs
     set state = p_state, session_uri = case when p_state = 'processing' then null else p_session_uri end,
         bytes_sent = p_bytes_sent, youtube_id = coalesce(p_youtube_id, youtube_id), updated_at = now()
   where id = p_job;
end $$;

-- Ready only when YouTube says: processed, Unlisted, on the AQS channel. Anything else is refused,
-- and the R2 copy stays.
create function public.youtube_record_ready(p_job uuid, p_worker text, p_youtube_id text, p_channel_id text,
                                             p_privacy text, p_upload_status text, p_processing text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_job private.youtube_upload_jobs; v_channel text;
begin
  v_job := private.youtube_job_leased(p_job, p_worker);
  select channel_id into v_channel from private.youtube_connection where status = 'connected';
  if v_channel is null or p_channel_id is distinct from v_channel then
    raise exception 'AQS: the video is not on the AQS channel' using errcode = '22023';
  end if;
  if p_privacy is distinct from 'unlisted' then raise exception 'AQS: the video is not Unlisted' using errcode = '22023'; end if;
  if p_upload_status is distinct from 'processed' or p_processing is distinct from 'succeeded' then
    raise exception 'AQS: YouTube has not finished processing the video' using errcode = '22023';
  end if;
  if v_job.youtube_id is not null and v_job.youtube_id <> p_youtube_id then
    raise exception 'AQS: a different video was recorded for this job' using errcode = '22023';
  end if;
  update private.youtube_upload_jobs
     set state = 'ready', youtube_id = p_youtube_id, session_uri = null, bytes_sent = 0, last_error = null,
         lease_owner = null, lease_until = null, updated_at = now()
   where id = p_job;
end $$;

create function public.youtube_record_failure(p_job uuid, p_worker text, p_retryable boolean, p_reason text,
                                               p_retry_after_minutes integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_job private.youtube_upload_jobs;
begin
  v_job := private.youtube_job_leased(p_job, p_worker);
  update private.youtube_upload_jobs
     set attempts = attempts + 1,
         last_error = private.clean_upload_error(p_reason),
         state = case when p_retryable then state else 'failed' end,
         session_uri = case when p_retryable then session_uri else null end,
         next_attempt_at = now() + make_interval(mins => greatest(1, least(coalesce(p_retry_after_minutes, 1), 1440))),
         lease_owner = null, lease_until = null, updated_at = now()
   where id = p_job;
end $$;

-- The R2 copy may be deleted only after the job is ready (processed, Unlisted, AQS channel).
create function public.youtube_mark_r2_deleted(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_job private.youtube_upload_jobs;
begin
  select * into v_job from private.youtube_upload_jobs where id = p_job;
  if not found or v_job.state <> 'ready' then
    raise exception 'AQS: the temporary copy is kept until YouTube has processed the video' using errcode = '22023';
  end if;
  update public.video_submissions set r2_deleted_at = coalesce(r2_deleted_at, now()), updated_at = now()
   where id = v_job.submission_id;
end $$;

-- R2 cleanup for files that will never be uploaded. Never returns a file whose upload job exists and is
-- not ready (queued, uploading, processing or failed: a failed upload keeps its file for a retry).
--   ready      : uploaded and processed; the worker's own delete was missed
--   rejected   : AQS rejected the video, decided at least p_keep_days ago
--   withdrawn / superseded : replaced or withdrawn, at least p_keep_days ago
--   abandoned  : the upload never finished (still 'uploading') after p_abandon_hours
create function public.r2_cleanup_batch(p_limit integer default 50, p_keep_days integer default 7, p_abandon_hours integer default 24)
returns table (submission_id uuid, r2_key text, reason text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.r2_key,
         case when j.state = 'ready' then 'ready'
              when s.status = 'uploading' then 'abandoned'
              else s.status end
    from public.video_submissions s
    left join private.youtube_upload_jobs j on j.submission_id = s.id
   where s.storage_backend = 'r2' and s.r2_deleted_at is null
     and (j.id is null or j.state = 'ready')
     and (j.state = 'ready'
          or (s.status = 'rejected' and s.content_decided_at < now() - make_interval(days => p_keep_days))
          or (s.status in ('withdrawn', 'superseded') and s.updated_at < now() - make_interval(days => p_keep_days))
          or (s.status = 'uploading' and s.created_at < now() - make_interval(hours => p_abandon_hours)))
   order by s.updated_at
   limit greatest(1, least(p_limit, 500));
$$;

create function public.r2_mark_deleted(p_submission uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.r2_cleanup_batch(500) c where c.submission_id = p_submission) then
    raise exception 'AQS: this file is not due for deletion' using errcode = '22023';
  end if;
  update public.video_submissions set r2_deleted_at = now(), updated_at = now() where id = p_submission;
end $$;

revoke all on function public.youtube_claim_job(text, integer), public.youtube_save_progress(uuid, text, text, text, bigint, text),
  public.youtube_record_ready(uuid, text, text, text, text, text, text), public.youtube_record_failure(uuid, text, boolean, text, integer),
  public.youtube_mark_r2_deleted(uuid), public.r2_cleanup_batch(integer, integer, integer), public.r2_mark_deleted(uuid)
  from public, anon, authenticated;
grant execute on function public.youtube_claim_job(text, integer), public.youtube_save_progress(uuid, text, text, text, bigint, text),
  public.youtube_record_ready(uuid, text, text, text, text, text, text), public.youtube_record_failure(uuid, text, boolean, text, integer),
  public.youtube_mark_r2_deleted(uuid), public.r2_cleanup_batch(integer, integer, integer), public.r2_mark_deleted(uuid)
  to service_role;

-- 4b. Who may use which R2 file (called by the r2-upload Edge Function as the signed-in person) -------
-- The object key always comes from the database, never from the browser. A person who may not use the
-- submission gets the same answer whether or not it exists (no enumeration across organisations).
create function public.r2_upload_target(p_submission uuid)
returns table (r2_key text, bytes_total bigint, content_type text)
language plpgsql stable security definer set search_path = '' as $$
declare v public.video_submissions;
begin
  select * into v from public.video_submissions where id = p_submission;
  if not found or not authz.is_course_staff(v.course_id) or v.status <> 'uploading'
     or v.storage_backend <> 'r2' or v.r2_deleted_at is not null then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  return query select v.r2_key, v.size_bytes, v.content_type;
end $$;

-- AQS reviewers (Platform Admins) preview a submission under review; nobody else, no other state.
create function public.r2_preview_target(p_submission uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v public.video_submissions;
begin
  select * into v from public.video_submissions where id = p_submission;
  if not found or not authz.is_platform_admin()
     or v.status not in ('submitted', 'in_review', 'approved_for_publication')
     or v.storage_backend <> 'r2' or v.r2_deleted_at is not null then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  return v.r2_key;
end $$;
revoke all on function public.r2_upload_target(uuid), public.r2_preview_target(uuid) from public, anon;
grant execute on function public.r2_upload_target(uuid), public.r2_preview_target(uuid) to authenticated;

-- 5. Progress for people -------------------------------------------------------------------------
create function public.video_upload_status(p_course uuid)
returns table (submission_id uuid, lesson_id uuid, version integer, state text, percent integer, last_error text, youtube_id text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (authz.is_course_staff(p_course) or authz.is_course_org_admin(p_course) or authz.is_platform_admin()) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  return query
    select s.id, s.lesson_id, s.version,
           case when j.id is null then s.status else 'upload_' || j.state end,
           case when j.state = 'uploading' and s.size_bytes > 0 then least(99, (100 * j.bytes_sent / s.size_bytes)::integer)
                when j.state in ('processing', 'ready') then 100 else 0 end,
           j.last_error, j.youtube_id
      from public.video_submissions s
      left join private.youtube_upload_jobs j on j.submission_id = s.id
     where s.course_id = p_course
     order by s.lesson_id, s.version;
end $$;
revoke all on function public.video_upload_status(uuid) from public, anon;
grant execute on function public.video_upload_status(uuid) to authenticated;

-- 6. Requeue a failed upload (Platform Admins), only while the R2 copy exists ---------------------
create function public.retry_youtube_upload(p_submission uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not authz.is_platform_admin() then raise exception 'AQS: not permitted' using errcode = '42501'; end if;
  update private.youtube_upload_jobs j
     set state = 'queued', attempts = 0, next_attempt_at = now(), last_error = null, session_uri = null, bytes_sent = 0, updated_at = now()
    from public.video_submissions s
   where j.submission_id = p_submission and s.id = j.submission_id and j.state = 'failed' and s.r2_deleted_at is null;
  if not found then raise exception 'AQS: only a failed upload with its file still stored can be retried' using errcode = '22023'; end if;
end $$;
revoke all on function public.retry_youtube_upload(uuid) from public, anon;
grant execute on function public.retry_youtube_upload(uuid) to authenticated;
