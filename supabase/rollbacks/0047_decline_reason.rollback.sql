-- Rollback of 0047: removes the function and its index. No data is lost: the reasons stay in the audit log.
begin;
drop function public.course_last_decline(uuid);
drop index private.organization_audit_course_publication;
commit;
