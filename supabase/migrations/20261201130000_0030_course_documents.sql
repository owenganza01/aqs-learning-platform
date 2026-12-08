-- =============================================================================
-- 0030: course-level documents (A10, second half; brief Part 9.3).
-- Authored by Claude under Owen's authorisation of 2 December 2026. The 25 Nov version was lost (Q-9);
-- this is a fresh design. Not applied anywhere. Needs Owen's written SQL approval before merge (A-19).
-- Order: after 0028 (and after 0029 if 0029 goes first). Rollback:
-- supabase/rollbacks/0030_course_documents.rollback.sql. Tests: 089_course_documents.test.sql.
--
-- Design: a course-level document is a public.lesson_resources row with lesson_id = null. Every rule that
-- protects lesson files is keyed on course_id and the storage path, so it applies unchanged:
--   * who may read the row: lesson_resources_select -> authz.can_view_course_content(course_id) (0007);
--   * who may open the file: media_access('resource', id) -> course content + downloadable or staff (0010);
--   * when it may change: course_content_guard (draft only, not while waiting for approval) (0007, 0019);
--   * path format {course}/{id}/{name} (lesson_resources_path_prefix, 0007);
--   * storage write rule, orphan clean-up and the publication missing-file check (0018, 0019).
-- New: lesson_id may be null; a pending-upload kind 'course_resource'; course_id gets its own foreign key (the composite lesson key does not check
-- it when lesson_id is null); two functions mirror 0027's begin/finish for a course. No grant on any table
-- changes; no rule is widened.
-- =============================================================================

-- 1. Course-level rows -------------------------------------------------------------------------------
alter table public.lesson_resources alter column lesson_id drop not null;
alter table public.lesson_resources
  add constraint lesson_resources_course_fk foreign key (course_id) references public.courses (id) on delete cascade;
comment on column public.lesson_resources.lesson_id is
  'The lesson the file belongs to, or null for a course-level document (A10, 0030).';
create index lesson_resources_course_level on public.lesson_resources (course_id) where lesson_id is null;

