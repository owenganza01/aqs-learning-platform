-- =============================================================================
-- 0040 (WP-3, performance): the course access checks keep their query plans.
--
-- Why: the row rules call authz.can_view_course once per course, module and lesson. As a
-- LANGUAGE sql function it calls other sql functions, and PostgreSQL plans those nested functions
-- again on every call. On staging (24 December 2026) one catalog load took 256 ms, about 81% of it
-- in this check on lessons (about 336 calls at 0.6 ms). PL/pgSQL keeps the plans for the session.
--
-- What changes: the LANGUAGE of 11 existing boolean functions, from sql to plpgsql. Each body is
-- the same SELECT, now inside "return ( ... )". Who may see what is meant to be identical.
-- What does not change: every row rule, the function names, arguments, owner, grants, STABLE,
-- SECURITY DEFINER where it was set, and the empty search_path. No table or data is touched.
--
-- Considered and rejected: checking the course once per list (course_id in (select id from
-- courses)). Measured slower for nearly every list, and about 50 times slower for one course.
-- Rollback: supabase/rollbacks/0040_access_check_plans.rollback.sql (restores the sql versions).
-- =============================================================================

create or replace function authz.is_platform_admin()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (
    select exists (
      select 1
        from public.platform_admins pa
        join public.profiles p on p.id = pa.user_id
       where pa.user_id = (select auth.uid())
         and p.status = 'active'
    )
  );
end;
$$;

create or replace function authz.has_org_role(p_org uuid, p_roles public.org_role[])
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (
    select exists (
      select 1
        from public.organization_memberships m
        join public.membership_roles r on r.membership_id = m.id
        join public.organizations o    on o.id = m.org_id
        join public.profiles p         on p.id = m.user_id
       where m.org_id = p_org
         and m.user_id = (select auth.uid())
         and m.status = 'active'
         and p.status = 'active'
         and r.role = any (p_roles)
         and (o.status = 'active'
              or (o.status = 'draft' and r.role in ('org_admin', 'instructor')))
    )
  );
end;
$$;

create or replace function authz.is_org_member(p_org uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (
    select authz.has_org_role(p_org, array['org_admin', 'instructor', 'learner']::public.org_role[])
  );
end;
$$;

create or replace function private.person_is_platform_admin(p_user uuid)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  return (
    select exists (select 1 from public.platform_admins pa join public.profiles p on p.id = pa.user_id
                    where pa.user_id = p_user and p.status = 'active')
  );
end;
$$;

create or replace function private.person_is_instructor_anywhere(p_user uuid)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  return (
    select exists (
      select 1
        from public.organization_memberships m
        join public.membership_roles r on r.membership_id = m.id and r.role = 'instructor'
        join public.organizations o    on o.id = m.org_id and o.status in ('draft', 'active')
        join public.profiles p         on p.id = m.user_id and p.status = 'active'
       where m.user_id = p_user and m.status = 'active')
  );
end;
$$;

create or replace function private.person_may_be_course_staff(p_user uuid, p_course uuid)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  return (
    select exists (
      select 1 from public.courses c
       where c.id = p_course
         and (
           (c.owner_type = 'organization' and exists (
              select 1
                from public.organization_memberships m
                join public.membership_roles r on r.membership_id = m.id and r.role in ('instructor', 'org_admin')
                join public.organizations o    on o.id = m.org_id and o.status in ('draft', 'active')
                join public.profiles p         on p.id = m.user_id and p.status = 'active'
               where m.org_id = c.org_id and m.user_id = p_user and m.status = 'active'))
           or (c.owner_type = 'platform'
               and (private.person_is_platform_admin(p_user) or private.person_is_instructor_anywhere(p_user)))
         ))
  );
end;
$$;

create or replace function authz.is_course_staff(p_course uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (
    select exists (select 1 from public.course_staff s where s.course_id = p_course and s.user_id = (select auth.uid()))
       and private.person_may_be_course_staff((select auth.uid()), p_course)
  );
end;
$$;

create or replace function authz.is_course_org_admin(p_course uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (
    select exists (select 1 from public.courses c
                    where c.id = p_course and c.owner_type = 'organization'
                      and authz.has_org_role(c.org_id, array['org_admin']::public.org_role[]))
  );
end;
$$;

create or replace function private.caller_enrolment_opens_course(p_course uuid, p_archived boolean)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  return (
    select exists (
      select 1
        from public.enrollments e
        join public.courses c on c.id = e.course_id
        join public.profiles p on p.id = e.user_id and p.status = 'active'
       where e.course_id = p_course
         and e.user_id = (select auth.uid())
         and (c.status = 'published' or (p_archived and c.status = 'archived'))
         and (
           (e.source = 'self' and c.visibility = 'public' and c.org_is_active)
           or (e.source = 'assigned' and authz.is_org_member(c.org_id)
               and (c.visibility = 'organization' or c.org_is_active))
         ))
  );
end;
$$;

create or replace function authz.can_view_course(p_course uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (
    select exists (
      select 1 from public.courses c
       where c.id = p_course
         and (
           -- F1, L8, P11: listed public courses
           (c.status = 'published' and c.visibility = 'public' and c.org_is_active)
           -- organization-only courses: current members
           or (c.status = 'published' and c.visibility = 'organization' and authz.is_org_member(c.org_id))
           -- staff and the organization's admins, any status
           or authz.is_course_staff(c.id)
           or authz.is_course_org_admin(c.id)
           -- P1: Platform Admins create and approve platform courses
           or (c.owner_type = 'platform' and authz.is_platform_admin())
           -- P22, Q-07-2: an organization course waiting for approval, outline only
           or (c.owner_type = 'organization' and c.status = 'draft' and c.publication_requested_at is not null
               and authz.is_platform_admin())
         ))
        -- 0008, L13: an enrolled or completed learner keeps the outline of an archived course
        or private.caller_enrolment_opens_course(p_course, true)
  );
end;
$$;

create or replace function authz.can_view_course_content(p_course uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (
    select authz.is_course_staff(p_course)
        or authz.is_course_org_admin(p_course)
        or exists (select 1 from public.courses c
                    where c.id = p_course and c.owner_type = 'platform' and authz.is_platform_admin())
        -- 0008, P17, L13, P11: enrolled learners read lesson text and file records of a
        -- published course, and read-only of an archived one.
        or private.caller_enrolment_opens_course(p_course, true)
  );
end;
$$;
