-- Rollback of 0051: removes the function. Lessons that were moved stay where they are.
begin;
drop function public.move_lesson(uuid, uuid);
commit;
