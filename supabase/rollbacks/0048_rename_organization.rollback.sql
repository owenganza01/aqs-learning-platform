-- Rollback of 0048: removes the function. Names that were changed stay changed; the audit log holds the old ones.
begin;
drop function public.rename_organization(uuid, text);
commit;
