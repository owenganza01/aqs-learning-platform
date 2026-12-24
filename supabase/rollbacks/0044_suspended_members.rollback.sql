-- Rollback of 0044: removes the list of suspended members. No data change.
begin;
drop function public.organization_suspended_members(uuid);
commit;
