-- Rollback of 0049: removes the function and restores the guard as 0046 left it.
-- Courses that were opened stay open: no learner loses a course. The audit log holds each change.
begin;
drop function public.set_published_course_access(uuid, boolean);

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
commit;
