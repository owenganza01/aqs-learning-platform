-- =============================================================================
-- 0046 (D46, 25 December 2026): course facts as fields, and archiving a draft.
--
-- Category, level, time and outcomes were typed into the summary and the "About this course" lesson, so
-- they could not be filtered, checked or kept consistent. Drafts could not be archived, so abandoned ones
-- stayed in every list (courses are never deleted, F8).
--
-- What it adds:
--   * public.courses.category, level, duration_minutes, outcomes: optional, readable where the course is.
--   * public.set_course_facts(...): the only way to change them. A draft: whoever may edit it (the same
--     check as every other draft edit). A published course: an Organization Admin of the owner, or a
--     Platform Admin for a platform course, as for the tagline (0039). Archived: nobody. Audited.
--   * Existing courses are filled from their own text. No summary or lesson text is changed.
-- What it changes:
--   * private.courses_guard: one more narrow exception, for these fields inside set_course_facts.
--   * public.archive_course: also accepts a draft without an open publication request. Same people.
--   * public.clone_course: copies the facts.
--   * Two table rules allow an archived course that was never published.
-- Unchanged: row rules, roles, publishing rules, publication requirements.
-- Rollback: supabase/rollbacks/0046_course_facts.rollback.sql (stops if a draft has been archived).
-- =============================================================================

