-- Rollback of 0041: restores the earlier refusals of lock_published_course (0009a) and set_course_tagline (0039). No data change.
begin;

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

commit;
