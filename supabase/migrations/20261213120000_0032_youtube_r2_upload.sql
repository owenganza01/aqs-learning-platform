-- =============================================================================
-- 0032: automatic YouTube upload with Cloudflare R2 as temporary storage (staging first).
-- Approved for staging by the owner on 13 December 2026 ("I approve migration 0032 and completion of the
-- R2-to-YouTube integration for staging only"). Built from the reviewed draft of PR #66
-- (docs/proposals/0032, 7-8 December 2026). Production is out of scope.
-- File timestamp 20261213120000: later than 0033 (20261208120000, already on staging), so the hosted
-- migration history stays in order; the number 0032 is kept because it was reserved for this work.
--
-- Owner decisions (7 December 2026): one AQS-owned YouTube channel; every approved organisation video
-- is uploaded automatically as Unlisted; no client YouTube accounts; the submitted file lives in a
-- private R2 bucket only until YouTube confirms processing, and is kept when an upload fails.
-- Owner instruction (13 December 2026): delete the R2 source only after YouTube processing succeeded, the
-- video is Unlisted and it is on the AQS channel; keep it when processing fails.
--
-- What this migration adds:
--   1. video_submissions: storage_backend ('supabase' | 'r2'), r2_key, r2_uploaded_at, r2_deleted_at.
--   2. private.youtube_connection: the one AQS channel (Vault id of the refresh token, never the token),
--      and private.youtube_oauth_states for the connect flow (single use, 10 minutes, bound to the admin).
--   3. private.youtube_upload_jobs: one job per approved submission, worker leases, the resumable
--      session address (never readable by any client role), progress, result and errors.
--   4. Service-only functions for the youtube-upload worker and for R2 cleanup.
--   5. Submission through R2: begin_r2_video_submission, r2_mark_uploaded (service role, after the
--      Edge Function has completed the multipart upload and read the object size back from R2), and
--      finish_video_submission accepting a completed R2 upload.
--   6. decide_content_review('approved_for_publication') queues the YouTube upload of an R2 submission;
--      withdraw_video_submission stops a job that has not finished.
--   7. When YouTube confirms the video (processed, Unlisted, AQS channel), a technical check is recorded
--      for the submission. Gate 2 (D39) is unchanged: a Platform Admin who is not the submitter confirms
--      the publication with attach_verified_youtube, which attaches the video to its lesson.
--   8. Progress (video_upload_status), Platform Admin retry, connection status and disconnect.
-- Security: every new table is private or row-protected with no client grants; client functions check
-- the caller in the database; service functions are granted to service_role only. Secrets (R2 keys, the
-- YouTube client secret, the worker secret) live in Edge Function secrets; the YouTube refresh token lives
-- in Vault and is read only by the service-role worker.
-- Rollback: supabase/rollbacks/0032_youtube_r2_upload.rollback.sql. Tests:
-- supabase/tests/database/320_youtube_upload.test.sql and 321_youtube_r2_integration.test.sql.
-- =============================================================================

-- 1. Where each submitted file lives ------------------------------------------------------------
alter table public.video_submissions
  add column storage_backend text not null default 'supabase' check (storage_backend in ('supabase', 'r2')),
  add column r2_key text unique,
  add column r2_uploaded_at timestamptz,
  add column r2_deleted_at timestamptz,
  add constraint video_submissions_r2_key_shape check (
    r2_key is null or r2_key = 'videos/' || course_id::text || '/' || id::text || '/v' || version::text),
  add constraint video_submissions_r2_consistent check ((storage_backend = 'r2') = (r2_key is not null)),
  add constraint video_submissions_r2_deleted check (r2_deleted_at is null or r2_key is not null),
  add constraint video_submissions_r2_uploaded check (r2_uploaded_at is null or r2_key is not null),
  add constraint video_submissions_r2_submitted check (
    storage_backend <> 'r2' or status in ('uploading', 'withdrawn') or r2_uploaded_at is not null);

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
-- Invoker rights: called only from SECURITY DEFINER functions of this migration (which run as the owner).
create function private.youtube_enqueue(p_submission uuid) returns uuid
language plpgsql set search_path = '' as $$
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
     -- A withdrawn or superseded submission is never uploaded, and nothing is read from a deleted R2 copy.
     and exists (select 1 from public.video_submissions s
                  where s.id = j.submission_id and s.status in ('approved_for_publication', 'published')
                    and s.storage_backend = 'r2' and s.r2_deleted_at is null)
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
-- Invoker rights: called only from SECURITY DEFINER functions of this migration (which run as the owner).
create function private.youtube_job_leased(p_job uuid, p_worker text) returns private.youtube_upload_jobs
language plpgsql set search_path = '' as $$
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
  -- The worker's confirmation is recorded as the submission's technical check (found, AQS channel), so
  -- the gate 2 screen shows it. Gate 2 itself (a Platform Admin who is not the submitter) is unchanged.
  if exists (select 1 from public.video_submissions s join public.courses c on c.id = s.course_id
              where s.id = v_job.submission_id and s.status = 'approved_for_publication' and c.visibility = 'public') then
    perform public.record_youtube_check(v_job.submission_id, p_youtube_id, 'found',
      jsonb_build_object('channel_match', true, 'source', 'youtube-upload', 'privacy_status', p_privacy,
                         'upload_status', p_upload_status, 'processing_status', p_processing));
  end if;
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
     and (j.id is null or j.state = 'ready'
          -- a stopped upload of a withdrawn, superseded or rejected video: nobody can retry it
          or (j.state = 'failed' and s.status in ('withdrawn', 'superseded', 'rejected')))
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
revoke all on function public.r2_upload_target(uuid), public.r2_preview_target(uuid) from public, anon, service_role;
grant execute on function public.r2_upload_target(uuid), public.r2_preview_target(uuid) to authenticated;

-- 5. Progress for people -------------------------------------------------------------------------
create function public.video_upload_status(p_course uuid)
returns table (submission_id uuid, lesson_id uuid, version integer, state text, percent integer, last_error text, youtube_id text,
               storage_backend text)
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
           j.last_error, j.youtube_id, s.storage_backend
      from public.video_submissions s
      left join private.youtube_upload_jobs j on j.submission_id = s.id
     where s.course_id = p_course
     order by s.lesson_id, s.version;
end $$;
revoke all on function public.video_upload_status(uuid) from public, anon, service_role;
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
revoke all on function public.retry_youtube_upload(uuid) from public, anon, service_role;
grant execute on function public.retry_youtube_upload(uuid) to authenticated;

-- 7. The AQS YouTube channel connection ----------------------------------------------------------
-- A Platform Admin starts the Google consent flow (youtube-connect Edge Function). The state value is
-- single use, expires after 10 minutes and is bound to the admin who started it, so a callback cannot be
-- replayed or completed for somebody else. Only a hash of the state is stored.
create table private.youtube_oauth_states (
  state_hash  bytea primary key check (octet_length(state_hash) = 32),
  started_by  uuid not null references public.profiles (id) on delete restrict,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '10 minutes',
  used_at     timestamptz
);
alter table private.youtube_oauth_states enable row level security;
revoke all on table private.youtube_oauth_states from public, anon, authenticated, service_role;

create function public.youtube_connect_begin(p_state_hash bytea) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_platform_admin();
begin
  if p_state_hash is null or octet_length(p_state_hash) <> 32 then
    raise exception 'AQS: invalid connection request' using errcode = '22023';
  end if;
  delete from private.youtube_oauth_states where expires_at < now() - interval '1 day';
  insert into private.youtube_oauth_states (state_hash, started_by) values (p_state_hash, v_uid);
  perform private.org_audit('youtube.connect_start', null, null, '{}'::jsonb);
end $$;

-- Called by the youtube-connect Edge Function (service role) after Google returned a refresh token and the
-- channel was read with it. p_expected_channel is the YOUTUBE_CHANNEL_ID secret: only that channel connects.
create function public.youtube_connect_complete(p_state_hash bytea, p_channel_id text, p_channel_title text,
                                                p_refresh_token text, p_expected_channel text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_state private.youtube_oauth_states;
  v_conn  private.youtube_connection;
  v_vault uuid;
begin
  select * into v_state from private.youtube_oauth_states where state_hash = p_state_hash for update;
  if not found or v_state.used_at is not null or v_state.expires_at < now() then
    raise exception 'AQS: this connection request has expired; start again' using errcode = '22023';
  end if;
  update private.youtube_oauth_states set used_at = now() where state_hash = p_state_hash;
  if not private.person_is_platform_admin(v_state.started_by) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  if coalesce(p_channel_id, '') !~ '^UC[A-Za-z0-9_-]{22}$' then
    raise exception 'AQS: Google did not return a YouTube channel' using errcode = '22023';
  end if;
  if p_expected_channel is null or p_channel_id <> p_expected_channel then
    raise exception 'AQS: this is not the AQS YouTube channel; sign in with the account that owns it' using errcode = '22023';
  end if;
  if coalesce(char_length(p_refresh_token), 0) not between 10 and 2048 then
    raise exception 'AQS: Google did not return a lasting permission; remove AQS from the account''s connected apps and connect again'
      using errcode = '22023';
  end if;
  select * into v_conn from private.youtube_connection for update;
  if v_conn.refresh_token_vault_id is not null
     and exists (select 1 from vault.secrets v where v.id = v_conn.refresh_token_vault_id) then
    perform vault.update_secret(v_conn.refresh_token_vault_id, p_refresh_token);
    v_vault := v_conn.refresh_token_vault_id;
  else
    v_vault := vault.create_secret(p_refresh_token, 'aqs_youtube_refresh_token_' || replace(gen_random_uuid()::text, '-', ''),
                                   'AQS YouTube channel refresh token (0032). Read only by the youtube-upload worker.');
  end if;
  insert into private.youtube_connection (id, channel_id, channel_title, refresh_token_vault_id, status, connected_by, connected_at, last_error)
  values (true, p_channel_id, left(btrim(coalesce(p_channel_title, '')), 200), v_vault, 'connected', v_state.started_by, now(), null)
  on conflict (id) do update
    set channel_id = excluded.channel_id, channel_title = excluded.channel_title,
        refresh_token_vault_id = excluded.refresh_token_vault_id, status = 'connected',
        connected_by = excluded.connected_by, connected_at = now(), last_error = null;
  perform private.org_audit_as(v_state.started_by, 'youtube.connect', null, null,
    jsonb_build_object('channel_id', p_channel_id));
  return p_channel_id;
end $$;

create function public.youtube_connection_status()
returns table (status text, channel_id text, channel_title text, connected_at timestamptz, connected_by_name text, last_error text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  return query
    select coalesce(c.status, 'disconnected'), c.channel_id, c.channel_title, c.connected_at, p.full_name, c.last_error
      from (select 1) one
      left join private.youtube_connection c on true
      left join public.profiles p on p.id = c.connected_by;
end $$;

create function public.youtube_disconnect() returns void
language plpgsql security definer set search_path = '' as $$
declare v_vault uuid;
begin
  perform private.require_platform_admin();
  select refresh_token_vault_id into v_vault from private.youtube_connection for update;
  update private.youtube_connection
     set status = 'disconnected', refresh_token_vault_id = null, last_error = null;
  if v_vault is not null then
    perform vault.update_secret(v_vault, 'revoked');   -- the token is overwritten; the row stays for the audit trail
  end if;
  perform private.org_audit('youtube.disconnect', null, null, '{}'::jsonb);
end $$;

-- The worker's view of the connection: the channel and its refresh token. Service role only.
create function public.youtube_worker_connection()
returns table (channel_id text, refresh_token text)
language sql stable security definer set search_path = '' as $$
  select c.channel_id, v.decrypted_secret
    from private.youtube_connection c
    join vault.decrypted_secrets v on v.id = c.refresh_token_vault_id
   where c.status = 'connected';
$$;

-- Google refused the refresh token (revoked or expired): uploads pause until a Platform Admin reconnects.
create function public.youtube_connection_broken(p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update private.youtube_connection
     set status = 'broken', last_error = private.clean_upload_error(coalesce(p_reason, 'Google refused the channel permission'))
   where status = 'connected';
end $$;

-- 8. Submitting a video through R2 ------------------------------------------------------------------
-- Same checks as begin_video_submission (it is called first and does them all), then the new submission
-- is stored in R2 instead of Supabase Storage: no Storage upload path is issued and the object key is
-- videos/<course>/<submission>/v<version>, built here, never from a browser value.
create function public.begin_r2_video_submission(p_lesson uuid, p_file_name text, p_content_type text, p_size_bytes bigint,
                                                 p_spoken_language text, p_caption_source text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_path text;
  v_s    public.video_submissions;
begin
  v_path := public.begin_video_submission(p_lesson, p_file_name, p_content_type, p_size_bytes, p_spoken_language, p_caption_source);
  select * into v_s from public.video_submissions s where s.object_path = v_path for update;
  delete from private.pending_uploads u where u.bucket_id = 'course-video' and u.object_name = v_path;
  update public.video_submissions
     set storage_backend = 'r2',
         r2_key = 'videos/' || v_s.course_id::text || '/' || v_s.id::text || '/v' || v_s.version::text,
         updated_at = now()
   where id = v_s.id;
  return v_s.id;
end $$;

-- Called by the r2-upload Edge Function (service role) after it completed the multipart upload and read
-- the object's size back from R2. The size must be the size declared when the upload began.
create function public.r2_mark_uploaded(p_submission uuid, p_size_bytes bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_s public.video_submissions;
begin
  select * into v_s from public.video_submissions where id = p_submission for update;
  if not found or v_s.storage_backend <> 'r2' or v_s.status <> 'uploading' then
    raise exception 'AQS: this submission is not being uploaded' using errcode = '22023';
  end if;
  if p_size_bytes is null or p_size_bytes <> v_s.size_bytes then
    raise exception 'AQS: the stored file is not the size that was declared; upload it again' using errcode = '22023';
  end if;
  update public.video_submissions set r2_uploaded_at = coalesce(r2_uploaded_at, now()), updated_at = now()
   where id = p_submission;
end $$;

-- The 0019 body with one change: an R2 submission needs its completed upload (r2_uploaded_at, recorded by
-- the Edge Function after R2 confirmed the object and its size) instead of a Storage object.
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
  if v_s.storage_backend = 'r2' then
    if v_s.r2_uploaded_at is null then
      raise exception 'AQS: the video file did not arrive; upload it again' using errcode = '22023';
    end if;
  elsif not private.storage_object_exists('course-video', v_s.object_path) then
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
  if v_s.storage_backend <> 'r2' then
    select (o.metadata ->> 'size')::bigint into v_size
      from storage.objects o where o.bucket_id = 'course-video' and o.name = v_s.object_path;
  end if;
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

-- The 0019 body plus one step: approving an R2 submission queues its automatic YouTube upload.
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
  v_job    uuid;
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
  if p_decision = 'approved_for_publication' and v_s.storage_backend = 'r2' then
    v_job := private.youtube_enqueue(p_submission);
    perform private.course_audit('video.youtube_queued', v_course,
      jsonb_build_object('submission_id', p_submission, 'job_id', v_job));
  end if;
end;
$$;

-- The 0019 body plus one step: an upload job that has not finished stops (state failed, reason withdrawn).
-- Its R2 file is then due for cleanup after the keep period (r2_cleanup_batch). A video YouTube already
-- holds stays Unlisted on the AQS channel and is never attached.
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
  update private.youtube_upload_jobs
     set state = 'failed', session_uri = null, last_error = 'Withdrawn by the course team',
         lease_owner = null, lease_until = null, updated_at = now()
   where submission_id = p_submission and state in ('queued', 'uploading', 'processing');
  delete from private.pending_uploads u
   where u.bucket_id = 'course-video' and u.object_name in (v_s.object_path, coalesce(v_s.caption_path, ''));
  perform private.course_audit('video.withdraw', v_course,
    jsonb_build_object('submission_id', p_submission, 'lesson_id', v_s.lesson_id, 'version', v_s.version));
end;
$$;

-- Platform Admins may run the R2 connectivity self-test of the r2-upload Edge Function.
create function public.r2_selftest_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select authz.is_platform_admin();
$$;

-- 9. Privileges for sections 7 and 8 ------------------------------------------------------------------
revoke all on function public.youtube_connect_begin(bytea), public.youtube_connection_status(), public.youtube_disconnect(),
  public.begin_r2_video_submission(uuid, text, text, bigint, text, text), public.r2_selftest_allowed()
  from public, anon, service_role;
grant execute on function public.youtube_connect_begin(bytea), public.youtube_connection_status(), public.youtube_disconnect(),
  public.begin_r2_video_submission(uuid, text, text, bigint, text, text), public.r2_selftest_allowed()
  to authenticated;
revoke all on function public.youtube_connect_complete(bytea, text, text, text, text), public.youtube_worker_connection(),
  public.youtube_connection_broken(text), public.r2_mark_uploaded(uuid, bigint)
  from public, anon, authenticated;
grant execute on function public.youtube_connect_complete(bytea, text, text, text, text), public.youtube_worker_connection(),
  public.youtube_connection_broken(text), public.r2_mark_uploaded(uuid, bigint)
  to service_role;
revoke all on function private.clean_upload_error(text) from public, anon, authenticated, service_role;
