-- =============================================================================
-- 0035: the gate 2 YouTube check can only come from the youtube-verify lookup (AQS-SEC-04).
--
-- Why (security audit, 16 December 2026, finding AQS-SEC-04, Low): from 0020 a signed-in Platform Admin
-- wrote the check through public.record_youtube_check with their own session. That function accepted any
-- outcome from the caller, so a Platform Admin (or anyone holding a Platform Admin's session) could
-- record "found" for a video on another channel without any lookup. In blocking mode
-- private.require_youtube_check refused only channel_match = false, so a record without channel_match
-- also let a video through.
--
-- What changes:
--   1. public.youtube_check_target(submission): a signed-in Platform Admin asks to check a submission;
--      the database confirms who they are and that the submission is waiting for publication, and
--      returns their id. It records nothing.
--   2. public.record_youtube_check now takes the acting person (p_actor) and is service_role only:
--      youtube-verify calls it with the secret key after its own lookup, passing the id from step 1.
--      The database re-checks that p_actor is an active Platform Admin. The record and the audit row
--      still name that person (0020's purpose is kept). Same pattern as record_domain_verification (0022).
--      The 0020 signature (uuid, text, text, jsonb) is dropped, so no session can write a check directly.
--   3. In blocking mode, attach needs channel_match = true: a check without a channel comparison no
--      longer counts (advisory mode is unchanged).
--
-- Unchanged: the lookup is a technical signal, never proof (D39); the 10-minute freshness rule; the
-- two-person rule (submitter <> verifier) in attach_verified_youtube; the R2 -> YouTube worker path (0032),
-- which never used this check. No migration 0001-0034 is edited.
-- Sandbox tests: supabase/tests/database/087_video_review.test.sql (sections 80-103, 204-215),
-- 900_api_exposure.test.sql. Rollback: supabase/rollbacks/0035_youtube_check_integrity.rollback.sql.
-- =============================================================================

-- 1. Who is asking, and may they check this submission? -------------------------------------------
create function public.youtube_check_target(p_submission uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_active_user();
  v_status text;
  v_vis    text;
begin
  if not authz.is_platform_admin() then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  select s.status, c.visibility into v_status, v_vis
    from public.video_submissions s join public.courses c on c.id = s.course_id
   where s.id = p_submission;
  if v_status is null or v_vis <> 'public' or v_status not in ('approved_for_publication', 'published') then
    raise exception 'AQS: unknown submission, or not waiting for publication' using errcode = '22023';
  end if;
  return v_uid;
end;
$$;

comment on function public.youtube_check_target(uuid) is
  '0035 (AQS-SEC-04): a signed-in Platform Admin asks youtube-verify to check a submission; returns their id. Records nothing.';

revoke execute on function public.youtube_check_target(uuid) from public, anon, service_role;
grant execute on function public.youtube_check_target(uuid) to authenticated;

-- 2. The check is written only by youtube-verify (secret key), naming the person who asked -------
drop function public.record_youtube_check(uuid, text, text, jsonb);

create function public.record_youtube_check(p_submission uuid, p_actor uuid, p_youtube_id text, p_outcome text, p_details jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s       public.video_submissions;
  v_course  public.courses;
  v_details jsonb := coalesce(p_details, '{}'::jsonb);
  v_match   boolean;
  v_id      uuid;
begin
  if p_actor is null or not private.person_is_platform_admin(p_actor) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  select * into v_s from public.video_submissions s where s.id = p_submission for update;
  select * into v_course from public.courses c where c.id = v_s.course_id;
  if v_s.id is null or v_course.visibility <> 'public'
     or v_s.status not in ('approved_for_publication', 'published') then
    raise exception 'AQS: unknown submission, or not waiting for publication' using errcode = '22023';
  end if;
  if coalesce(p_youtube_id, '') !~ '^[A-Za-z0-9_-]{11}$' then
    raise exception 'AQS: enter the 11-character YouTube video ID' using errcode = '22023';
  end if;
  if p_outcome is null or p_outcome not in ('found', 'not_found', 'not_embeddable', 'error') then
    raise exception 'AQS: unknown check outcome' using errcode = '22023';
  end if;
  if jsonb_typeof(v_details) <> 'object' or octet_length(v_details::text) > 8192
     or coalesce(jsonb_typeof(v_details -> 'channel_match'), 'null') not in ('boolean', 'null') then
    raise exception 'AQS: invalid check details' using errcode = '22023';
  end if;
  v_match := (v_details ->> 'channel_match')::boolean;
  insert into private.youtube_checks (submission_id, youtube_id, outcome, channel_match, details, checked_by)
  values (p_submission, p_youtube_id, p_outcome, v_match, v_details, p_actor)
  returning id into v_id;
  update public.video_submissions
     set technical_check = jsonb_build_object('check_id', v_id, 'youtube_id', p_youtube_id, 'outcome', p_outcome,
                                              'channel_match', v_match, 'checked_at', now(), 'details', v_details),
         updated_at = now()
   where id = p_submission;
  perform private.org_audit_as(p_actor, 'video.check', v_course.org_id, null,
    jsonb_build_object('course_id', v_course.id, 'submission_id', p_submission, 'lesson_id', v_s.lesson_id,
                       'youtube_id', p_youtube_id, 'outcome', p_outcome, 'channel_match', v_match));
  return v_id;
end;
$$;

comment on function public.record_youtube_check(uuid, uuid, text, text, jsonb) is
  '0035 (AQS-SEC-04): service_role only (youtube-verify, after its own oEmbed lookup). p_actor must be an active Platform Admin (from youtube_check_target). Audited as that person.';

revoke execute on function public.record_youtube_check(uuid, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_youtube_check(uuid, uuid, text, text, jsonb) to service_role;

-- 3. Blocking mode needs a positive channel comparison ---------------------------------------------
create or replace function private.require_youtube_check(p_submission uuid, p_youtube_id text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_check private.youtube_checks;
  v_mode  text := (select lookup_mode from private.video_settings);
begin
  select * into v_check from private.youtube_checks k
   where k.submission_id = p_submission and k.youtube_id = p_youtube_id
     and k.checked_at > now() - interval '10 minutes'
   order by k.seq desc limit 1;
  if not found then
    raise exception 'AQS: run the technical check for this video first (it must be less than 10 minutes old)' using errcode = '22023';
  end if;
  if v_mode = 'blocking' then
    if v_check.outcome <> 'found' then
      raise exception 'AQS: the technical check blocks this video (%); fix it in YouTube Studio and check again', v_check.outcome
        using errcode = '22023';
    end if;
    if v_check.channel_match is distinct from true then
      raise exception 'AQS: the technical check reports a different channel; only AQS channel videos can be attached' using errcode = '22023';
    end if;
  end if;
end;
$$;
