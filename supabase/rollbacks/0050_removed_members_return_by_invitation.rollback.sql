-- Rollback of 0050: restores 0003's public.set_membership_status (a removed membership can be set active again). No data change.
begin;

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

  update public.organization_memberships
     set status = p_status, status_changed_at = now()
   where id = v_mid;
  perform private.org_audit('membership.status', p_org, p_user, jsonb_build_object('from', v_old, 'to', p_status));
end;
$$;

commit;
