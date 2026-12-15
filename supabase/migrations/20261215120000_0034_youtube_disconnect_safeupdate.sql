-- =============================================================================
-- 0034: public.youtube_disconnect works through the API (staging finding D-4, 15 December 2026).
--
-- Why: Supabase loads the safeupdate extension for the API role (authenticator). It refuses an UPDATE or
-- DELETE without a WHERE clause, including one inside a security definer function. 0032's
-- youtube_disconnect updated the one-row private.youtube_connection without a WHERE, so "Disconnect"
-- on /admin/youtube always failed ("Something went wrong"), although the same call succeeds in the SQL
-- editor and in the sandbox tests (neither loads safeupdate).
--
-- What it does: the same function, with `where id` (the table's primary key is the boolean true, so this
-- matches exactly its one row). Behaviour, privileges and the audit entry are unchanged.
-- A repository test (tests/unit/sql-safeupdate.test.mjs) now refuses any new UPDATE or DELETE without a WHERE.
-- Rollback: supabase/rollbacks/0034_youtube_disconnect_safeupdate.rollback.sql (restores 0032's text).
-- =============================================================================

create or replace function public.youtube_disconnect() returns void
language plpgsql security definer set search_path = '' as $$
declare v_vault uuid;
begin
  perform private.require_platform_admin();
  select refresh_token_vault_id into v_vault from private.youtube_connection where id for update;
  update private.youtube_connection
     set status = 'disconnected', refresh_token_vault_id = null, last_error = null
   where id;
  if v_vault is not null then
    perform vault.update_secret(v_vault, 'revoked');   -- the token is overwritten; the row stays for the audit trail
  end if;
  perform private.org_audit('youtube.disconnect', null, null, '{}'::jsonb);
end $$;
