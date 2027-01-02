-- =============================================================================
-- 0053: safer changes to a course, what waits for a person, and own names (issues 44, 61, 63, 73 to 76, 84, 86 and 97;
-- decision D51).
--
-- What it changes:
--   * rename_lesson and set_lesson_body (84): an optional third argument names the title or text the person had opened. If
--     someone saved another one since, the save is refused (PT409, which the API answers as 409). Without it, as before.
--   * update_course_details (84): an argument left out (null) keeps what is stored.
--   * propose_course_correction (76): never empties a text, and keeps to the limits of the text it changes. Undoing an
--     approved correction and corrections that already wait are not affected.
--   * course_last_decline (75): the reason comes back when a new proposal is withdrawn.
--   * remove_course_staff (63): a published course keeps at least one person, and an archived course has no staff changes.
--   * my_certificates (73): also the name the certificate was given with.
-- What it adds:
--   * public.course_tasks(org): for each course of an organization, or of AQS (null), what waits for the caller: approval,
--     a declined draft, captions to check, corrections to decide. Counts and times only. Anyone without a right gets no row.
--   * public.my_organization_names(): the names of the caller's own organizations, whatever the state of either.
-- What does not change: who may do what, existing tables, data and row rules.
-- Apply it before the app that uses it, and undo in the opposite order.
-- Rollback: supabase/rollbacks/0053_course_tasks_and_safer_changes.rollback.sql
-- =============================================================================

-- 84. Changes from a second tab -------------------------------------------------------------------------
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
     set title = coalesce(btrim(p_title), title), summary = coalesce(p_summary, summary),
         visibility = coalesce(p_visibility, visibility), enrollment_policy = coalesce(p_enrollment_policy, enrollment_policy), updated_at = now()
   where id = p_course;
  perform private.course_audit('course.update_details', v_course,
    jsonb_build_object('visibility', coalesce(p_visibility, v_course.visibility),
                       'enrollment_policy', coalesce(p_enrollment_policy, v_course.enrollment_policy)));
end;
$$;

