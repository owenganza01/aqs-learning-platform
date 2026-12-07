-- ROLLBACK for migration 0030 (course-level documents, A10). Prepared 1 December 2026 as a reference for
-- Owen; NOT a migration and never run automatically. Run only with Owen's explicit authorisation, in one
-- transaction, and only if 0030 is applied and must be undone.
-- DATA: course-level documents (lesson_id is null) cannot exist after the rollback. Their rows are deleted
-- here; their files stay in the course-files bucket and fall to the 0017 orphan clean-up after its grace
-- period. Export them first if they must be kept.
begin;
drop function public.finish_course_resource_upload(uuid, text, boolean);
drop function public.begin_course_resource_upload(uuid, text, text, bigint);
delete from private.pending_uploads where kind = 'course_resource';
alter table private.pending_uploads drop constraint pending_uploads_check;
alter table private.pending_uploads add constraint pending_uploads_check check ((kind = 'thumbnail') = (lesson_id is null));
alter table private.pending_uploads drop constraint pending_uploads_kind_check;
alter table private.pending_uploads
  add constraint pending_uploads_kind_check check (kind in ('video', 'thumbnail', 'submission', 'caption', 'resource'));
-- course_content_guard refuses deletes on published courses; this administrative rollback runs with
-- the trigger disabled for this one statement only.
alter table public.lesson_resources disable trigger lesson_resources_guard;
delete from public.lesson_resources where lesson_id is null;
alter table public.lesson_resources enable trigger lesson_resources_guard;
drop index public.lesson_resources_course_level;
comment on column public.lesson_resources.lesson_id is null;
alter table public.lesson_resources drop constraint lesson_resources_course_fk;
alter table public.lesson_resources alter column lesson_id set not null;
-- Restore the 0027 version of begin_lesson_resource_upload (0030 made it count course-document uploads).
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
   where u.kind = 'resource' and u.course_id = v_lesson.course_id and u.created_at < now() - interval '24 hours';
  if (select count(*) from private.pending_uploads u
       where u.kind = 'resource' and u.course_id = v_lesson.course_id) >= 50 then
    raise exception 'AQS: too many files are uploading for this course; wait for them to finish, then try again' using errcode = '22023';
  end if;
  -- The same path format as add_lesson_resource (0007): {course}/{record id}/{file name}.
  v_path := v_lesson.course_id::text || '/' || v_id::text || '/' || v_name;
  insert into private.pending_uploads (id, kind, course_id, lesson_id, bucket_id, object_name, content_type, size_bytes, requested_by)
  values (v_id, 'resource', v_lesson.course_id, p_lesson, 'course-files', v_path, v_type, p_size_bytes, v_uid);
  return v_path;   -- object path in the course-files bucket; the lesson is unchanged until finish
end;
$$;

-- Remove the migration-history row, like the earlier rollbacks (P10 review 2 Dec, L4).
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    delete from supabase_migrations.schema_migrations where version = '20261201130000';
  end if;
end $$;
commit;
