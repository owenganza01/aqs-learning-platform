-- =============================================================================
-- 0048 (decision D46, content and names): a Platform Admin can correct an organization's name.
--
-- Platform Admins name an organization when they create it (0003), and until now nobody could correct a
-- spelling mistake or follow a change of company name.
--
--   * public.rename_organization(p_org uuid, p_name text): Platform Admins only, like creating and activating.
--     The table's own rule still decides the length (2 to 200 characters). Audited with the old and new name.
--   * Only the name changes. The web address (slug) stays, so no link breaks. Certificates already issued
--     keep the organization name printed on them, because they store their own copy (0026).
--
-- Rollback: supabase/rollbacks/0048_rename_organization.rollback.sql.
-- =============================================================================
create function public.rename_organization(p_org uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_platform_admin();
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_old  text;
begin
  select name into v_old from public.organizations where id = p_org for update;
  if not found then
    raise exception 'AQS: no such organization' using errcode = '22023';
  end if;
  if char_length(v_name) not between 2 and 200 then
    raise exception 'AQS: an organization name has 2 to 200 characters' using errcode = '22023';
  end if;
  if v_name = v_old then
    return;
  end if;
  update public.organizations set name = v_name where id = p_org;
  perform private.org_audit('organization.rename', p_org, null, jsonb_build_object('from', v_old, 'to', v_name));
end;
$$;
comment on function public.rename_organization(uuid, text) is
  '0048: correct an organization''s name. Platform Admins only; audited. The slug and issued certificates do not change.';
revoke execute on function public.rename_organization(uuid, text) from public, anon, service_role;
grant execute on function public.rename_organization(uuid, text) to authenticated;
