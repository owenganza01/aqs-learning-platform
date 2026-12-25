-- =============================================================================
-- 0047 (decision D46, known defect 5): the people who edit a course can read why it was declined.
--
-- decline_course_publication has always required a reason and written it to the audit log, which nobody but
-- the database can read. So a proposer saw their course unlocked again with no explanation.
--
--   * public.course_last_decline(p_course uuid): the reason and time of the latest decline, while it is still
--     the latest thing that happened to the course's publication: a draft, not proposed again since. Read only.
--   * Readable by active course staff and the owning organization's Organization Admins (and Platform Admins
--     for platform courses). Anyone else, and an unknown id, gets no row. It never says who declined.
--   * A small partial index, so the audit log is not read from end to end.
--
-- Nothing is copied or changed. Rollback: supabase/rollbacks/0047_decline_reason.rollback.sql.
-- =============================================================================

create index organization_audit_course_publication on private.organization_audit ((detail ->> 'course_id'), id desc)
  where action in ('course.publication_request', 'course.publication_decline');

create function public.course_last_decline(p_course uuid)
returns table (reason text, declined_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select last.detail ->> 'reason', last.occurred_at
    from public.courses c
    cross join lateral (
      select a.action, a.detail, a.occurred_at
        from private.organization_audit a
       where a.action in ('course.publication_request', 'course.publication_decline')
         and a.detail ->> 'course_id' = c.id::text
       order by a.id desc
       limit 1) last
   where c.id = p_course
     and c.status = 'draft'
     and c.publication_requested_at is null
     and last.action = 'course.publication_decline'
     and (authz.is_course_staff(c.id)
          or authz.is_course_org_admin(c.id)
          or (c.owner_type = 'platform' and authz.is_platform_admin()));
$$;

comment on function public.course_last_decline(uuid) is
  '0047: why the latest publication request of a draft was declined, until it is proposed again. For active course staff and the admins of the course''s owner; other callers and unknown ids get no row.';

revoke execute on function public.course_last_decline(uuid) from public, anon, service_role;
grant execute on function public.course_last_decline(uuid) to authenticated;