-- Replaced, not added beside the old ones: the API could not choose between two versions.
drop function public.rename_lesson(uuid, text);
create function public.rename_lesson(p_lesson uuid, p_title text, p_expected text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_active_user();
  v_course uuid;
  v_title  text;
begin
  select course_id into v_course from public.lessons where id = p_lesson;
  perform private.lock_course_for_edit(v_course);
  select title into v_title from public.lessons where id = p_lesson;
  if p_expected is not null and v_title is distinct from btrim(p_expected) and v_title is distinct from btrim(p_title) then
    raise exception 'AQS: this lesson has a newer version, so your changes are not saved yet' using errcode = 'PT409';
  end if;
  update public.lessons set title = btrim(p_title), updated_at = now() where id = p_lesson;
end;
$$;
comment on function public.rename_lesson(uuid, text, text) is
  '0053: renames a lesson of an editable draft; course staff only. With p_expected, refused (PT409) if the stored title is neither that nor the new one.';

drop function public.set_lesson_body(uuid, text);
create function public.set_lesson_body(p_lesson uuid, p_body text, p_expected text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_active_user();
  v_lesson public.lessons;
  v_body   text;
begin
  select * into v_lesson from public.lessons where id = p_lesson;
  perform private.lock_course_for_edit(v_lesson.course_id);
  if v_lesson.type = 'quiz' then
    raise exception 'AQS: quiz lessons have no text body' using errcode = '22023';
  end if;
  v_body := coalesce((select body from public.lesson_contents where lesson_id = p_lesson), '');
  if p_expected is not null and v_body <> p_expected and v_body <> coalesce(p_body, '') then
    raise exception 'AQS: this lesson has a newer version, so your changes are not saved yet' using errcode = 'PT409';
  end if;
  insert into public.lesson_contents (lesson_id, course_id, body, updated_by)
  values (p_lesson, v_lesson.course_id, coalesce(p_body, ''), v_uid)
  on conflict (lesson_id) do update set body = excluded.body, updated_by = excluded.updated_by, updated_at = now();
end;
$$;
comment on function public.set_lesson_body(uuid, text, text) is
  '0053: saves the text of a lesson of an editable draft; course staff only. With p_expected, refused (PT409) if the stored text is neither that nor the new one.';

revoke execute on function public.rename_lesson(uuid, text, text), public.set_lesson_body(uuid, text, text) from public, anon, service_role;
grant execute on function public.rename_lesson(uuid, text, text), public.set_lesson_body(uuid, text, text) to authenticated;

-- 76. Corrections -------------------------------------------------------------------------------------------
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
  v_min    integer := case when p_target = 'course_title' then 2 else 1 end;
  v_max    integer := case p_target when 'course_summary' then 2000 when 'lesson_body' then 200000 when 'quiz_question_prompt' then 2000
                                    when 'quiz_option_label' then 500 when 'question_explanation' then 5000 else 200 end;
  v_seen   integer;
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
  -- 0053: a correction never empties a text (P4), and keeps to the limits of the text it changes.
  -- Only characters that show something count. The others are named one by one: what \s covers depends on the server.
  v_seen := char_length(regexp_replace(v_new, '[\u0001-\u0020\u007F-\u00A0\u00AD\u034F\u061C\u115F\u1160\u1680\u17B4\u17B5\u180B-\u180F\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFE00-\uFE0F\uFEFF\uFFA0]', '', 'g'));
  if v_seen = 0 then
    raise exception 'AQS: write the corrected text; a correction cannot leave it empty' using errcode = '22023';
  end if;
  if v_seen < v_min or char_length(v_new) > v_max then
    raise exception 'AQS: the corrected text needs % to % characters', v_min, to_char(v_max, 'FM999,999') using errcode = '22023';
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

-- 75. Why a draft was declined --------------------------------------------------------------------------------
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
      select a.detail, a.occurred_at
        from private.organization_audit a
       where a.action = 'course.publication_decline'
         and a.detail ->> 'course_id' = c.id::text
       order by a.id desc
       limit 1) last
   where c.id = p_course
     and c.status = 'draft'
     and c.publication_requested_at is null
     and (authz.is_course_staff(c.id)
          or authz.is_course_org_admin(c.id)
          or (c.owner_type = 'platform' and authz.is_platform_admin()));
$$;

comment on function public.course_last_decline(uuid) is
  '0047, 0053: why a draft was last declined, while it is not proposed again. For active course staff and the admins of the course''s owner; other callers and unknown ids get no row.';

-- 63. Course staff ---------------------------------------------------------------------------------------------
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
  if v_course.status = 'archived' then
    raise exception 'AQS: an archived course has no staff changes';
  end if;
  -- 0053: only people who may still be course staff count as the other person (Q-07-1, P3). A draft may lose its last one (Q-07-14).
  if v_course.status = 'published'
     and exists (select 1 from public.course_staff where course_id = p_course and user_id = p_user)
     and not exists (select 1 from public.course_staff s
                      where s.course_id = p_course and s.user_id <> p_user and private.person_may_be_course_staff(s.user_id, p_course)) then
    raise exception 'AQS: add someone else first; a published course needs course staff';
  end if;
  delete from public.course_staff where course_id = p_course and user_id = p_user;
  if found then
    perform private.course_audit('course.staff_remove', v_course, jsonb_build_object('user_id', p_user));
  end if;
end;
$$;

-- 73. Own certificates: the name last, so an app that does not know it is not disturbed ---------------------------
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
  generated_at      timestamptz,
  participant_name  text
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
           c.generated_at, c.participant_name
      from public.certificates c
     where c.user_id = v_uid
     order by c.completed_at desc, c.id;
end;
$$;

revoke execute on function public.my_certificates() from public, anon, authenticated, service_role;
grant execute on function public.my_certificates() to authenticated;

-- 44, 61, 74 and 86. What waits for the caller -----------------------------------------------------------------------
create function public.course_tasks(p_org uuid)
returns table (course_id uuid, course_title text, to_approve boolean, declined_at timestamptz,
               captions_to_check integer, corrections_to_decide integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_active_user();
  -- The admin of these courses: a Platform Admin for AQS courses, otherwise an Organization Admin of that organization.
  v_admin boolean := case when p_org is null then authz.is_platform_admin()
                          else authz.has_org_role(p_org, array['org_admin']::public.org_role[]) end;
begin
  return query
    select c.id, c.title, t.to_approve, t.declined_at, t.captions, t.corrections
      from public.courses c
      cross join lateral (
        select v_admin and c.status = 'draft' and c.publication_requested_at is not null
                 and c.publication_requested_by is distinct from v_uid as to_approve,   -- P22
               case when c.status = 'draft' and c.publication_requested_at is null
                    then (select d.declined_at from public.course_last_decline(c.id) d) end as declined_at,
               -- lesson_caption_status refuses people without access, so it is only asked for the organization's admin.
               case when v_admin and c.owner_type = 'organization' and c.status = 'draft' and c.visibility = 'organization'
                         and c.publication_requested_at is null
                    then (select count(*)::integer
                            from public.lesson_caption_status(c.id) s
                            join public.lesson_contents b on b.lesson_id = s.lesson_id
                           where b.video_path is not null and s.confirmed is not true)
                    else 0 end as captions,
               case when v_admin and c.status = 'published' and c.org_is_active
                    then (select count(*)::integer
                            from private.course_corrections k
                           where k.course_id = c.id and k.status = 'pending' and k.proposed_by <> v_uid)   -- G4
                    else 0 end as corrections
         -- "offset 0" keeps this apart, so each part is worked out once, and only after the rights below are checked. The staff
         -- condition below is what keeps the time taken from telling an outsider that an organization exists.
        offset 0) t
     where c.org_id is not distinct from p_org
       and (v_admin or c.id in (select s.course_id from public.course_staff s where s.user_id = v_uid))
       and (t.to_approve or t.declined_at is not null or t.captions > 0 or t.corrections > 0)
     order by c.title, c.id;
end;
$$;
comment on function public.course_tasks(uuid) is
  '0053: for each course of an organization (null: AQS courses), what waits for the caller: approval, a declined draft, captions to check, corrections to decide. Admins of the owner; course staff see declined drafts only. Anyone else gets no row.';
revoke execute on function public.course_tasks(uuid) from public, anon, service_role;
grant execute on function public.course_tasks(uuid) to authenticated;

-- 97. The names of one's own organizations ---------------------------------------------------------------------------
create function public.my_organization_names()
returns table (org_id uuid, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_active_user();
begin
  return query
    select o.id, o.name
      from public.organization_memberships m
      join public.organizations o on o.id = m.org_id
     where m.user_id = v_uid
     order by o.name, o.id;
end;
$$;
comment on function public.my_organization_names() is
  '0053: the ID and name of the caller''s own organizations, whatever the state of the membership or the organization (D51). Own memberships only.';
revoke execute on function public.my_organization_names() from public, anon, service_role;
grant execute on function public.my_organization_names() to authenticated;

notify pgrst, 'reload schema';
