-- Rollback of 0034: restores 0032's youtube_disconnect exactly (which fails through the API; see 0034).
-- No data change. Privileges are kept by create or replace.
begin;

create or replace function public.youtube_disconnect() returns void
language plpgsql security definer set search_path = '' as $$
declare v_vault uuid;
begin
  perform private.require_platform_admin();
  select refresh_token_vault_id into v_vault from private.youtube_connection for update;
  update private.youtube_connection
     set status = 'disconnected', refresh_token_vault_id = null, last_error = null;
  if v_vault is not null then
    perform vault.update_secret(v_vault, 'revoked');   -- the token is overwritten; the row stays for the audit trail
  end if;
  perform private.org_audit('youtube.disconnect', null, null, '{}'::jsonb);
end $$;

commit;
