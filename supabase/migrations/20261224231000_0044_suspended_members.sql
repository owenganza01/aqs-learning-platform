-- =============================================================================
-- 0044 (WP-8, independent review of 24 December 2026): an Organization Admin can see who is suspended.
--
-- Why: an admin can suspend a member, and set_membership_status (0003) already lets them lift the
-- suspension and records both in the audit. But organization_members (0006, P7) lists active members
-- only, so no page could show whom to reinstate.
--
-- What changes: public.organization_suspended_members (new, read only), for the same people as
-- organization_members: an Organization Admin of that organization, while it is not suspended.
-- It returns suspended members only. Removed members stay out of every list (P7), and return by a new
-- invitation with the invited role only (C2). People with a deactivated account are left out, as in 0006.
-- What does not change: who may suspend, reinstate or remove; the audit; tables, row rules and data.
-- Rollback: supabase/rollbacks/0044_suspended_members.rollback.sql
-- =============================================================================
create function public.organization_suspended_members(p_org uuid)
returns table (user_id uuid, full_name text, email text, roles public.org_role[], suspended_since timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_active_user();
begin
  if not authz.has_org_role(p_org, array['org_admin']::public.org_role[]) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  return query
    select m.user_id, p.full_name, p.email::text,
           array(select r.role from public.membership_roles r where r.membership_id = m.id order by r.role),
           m.status_changed_at
      from public.organization_memberships m
      join public.profiles p on p.id = m.user_id and p.status = 'active'
     where m.org_id = p_org and m.status = 'suspended'
     order by p.full_name, m.user_id;
end;
$$;
comment on function public.organization_suspended_members(uuid) is
  '0044: the suspended members of an organization, so its Organization Admin can lift a suspension with set_membership_status. Read only.';
revoke execute on function public.organization_suspended_members(uuid) from public, anon, authenticated, service_role;
grant execute on function public.organization_suspended_members(uuid) to authenticated;
