-- =============================================================================
-- 0051: move a lesson to another module of the same course (phase 4, course workspace).
--
-- Why: a lesson could be reordered inside its module only. To put it in another module, its author had to
-- delete it and write it again, losing its files, video, captions and quiz.
--
-- What it adds: public.move_lesson, which puts the lesson at the end of the chosen module.
-- Who: course staff, while the course is an editable draft (private.lock_course_for_edit, as every other
-- change of the outline). A module of another course is refused with the same words as an unknown one.
-- What does not change: the lesson itself, its text, files, video, captions, quiz and preview request;
-- existing tables, data, functions and privileges.
-- Rollback: supabase/rollbacks/0051_move_lesson.rollback.sql
-- =============================================================================
create function public.move_lesson(p_lesson uuid, p_module uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_course uuid;
  v_from   uuid;
begin
  perform private.require_active_user();
  select course_id into v_course from public.lessons where id = p_lesson;
  perform private.lock_course_for_edit(v_course);
  -- Read again under the lock: someone else may have moved or deleted it meanwhile.
  select module_id into v_from from public.lessons where id = p_lesson;
  if not found then
    raise exception 'AQS: this lesson no longer exists' using errcode = '22023';
  end if;
  if not exists (select 1 from public.course_modules where id = p_module and course_id = v_course) then
    raise exception 'AQS: choose a module of this course' using errcode = '22023';
  end if;
  if p_module = v_from then
    return;
  end if;
  update public.lessons
     set module_id  = p_module,
         position   = coalesce((select max(l.position) + 1 from public.lessons l where l.module_id = p_module), 0),
         updated_at = now()
   where id = p_lesson;
end;
$$;
comment on function public.move_lesson(uuid, uuid) is
  '0051: moves a lesson to the end of another module of the same course. Course staff, while the course is an editable draft.';
revoke all on function public.move_lesson(uuid, uuid) from public, anon, service_role;
grant execute on function public.move_lesson(uuid, uuid) to authenticated;
