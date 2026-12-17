-- Rollback of 0035: restores 0020's record_youtube_check (a signed-in Platform Admin writes the check with their
-- own session) and 0019's blocking rule (only channel_match = false is refused). Reopens AQS-SEC-04.
-- No data change: checks recorded under 0035 keep their rows and actor.
begin;

drop function public.record_youtube_check(uuid, uuid, text, text, jsonb);
drop function public.youtube_check_target(uuid);

create function public.record_youtube_check(p_submission uuid, p_youtube_id text, p_outcome text, p_details jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_active_user();
  v_s       public.video_submissions;
  v_course  public.courses;
  v_details jsonb := coalesce(p_details, '{}'::jsonb);
  v_match   boolean;
  v_id      uuid;
begin
  -- 0020 (Q-1): the check is a person's review step, so only a Platform Admin can record one.
  if not authz.is_platform_admin() then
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
  values (p_submission, p_youtube_id, p_outcome, v_match, v_details, v_uid)
  returning id into v_id;
  update public.video_submissions
     set technical_check = jsonb_build_object('check_id', v_id, 'youtube_id', p_youtube_id, 'outcome', p_outcome,
                                              'channel_match', v_match, 'checked_at', now(), 'details', v_details),
         updated_at = now()
   where id = p_submission;
  perform private.course_audit('video.check', v_course,
    jsonb_build_object('submission_id', p_submission, 'lesson_id', v_s.lesson_id, 'youtube_id', p_youtube_id,
                       'outcome', p_outcome, 'channel_match', v_match));
  return v_id;
end;
$$;

revoke execute on function public.record_youtube_check(uuid, text, text, jsonb)
  from public, anon, service_role;
grant execute on function public.record_youtube_check(uuid, text, text, jsonb) to authenticated;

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
    if v_check.channel_match is false then
      raise exception 'AQS: the technical check reports a different channel; only AQS channel videos can be attached' using errcode = '22023';
    end if;
  end if;
end;
$$;

commit;