-- 1. The fields -----------------------------------------------------------------------------------
create function private.course_outcomes_ok(p_outcomes text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(cardinality(p_outcomes), 0) <= 12
     and not exists (select 1 from unnest(p_outcomes) o
                      where o is null or o <> btrim(o) or char_length(o) not between 3 and 300 or o ~ '[\r\n\t]');
$$;
revoke all on function private.course_outcomes_ok(text[]) from public, anon, authenticated, service_role;

alter table public.courses
  add column category text
    constraint courses_category_shape check (category = btrim(category) and char_length(category) between 2 and 80 and category !~ '[\r\n\t]'),
  add column level text
    constraint courses_level_known check (level in ('Beginner', 'Intermediate', 'Advanced')),
  add column duration_minutes integer
    constraint courses_duration_range check (duration_minutes between 1 and 6000),
  add column outcomes text[] not null default '{}'
    constraint courses_outcomes_shape check (private.course_outcomes_ok(outcomes));

comment on column public.courses.category is '0046: subject area. Set through public.set_course_facts.';
comment on column public.courses.level is '0046: Beginner, Intermediate or Advanced. Set through public.set_course_facts.';
comment on column public.courses.duration_minutes is '0046: time a learner needs, in minutes. Set through public.set_course_facts.';
comment on column public.courses.outcomes is '0046: what learners will be able to do, in order. Set through public.set_course_facts.';
grant select (category, level, duration_minutes, outcomes) on public.courses to anon, authenticated;

-- 2. An archived course may never have been published ----------------------------------------------
alter table public.courses
  drop constraint courses_publication_consistent,
  drop constraint courses_proposer_recorded,
  add constraint courses_publication_consistent check (
    (published_by is null) = (published_at is null)
    and (status <> 'draft' or published_at is null)
    and (status <> 'published' or published_at is not null)),
  add constraint courses_proposer_recorded check (published_at is null or publication_requested_by is not null);

-- 3. The guard ------------------------------------------------------------------------------------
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
    -- 0046: only the course facts (and updated_at), only inside set_course_facts, only while published.
    if old.status = 'published' and new.status = 'published'
       and coalesce(current_setting('aqs.course_facts', true), '') = old.id::text
       and (to_jsonb(new) - array['category', 'level', 'duration_minutes', 'outcomes', 'updated_at'])
         = (to_jsonb(old) - array['category', 'level', 'duration_minutes', 'outcomes', 'updated_at']) then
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

-- 4. Set the facts --------------------------------------------------------------------------------
create function public.set_course_facts(
  p_course           uuid,
  p_category         text,
  p_level            text,
  p_duration_minutes integer,
  p_outcomes         text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_course   public.courses;
  v_category text := nullif(btrim(coalesce(p_category, '')), '');
  v_level    text := nullif(btrim(coalesce(p_level, '')), '');
  v_outcomes text[] := coalesce((select array_agg(btrim(o) order by n)
                                   from unnest(p_outcomes) with ordinality x(o, n)
                                  where btrim(coalesce(o, '')) <> ''), '{}');
begin
  perform private.require_active_user();
  select * into v_course from public.courses where id = p_course for update;
  if not found or v_course.status = 'draft' then
    -- The same check, refusal and lock as every other change to a draft.
    v_course := private.lock_course_for_edit(p_course);
  elsif not (case v_course.owner_type
               when 'organization' then authz.has_org_role(v_course.org_id, array['org_admin']::public.org_role[])
               when 'platform'     then authz.is_platform_admin()
               else false
             end) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  elsif v_course.status = 'archived' then
    raise exception 'AQS: an archived course cannot be changed' using errcode = '22023';
  end if;
  if (v_category, v_level, p_duration_minutes, v_outcomes)
     is not distinct from (v_course.category, v_course.level, v_course.duration_minutes, v_course.outcomes) then
    return;
  end if;
  perform set_config('aqs.course_facts', v_course.id::text, true);
  update public.courses
     set category = v_category, level = v_level, duration_minutes = p_duration_minutes, outcomes = v_outcomes, updated_at = now()
   where id = v_course.id;
  perform set_config('aqs.course_facts', '', true);
  perform private.course_audit('course.facts_set', v_course,
    jsonb_build_object('category', v_category, 'level', v_level, 'duration_minutes', p_duration_minutes, 'outcomes', cardinality(v_outcomes)));
end;
$$;
comment on function public.set_course_facts(uuid, text, text, integer, text[]) is
  '0046: category, level, time and outcomes. Draft: its editors. Published: Organization Admins of the owner, or Platform Admins for platform courses.';
revoke all on function public.set_course_facts(uuid, text, text, integer, text[]) from public, anon, service_role;
grant execute on function public.set_course_facts(uuid, text, text, integer, text[]) to authenticated;

-- 5. Archive a draft, copy the facts --------------------------------------------------------------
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
  if v_course.status = 'archived' then
    raise exception 'AQS: this course is already archived';
  end if;
  -- 0046: a draft can be archived too, but not while someone is deciding on it.
  if v_course.status = 'draft' and v_course.publication_requested_at is not null then
    raise exception 'AQS: withdraw or decline the publication request before archiving this draft';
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
  'P5, Q-07-10, 0046: archive a published course, or a draft without an open publication request. Organization courses: Organization Admins of the owning organization only; platform courses: Platform Admins.';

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
  insert into public.courses (owner_type, org_id, title, slug, summary, visibility, enrollment_policy, created_by,
                              category, level, duration_minutes, outcomes)
  values (v_src.owner_type, v_src.org_id, btrim(p_title), lower(btrim(p_slug)), v_src.summary, v_src.visibility,
          v_src.enrollment_policy, v_uid, v_src.category, v_src.level, v_src.duration_minutes, v_src.outcomes)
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

-- 6. Fill the fields of existing courses from their own text --------------------------------------
do $$
declare
  c record;
  m text[];
  v_outcomes text[];
begin
  for c in select id, summary from public.courses loop
    m := regexp_match(c.summary, '^\s*Category:\s*([^·\n]+?)\s*·\s*Level:\s*(Beginner|Intermediate|Advanced)\s*·\s*About (?:(\d+) hours?)?\s*(?:(\d+) minutes?)?\.');
    select coalesce(array_agg(o order by n), '{}') into v_outcomes from (
      select btrim(regexp_replace(line, '^\s*[•▪◦]\s+', '')) o, n
        from public.lessons l
        join public.lesson_contents b on b.lesson_id = l.id
       cross join lateral regexp_split_to_table(
               substring(b.body from 'What you will be able to do\s*\n((?:\s*[•▪◦][^\n]*(?:\n|$))+)'), '\n') with ordinality t(line, n)
       where l.course_id = c.id and l.title = 'About this course' and line ~ '^\s*[•▪◦]\s+') x;
    if m is null and v_outcomes = '{}' then
      continue;
    end if;
    if not private.course_outcomes_ok(v_outcomes) then
      v_outcomes := '{}';
    end if;
    perform set_config('aqs.course_facts', c.id::text, true);
    -- Archived courses stay frozen, so they are left as they are.
    update public.courses
       set category = m[1], level = m[2],
           duration_minutes = nullif(coalesce(m[3]::int, 0) * 60 + coalesce(m[4]::int, 0), 0), outcomes = v_outcomes
     where id = c.id and status <> 'archived';
  end loop;
  perform set_config('aqs.course_facts', '', true);
end;
$$;
