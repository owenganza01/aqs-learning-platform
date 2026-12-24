-- =============================================================================
-- 0041 (WP-7, access check of 24 December 2026): a refusal never confirms that a course exists.
--
-- Why: the permission matrix (section 9, "Unknown id") requires the same 42501 for an unknown id and
-- for a record the caller may not see. Two functions broke that rule for any signed-in person:
--   1. public.set_course_tagline (0039) answered "course not found" (P0002) for an unknown id only.
--   2. private.lock_published_course (0009a), used by the three correction functions, said "only a
--      published course takes corrections" before checking access, so it confirmed a draft's ids.
-- No title, text or other content was ever returned, and ids are random.
--
-- What changes: the refusal in those two cases. People with access keep the same messages.
-- What does not change: who may do what, the function names, arguments, owner, grants, SECURITY
-- DEFINER, and the empty search_path. No table, row rule or data is touched.
-- Rollback: supabase/rollbacks/0041_uniform_refusals.rollback.sql (restores 0039 and 0009a).
-- =============================================================================

create or replace function private.lock_published_course(p_course uuid)
returns public.courses
language plpgsql
set search_path = ''
as $$
declare
  v_course public.courses;
begin
  select * into v_course from public.courses where id = p_course for update;
  if not found then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  if v_course.status <> 'published' then
    -- 0041: only someone who already has access to the course learns that it is not published.
    if not coalesce(authz.is_course_staff(v_course.id) or private.caller_is_correction_approver(v_course), false) then
      raise exception 'AQS: not permitted' using errcode = '42501';
    end if;
    raise exception 'AQS: only a published course takes corrections (P4); edit drafts directly';
  end if;
  if v_course.owner_type = 'organization' and not v_course.org_is_active then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  return v_course;
end;
$$;

create or replace function public.set_course_tagline(p_course uuid, p_tagline text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_course public.courses;
  v_tagline text := nullif(btrim(coalesce(p_tagline, '')), '');
begin
  select * into v_course from public.courses where id = p_course for update;
  if not found then
    -- 0041: the same refusal as another owner's course, so an id is never confirmed.
    raise exception 'AQS: only an admin of this course''s owner can set its tagline' using errcode = '42501';
  end if;
  -- Admins only: the owning organization's Organization Admins, or Platform Admins for platform
  -- courses. Platform Admins do not act on organization courses (L11 P3).
  if not (case v_course.owner_type
            when 'organization' then authz.has_org_role(v_course.org_id, array['org_admin']::public.org_role[])
            when 'platform'     then authz.is_platform_admin()
          end) then
    raise exception 'AQS: only an admin of this course''s owner can set its tagline' using errcode = '42501';
  end if;
  if v_course.status = 'archived' then
    raise exception 'AQS: an archived course cannot be changed' using errcode = '22023';
  end if;
  if v_tagline is not distinct from v_course.tagline then
    return;
  end if;
  perform set_config('aqs.course_tagline', v_course.id::text, true);
  update public.courses set tagline = v_tagline, updated_at = now() where id = v_course.id;
  perform set_config('aqs.course_tagline', '', true);
  perform private.course_audit('course.tagline_set', v_course,
                               jsonb_build_object('cleared', v_tagline is null));
end;
$$;
