-- =============================================================================
-- 0049 (D48, 26 December 2026): open a published organization course to everyone.
--
-- A published course is frozen (P5), so an organization that first published for its members could only
-- open the course by cloning it, which leaves progress and certificates with the old version.
--
-- What it adds:
--   * public.set_published_course_access(course, public): an Organization Admin of the owning organization
--     makes a published course public and open to join, or members-only and assigned again. Audited.
--     Opening: the course must meet every publication rule for a public course, so a stored video or a
--       members-only cover image never becomes public (D39, T8).
--     Closing: refused once somebody has joined on their own, because they would lose the course.
-- What it changes:
--   * private.courses_guard: one more narrow exception, for these two fields inside that function.
-- Unchanged: lessons, quizzes, results, assignments, row rules, roles, publication and its two people (P22).
-- Rollback: supabase/rollbacks/0049_published_course_access.rollback.sql
-- =============================================================================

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
    -- 0049: only who can find the course and how people join, only inside set_published_course_access, only while published.
    if old.status = 'published' and new.status = 'published'
       and coalesce(current_setting('aqs.course_access', true), '') = old.id::text
       and (to_jsonb(new) - array['visibility', 'enrollment_policy', 'updated_at'])
         = (to_jsonb(old) - array['visibility', 'enrollment_policy', 'updated_at']) then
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

create function public.set_published_course_access(p_course uuid, p_public boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_course     public.courses;
  v_visibility public.course_visibility;
  v_policy     public.enrollment_policy;
  v_problem    record;
begin
  perform private.require_active_user();
  select * into v_course from public.courses where id = p_course for update;
  -- Platform Admins do not act on organization courses (L11 P3); platform courses are always public.
  -- An unknown course gets the same refusal, so an id is never confirmed (0041).
  if not found or v_course.owner_type <> 'organization'
     or not authz.has_org_role(v_course.org_id, array['org_admin']::public.org_role[]) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  if p_public is null then
    raise exception 'AQS: choose who can find the course' using errcode = '22023';
  end if;
  if v_course.status <> 'published' then
    raise exception 'AQS: only a published course can be opened or limited here' using errcode = '22023';
  end if;
  v_visibility := case when p_public then 'public' else 'organization' end;
  v_policy     := case when p_public then 'open' else 'assigned' end;
  if (v_visibility, v_policy) is not distinct from (v_course.visibility, v_course.enrollment_policy) then
    return;
  end if;
  if not p_public and exists (select 1 from public.enrollments where course_id = p_course and source = 'self') then
    raise exception 'AQS: people have joined this course on their own and would lose it; it stays public' using errcode = '22023';
  end if;

  perform set_config('aqs.course_access', v_course.id::text, true);
  update public.courses set visibility = v_visibility, enrollment_policy = v_policy, updated_at = now() where id = v_course.id;
  perform set_config('aqs.course_access', '', true);

  -- The same rules as before publication, for the new audience. A refusal undoes the change above.
  select * into v_problem from private.course_publication_problems(p_course, null) order by rule limit 1;
  if found then
    raise exception 'AQS: %', case v_problem.code
      when 'cover_visibility' then 'the cover image was added for a different audience, so this cannot change; clone the course instead'
      else v_problem.message end using errcode = '22023';
  end if;
  perform private.course_audit('course.access_set', v_course,
    jsonb_build_object('visibility', v_visibility, 'enrollment_policy', v_policy,
                       'previous_visibility', v_course.visibility, 'previous_enrollment_policy', v_course.enrollment_policy));
end;
$$;
comment on function public.set_published_course_access(uuid, boolean) is
  '0049: opens a published organization course to everyone, or limits it to members again. Organization Admins of the owning organization only.';
revoke all on function public.set_published_course_access(uuid, boolean) from public, anon, service_role;
grant execute on function public.set_published_course_access(uuid, boolean) to authenticated;
