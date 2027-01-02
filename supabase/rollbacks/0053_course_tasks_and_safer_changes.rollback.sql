-- Rollback of 0053: removes public.course_tasks and public.my_organization_names, and restores the functions of 0007, 0009a,
-- 0026 and 0047 with their signatures, rights and comments. Undo the app first: its lesson and course page saves need 0053.
-- No data change. What was saved, corrected or removed meanwhile stays as it is.
begin;

drop function if exists public.course_tasks(uuid);
drop function if exists public.my_organization_names();

-- 84
create or replace function public.update_course_details(
  p_course            uuid,
  p_title             text,
  p_summary           text,
  p_visibility        public.course_visibility,
  p_enrollment_policy public.enrollment_policy
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_active_user();
  v_course public.courses := private.lock_course_for_edit(p_course);
begin
  update public.courses
     set title = btrim(p_title), summary = coalesce(p_summary, ''),
         visibility = p_visibility, enrollment_policy = p_enrollment_policy, updated_at = now()
   where id = p_course;
  perform private.course_audit('course.update_details', v_course,
    jsonb_build_object('visibility', p_visibility, 'enrollment_policy', p_enrollment_policy));
end;
$$;

drop function if exists public.rename_lesson(uuid, text, text);
create or replace function public.rename_lesson(p_lesson uuid, p_title text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_active_user();
  v_course uuid;
begin
  select course_id into v_course from public.lessons where id = p_lesson;
  perform private.lock_course_for_edit(v_course);
  update public.lessons set title = btrim(p_title), updated_at = now() where id = p_lesson;
end;
$$;

drop function if exists public.set_lesson_body(uuid, text, text);
create or replace function public.set_lesson_body(p_lesson uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_active_user();
  v_lesson public.lessons;
begin
  select * into v_lesson from public.lessons where id = p_lesson;
  perform private.lock_course_for_edit(v_lesson.course_id);
  if v_lesson.type = 'quiz' then
    raise exception 'AQS: quiz lessons have no text body' using errcode = '22023';
  end if;
  insert into public.lesson_contents (lesson_id, course_id, body, updated_by)
  values (p_lesson, v_lesson.course_id, coalesce(p_body, ''), v_uid)
  on conflict (lesson_id) do update set body = excluded.body, updated_by = excluded.updated_by, updated_at = now();
end;
$$;

revoke execute on function public.rename_lesson(uuid, text), public.set_lesson_body(uuid, text) from public, anon, service_role;
grant execute on function public.rename_lesson(uuid, text), public.set_lesson_body(uuid, text) to authenticated;

-- 76
create or replace function public.propose_course_correction(
  p_target public.correction_target, p_target_id uuid, p_new_text text,
  p_reason public.correction_reason, p_attest boolean, p_note text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_active_user();
  v_ref    record;
  v_course public.courses;
  v_id     uuid;
  v_new    text := p_new_text;
begin
  select * into v_ref from private.correction_target_text(p_target, p_target_id);
  if v_ref.course_id is null then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  v_course := private.lock_published_course(v_ref.course_id);
  if not (authz.is_course_staff(v_course.id) or private.caller_is_correction_approver(v_course)) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  if not coalesce(p_attest, false) then
    raise exception 'AQS: confirm that the correction does not change the meaning (P4)' using errcode = '22023';
  end if;
  if p_reason is null then
    raise exception 'AQS: a reason code is required (P4)' using errcode = '22023';
  end if;
  if p_target in ('course_title', 'module_title', 'lesson_title', 'quiz_question_prompt', 'quiz_option_label') then
    v_new := btrim(coalesce(v_new, ''));
  end if;
  if v_new is null or v_new is not distinct from v_ref.current_text then
    raise exception 'AQS: the corrected text must differ from the current text' using errcode = '22023';
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then
    raise exception 'AQS: the note can be at most 1000 characters' using errcode = '22023';
  end if;
  if exists (select 1 from private.course_corrections where target = p_target and target_id = p_target_id and status = 'pending') then
    raise exception 'AQS: a correction of this text is already waiting for approval';
  end if;
  insert into private.course_corrections (course_id, org_id, target, target_id, old_text, new_text, reason, attested, note, proposed_by)
  values (v_course.id, v_course.org_id, p_target, p_target_id, v_ref.current_text, v_new, p_reason, true, coalesce(p_note, ''), v_uid)
  returning id into v_id;
  perform private.course_audit('course.correction_propose', v_course,
    jsonb_build_object('correction_id', v_id, 'target', p_target, 'reason', p_reason));
  return v_id;
end;
$$;

-- 75
create or replace function public.course_last_decline(p_course uuid)
returns table (reason text, declined_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select last.detail ->> 'reason', last.occurred_at
    from public.courses c
    cross join lateral (
      select a.action, a.detail, a.occurred_at
        from private.organization_audit a
       where a.action in ('course.publication_request', 'course.publication_decline')
         and a.detail ->> 'course_id' = c.id::text
       order by a.id desc
       limit 1) last
   where c.id = p_course
     and c.status = 'draft'
     and c.publication_requested_at is null
     and last.action = 'course.publication_decline'
     and (authz.is_course_staff(c.id)
          or authz.is_course_org_admin(c.id)
          or (c.owner_type = 'platform' and authz.is_platform_admin()));
$$;

comment on function public.course_last_decline(uuid) is
  '0047: why the latest publication request of a draft was declined, until it is proposed again. For active course staff and the admins of the course''s owner; other callers and unknown ids get no row.';

-- 63
create or replace function public.remove_course_staff(p_course uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_active_user();
  v_course public.courses;
begin
  select * into v_course from public.courses where id = p_course for update;
  if not found
     or not ((v_course.owner_type = 'organization' and authz.is_course_org_admin(p_course))
             or (v_course.owner_type = 'platform' and authz.is_platform_admin())) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  delete from public.course_staff where course_id = p_course and user_id = p_user;
  if found then
    perform private.course_audit('course.staff_remove', v_course, jsonb_build_object('user_id', p_user));
  end if;
end;
$$;

-- 73
drop function public.my_certificates();
create function public.my_certificates()
returns table (
  id                uuid,
  code              text,
  course_id         uuid,
  course_title      text,
  organization_name text,
  completed_at      timestamptz,
  status            text,
  generated_at      timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_active_user();
begin
  return query
    select c.id, c.code, c.course_id, c.course_title, c.organization_name, c.completed_at,
           -- A failure the generator may still retry is shown as "pending" to the learner.
           case when c.status = 'failed' and c.attempts < 5 then 'pending' else c.status end,
           c.generated_at
      from public.certificates c
     where c.user_id = v_uid
     order by c.completed_at desc, c.id;
end;
$$;

revoke execute on function public.my_certificates() from public, anon, authenticated, service_role;
grant execute on function public.my_certificates() to authenticated;

notify pgrst, 'reload schema';

commit;