-- Pending uploads gain the course-document kind; like a thumbnail, it has no lesson (0019's rule).
alter table private.pending_uploads drop constraint pending_uploads_kind_check;
alter table private.pending_uploads
  add constraint pending_uploads_kind_check check (kind in ('video', 'thumbnail', 'submission', 'caption', 'resource', 'course_resource'));
alter table private.pending_uploads drop constraint pending_uploads_check;
alter table private.pending_uploads
  add constraint pending_uploads_check check ((kind in ('thumbnail', 'course_resource')) = (lesson_id is null));

-- 2. Begin --------------------------------------------------------------------------------------------
create function public.begin_course_resource_upload(p_course uuid, p_file_name text, p_content_type text, p_size_bytes bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_active_user();
  v_name  text := btrim(coalesce(p_file_name, ''));
  v_type  text := lower(btrim(coalesce(p_content_type, '')));
  v_id    uuid := gen_random_uuid();
  v_path  text;
begin
  -- Generic refusal for an unknown course, a non-staff caller, another organisation, a suspended
  -- organisation, a published or archived course, or a course waiting for approval (as 0027).
  perform private.lock_course_for_edit(p_course);
  if char_length(v_name) not between 1 and 255 or v_name ~ '[/\\[:cntrl:]]' then
    raise exception 'AQS: the file name must be 1 to 255 characters without slashes' using errcode = '22023';
  end if;
  if v_type !~ '^[a-z0-9]+/[a-z0-9.+-]+$' or char_length(v_type) > 100
     or not exists (select 1 from storage.buckets b
                     where b.id = 'course-files' and v_type = any (b.allowed_mime_types)) then
    raise exception 'AQS: this type of file cannot be added to a course' using errcode = '22023';
  end if;
  if p_size_bytes is null or p_size_bytes not between 1 and 104857600 then
    raise exception 'AQS: files can be at most 100 MB' using errcode = '22023';
  end if;
  -- Shares 0027's per-course bound on pending files (lesson and course files together).
  delete from private.pending_uploads u
   where u.kind = 'course_resource' and u.course_id = p_course and u.created_at < now() - interval '24 hours';
  if (select count(*) from private.pending_uploads u
       where u.kind in ('resource', 'course_resource') and u.course_id = p_course) >= 50 then
    raise exception 'AQS: too many files are uploading for this course; wait for them to finish, then try again' using errcode = '22023';
  end if;
  v_path := p_course::text || '/' || v_id::text || '/' || v_name;
  insert into private.pending_uploads (id, kind, course_id, lesson_id, bucket_id, object_name, content_type, size_bytes, requested_by)
  values (v_id, 'course_resource', p_course, null, 'course-files', v_path, v_type, p_size_bytes, v_uid);
  return v_path;
end;
$$;

-- 3. Finish -------------------------------------------------------------------------------------------
create function public.finish_course_resource_upload(p_course uuid, p_path text, p_downloadable boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_active_user();
  v_pending private.pending_uploads;
  v_size    bigint;
begin
  perform private.lock_course_for_edit(p_course);
  -- Only a path issued for this course AS A COURSE FILE (lesson_id null); a lesson file's path never
  -- becomes a course-level document, and the reverse is refused by 0027's finish (lesson_id match).
  select * into v_pending from private.pending_uploads u
   where u.kind = 'course_resource' and u.course_id = p_course and u.object_name = p_path
   for update;
  if not found then
    raise exception 'AQS: this upload was not started or was cancelled; upload the file again' using errcode = '22023';
  end if;
  if not private.storage_object_exists('course-files', p_path) then
    raise exception 'AQS: the file did not arrive; upload it again' using errcode = '22023';
  end if;
  select (o.metadata ->> 'size')::bigint into v_size
    from storage.objects o where o.bucket_id = 'course-files' and o.name = p_path;
  v_size := coalesce(v_size, v_pending.size_bytes);
  if v_size is null or v_size not between 1 and 104857600 then
    raise exception 'AQS: files can be at most 100 MB' using errcode = '22023';
  end if;
  -- L7(a): no file access for learners unless downloadable is chosen.
  insert into public.lesson_resources (id, lesson_id, course_id, storage_path, file_name, content_type,
                                       size_bytes, downloadable, created_by)
  values (v_pending.id, null, p_course, p_path, split_part(p_path, '/', 3),
          v_pending.content_type, v_size, coalesce(p_downloadable, false), v_uid);
  delete from private.pending_uploads where id = v_pending.id;
  return v_pending.id;
end;
$$;

-- 4. Execute privileges --------------------------------------------------------------------------------
revoke execute on function
  public.begin_course_resource_upload(uuid, text, text, bigint),
  public.finish_course_resource_upload(uuid, text, boolean)
  from public, anon, service_role;
grant execute on function
  public.begin_course_resource_upload(uuid, text, text, bigint),
  public.finish_course_resource_upload(uuid, text, boolean)
  to authenticated;

-- One limit for the whole course (review 2 Dec, L2): lesson uploads now count course-document uploads too,
-- so a course holds at most 50 pending file paths of either kind. Otherwise unchanged from 0027.
create or replace function public.begin_lesson_resource_upload(p_lesson uuid, p_file_name text, p_content_type text, p_size_bytes bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_active_user();
  v_lesson public.lessons;
  v_name   text := btrim(coalesce(p_file_name, ''));
  v_type   text := lower(btrim(coalesce(p_content_type, '')));
  v_id     uuid := gen_random_uuid();
  v_path   text;
begin
  select * into v_lesson from public.lessons l where l.id = p_lesson;
  -- Generic refusal for an unknown lesson, a non-staff caller, another organisation, a suspended
  -- organisation, a published or archived course, or a course waiting for approval.
  perform private.lock_course_for_edit(v_lesson.course_id);
  if char_length(v_name) not between 1 and 255 or v_name ~ '[/\\[:cntrl:]]' then
    raise exception 'AQS: the file name must be 1 to 255 characters without slashes' using errcode = '22023';
  end if;
  -- The types the course-files bucket accepts (0010); never wider than the bucket.
  if v_type !~ '^[a-z0-9]+/[a-z0-9.+-]+$' or char_length(v_type) > 100
     or not exists (select 1 from storage.buckets b
                     where b.id = 'course-files' and v_type = any (b.allowed_mime_types)) then
    raise exception 'AQS: this type of file cannot be added to a lesson' using errcode = '22023';
  end if;
  if p_size_bytes is null or p_size_bytes not between 1 and 104857600 then
    raise exception 'AQS: files can be at most 100 MB' using errcode = '22023';
  end if;
  -- Abandoned uploads (a tab closed mid-upload) do not hold paths for ever.
  delete from private.pending_uploads u
   where u.kind in ('resource', 'course_resource') and u.course_id = v_lesson.course_id and u.created_at < now() - interval '24 hours';
  if (select count(*) from private.pending_uploads u
       where u.kind in ('resource', 'course_resource') and u.course_id = v_lesson.course_id) >= 50 then
    raise exception 'AQS: too many files are uploading for this course; wait for them to finish, then try again' using errcode = '22023';
  end if;
  -- The same path format as add_lesson_resource (0007): {course}/{record id}/{file name}.
  v_path := v_lesson.course_id::text || '/' || v_id::text || '/' || v_name;
  insert into private.pending_uploads (id, kind, course_id, lesson_id, bucket_id, object_name, content_type, size_bytes, requested_by)
  values (v_id, 'resource', v_lesson.course_id, p_lesson, 'course-files', v_path, v_type, p_size_bytes, v_uid);
  return v_path;   -- object path in the course-files bucket; the lesson is unchanged until finish
end;
$$;
