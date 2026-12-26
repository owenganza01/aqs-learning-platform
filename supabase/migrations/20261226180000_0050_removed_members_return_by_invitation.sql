-- =============================================================================
-- 0050 (decision C2): a removed member comes back only through a new invitation.
--
-- Why: C2 says a removed person rejoins with the invited role only, their earlier roles cleared, and
-- accept_invitation (0006, 0029) does exactly that. But set_membership_status (0003) accepted any change of
-- status, so an Organization Admin calling it directly could make a removed member active again with every
-- role they held before, without the person agreeing. No page offers it.
--
-- What changes: set_membership_status refuses to change a removed membership, for Organization Admins and
-- Platform Admins alike. That includes "suspended", because a suspension can then be lifted.
-- What does not change: who may suspend, lift a suspension or remove (D45, 0044); removing someone who is
-- already removed still does nothing; accept_invitation; the audit; privileges, tables and data.
-- Rollback: supabase/rollbacks/0050_removed_members_return_by_invitation.rollback.sql
-- =============================================================================
create or replace function public.set_membership_status(p_org uuid, p_user uuid, p_status public.membership_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid    := private.require_active_user();
  v_pa  boolean := authz.is_platform_admin();
  v_mid uuid;
  v_old public.membership_status;
begin
  if p_user = v_uid then
    raise exception 'AQS: you cannot change your own membership' using errcode = '42501';
  end if;
  if not v_pa and not authz.has_org_role(p_org, array['org_admin']::public.org_role[]) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;

  select id, status into v_mid, v_old
    from public.organization_memberships
   where org_id = p_org and user_id = p_user
   for update;
  if not found then
    raise exception 'AQS: that person is not a member';
  end if;
  if not v_pa and exists (select 1 from public.membership_roles where membership_id = v_mid and role = 'org_admin') then
    raise exception 'AQS: only a Platform Admin can change an org admin''s membership' using errcode = '42501';
  end if;
  if p_status = v_old then
    return;
  end if;
  if v_old = 'removed' then
    raise exception 'AQS: this person was removed; invite them again to bring them back';
  end if;

  update public.organization_memberships
     set status = p_status, status_changed_at = now()
   where id = v_mid;
  perform private.org_audit('membership.status', p_org, p_user, jsonb_build_object('from', v_old, 'to', p_status));
end;
$$;
