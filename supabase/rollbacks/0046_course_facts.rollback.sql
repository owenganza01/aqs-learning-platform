-- Rollback of 0046: removes the course facts, and restores the guard, archiving and cloning as they were.
-- Facts that were set are lost; the summaries they came from were never changed.
-- Stops if a draft has been archived: the older rules cannot hold such a course.
begin;
do $$
begin
  if exists (select 1 from public.courses where status = 'archived' and published_at is null) then
    raise exception 'Rollback of 0046 stopped: a draft has been archived. Decide what to do with it first.';
  end if;
end;
$$;
create or replace function private.courses_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'AQS: courses are never deleted; archive instead';
  end if;
  if new.id is distinct from old.id or new.owner_type is distinct from old.owner_type
     or new.org_id is distinct from old.org_id or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'AQS: course identity cannot be changed';
  end if;
  if old.status = 'archived' and new.status <> 'archived' then
    raise exception 'AQS: an archived course cannot be reopened';
  end if;
  if old.status <> 'draft' then
    if old.status = 'published' and new.status = 'published'
       and private.correction_allows(old.id, 'courses', to_jsonb(old), to_jsonb(new)) then
      return new;   -- P4: an approved correction of the title or summary
    end if;
    -- 0039: only the tagline (and updated_at), only inside set_course_tagline, only while published.
    if old.status = 'published' and new.status = 'published'
       and coalesce(current_setting('aqs.course_tagline', true), '') = old.id::text
       and (to_jsonb(new) - array['tagline', 'updated_at']) = (to_jsonb(old) - array['tagline', 'updated_at']) then
      return new;
    end if;
    if new.status = 'draft'
       or (to_jsonb(new) - array['status', 'archived_by', 'archived_at', 'org_is_active', 'updated_at'])
          is distinct from (to_jsonb(old) - array['status', 'archived_by', 'archived_at', 'org_is_active', 'updated_at']) then
      raise exception 'AQS: a published course cannot be changed (P5); archive it and publish a new course';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.archive_course(p_course uuid, p_reason text)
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
  if not found or not (
       case v_course.owner_type
         when 'organization' then authz.has_org_role(v_course.org_id, array['org_admin']::public.org_role[])
         when 'platform'     then authz.is_platform_admin()
         else false
       end) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  if v_course.status <> 'published' then
    raise exception 'AQS: only a published course can be archived';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 1 and 1000 then
    raise exception 'AQS: a reason of 1 to 1000 characters is required' using errcode = '22023';
  end if;
  update public.courses set status = 'archived', archived_by = v_uid, archived_at = now(), updated_at = now()
   where id = p_course;
  perform private.course_audit('course.archive', v_course, jsonb_build_object('reason', btrim(p_reason)));
end;
$$;
comment on function public.archive_course(uuid, text) is
  'P5, Q-07-10: archive a published course. Organization courses: Organization Admins of the owning organization only; platform courses: Platform Admins.';

create or replace function public.clone_course(p_course uuid, p_title text, p_slug text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_active_user();
  v_src public.courses;
  v_new public.courses;
begin
  select * into v_src from public.courses where id = p_course;
  if not found
     or (v_src.owner_type = 'organization' and not authz.has_org_role(v_src.org_id, array['instructor', 'org_admin']::public.org_role[]))
     or (v_src.owner_type = 'platform' and not authz.is_platform_admin())
     or not (authz.is_course_staff(p_course) or private.caller_is_correction_approver(v_src)) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  if v_src.status = 'draft' then
    raise exception 'AQS: only a published or archived course can be cloned; edit the draft instead';
  end if;
  insert into public.courses (owner_type, org_id, title, slug, summary, visibility, enrollment_policy, created_by)
  values (v_src.owner_type, v_src.org_id, btrim(p_title), lower(btrim(p_slug)), v_src.summary, v_src.visibility,
          v_src.enrollment_policy, v_uid)
  returning * into v_new;
  insert into public.course_staff (course_id, user_id, added_by) values (v_new.id, v_uid, v_uid);

  -- New IDs are derived from (new course, old ID), so references map without a lookup table.
  insert into public.course_modules (id, course_id, position, title)
  select private.clone_id(v_new.id, m.id), v_new.id, m.position, m.title
    from public.course_modules m where m.course_id = v_src.id;
  insert into public.lessons (id, course_id, module_id, position, title, type)
  select private.clone_id(v_new.id, l.id), v_new.id, private.clone_id(v_new.id, l.module_id), l.position, l.title, l.type
    from public.lessons l where l.course_id = v_src.id;
  insert into public.lesson_contents (lesson_id, course_id, body, updated_by)
  select private.clone_id(v_new.id, b.lesson_id), v_new.id, b.body, v_uid
    from public.lesson_contents b where b.course_id = v_src.id;
  insert into public.quizzes (id, lesson_id, course_id, pass_mark, max_attempts, retake_after_pass, reveal_policy)
  select private.clone_id(v_new.id, q.id), private.clone_id(v_new.id, q.lesson_id), v_new.id,
         q.pass_mark, q.max_attempts, q.retake_after_pass, q.reveal_policy
    from public.quizzes q where q.course_id = v_src.id;
  insert into public.quiz_questions (id, quiz_id, course_id, position, prompt, type)
  select private.clone_id(v_new.id, q.id), private.clone_id(v_new.id, q.quiz_id), v_new.id, q.position, q.prompt, q.type
    from public.quiz_questions q where q.course_id = v_src.id;
  insert into public.quiz_options (id, question_id, quiz_id, course_id, position, label)
  select private.clone_id(v_new.id, o.id), private.clone_id(v_new.id, o.question_id), private.clone_id(v_new.id, o.quiz_id),
         v_new.id, o.position, o.label
    from public.quiz_options o where o.course_id = v_src.id;
  insert into public.quiz_option_keys (option_id, course_id, is_correct)
  select private.clone_id(v_new.id, x.option_id), v_new.id, x.is_correct
    from public.quiz_option_keys x where x.course_id = v_src.id;
  insert into public.quiz_question_explanations (question_id, quiz_id, course_id, body)
  select private.clone_id(v_new.id, e.question_id), private.clone_id(v_new.id, e.quiz_id), v_new.id, e.body
    from public.quiz_question_explanations e where e.course_id = v_src.id;

  perform private.course_audit('course.clone', v_new, jsonb_build_object('source_course_id', v_src.id));
  return v_new.id;
end;
$$;

drop function public.set_course_facts(uuid, text, text, integer, text[]);
alter table public.courses
  drop constraint courses_publication_consistent,
  drop constraint courses_proposer_recorded,
  add constraint courses_publication_consistent check ((published_by is null) = (published_at is null)
                                                       and (status = 'draft') = (published_at is null)),
  add constraint courses_proposer_recorded check (status = 'draft' or publication_requested_by is not null),
  drop column category, drop column level, drop column duration_minutes, drop column outcomes;
drop function private.course_outcomes_ok(text[]);
commit;
