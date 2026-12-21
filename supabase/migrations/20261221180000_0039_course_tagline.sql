-- =============================================================================
-- 0039 (owner approval of 21 December 2026, Phase 3 course presentation): course tagline.
--
-- Phase 2 prepared a one-line tagline for each of the 14 approved courses. The courses are
-- organization-only and the repository is public, so the taglines cannot live in the app's code:
-- they are course data and stay behind the same row rules as the course itself. The owner approved
-- an optional tagline field, presentation only, that an admin may set.
--
-- What it adds:
--   * public.courses.tagline: optional, one line, 1 to 160 characters. Readable exactly where the
--     course row is readable (existing row rules, unchanged); added to the anon and authenticated
--     column grants.
--   * public.set_course_tagline(p_course uuid, p_tagline text): the only way to set or clear it.
--     Organization course: an Organization Admin of the owning organization. Platform course: a
--     Platform Admin. Draft or published courses (archived courses stay frozen). Audited.
--   * private.courses_guard (same trigger): a published course still cannot change (P5), with one
--     exception: the tagline (and updated_at) while set_course_tagline is running (a
--     transaction-local setting only that function sets). Lesson text, titles, summary, structure,
--     quizzes, visibility, permissions and organization assignments are unchanged and still frozen.
--
-- Nothing else changes: no existing column, policy, row or course text.
-- Rollback: supabase/rollbacks/0039_course_tagline.rollback.sql (drops the function and the column,
-- restores 0009a's guard). Taglines that were set are lost on rollback.
-- =============================================================================

-- 1. The field ------------------------------------------------------------------------------------
alter table public.courses
  add column tagline text
  constraint courses_tagline_shape check (
    tagline is null
    or (char_length(tagline) between 1 and 160 and tagline = btrim(tagline) and tagline !~ '[\r\n\t]')
  );

comment on column public.courses.tagline is
  'Phase 3 (0039): optional one-line description shown under the course title. Presentation only; set through public.set_course_tagline.';

grant select (tagline) on public.courses to anon, authenticated;

-- 2. The guard: published courses stay frozen, except the tagline inside set_course_tagline ---------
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

-- 3. Setting it -----------------------------------------------------------------------------------
create function public.set_course_tagline(p_course uuid, p_tagline text)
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
    raise exception 'AQS: course not found' using errcode = 'P0002';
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

comment on function public.set_course_tagline(uuid, text) is
  '0039: sets or clears a course''s one-line tagline. Organization Admins of the owning organization (organization courses) or Platform Admins (platform courses). Draft or published courses only.';

revoke execute on function public.set_course_tagline(uuid, text) from public, anon, service_role;
grant execute on function public.set_course_tagline(uuid, text) to authenticated;
