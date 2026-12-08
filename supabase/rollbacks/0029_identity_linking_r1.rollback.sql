-- ROLLBACK for migration 0029 (D33 redesign R1, identity linking).
-- Prepared 1 December 2026 for Owen; NOT a migration and never run automatically. Run only with
-- Owen's explicit authorisation, in one transaction, and only if 0029 is applied and must be undone.
-- 0029 replaces three functions and adds one helper; it stores nothing, so no data is lost.
-- After a rollback, D33 is back to its 0006/0015 form: only a verified Google identity proves an
-- address, and any identity from another provider blocks invitations and domain admission again.
begin;

-- 1. accept_invitation and preview_invitation exactly as 0006 created them
create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := private.require_active_user();
  v_inv        public.invitations;
  v_org_status public.organization_status;
  v_mid        uuid;
  v_mstatus    public.membership_status;
  v_cleared    text[];
begin
  if p_token is null or char_length(p_token) not between 32 and 200 then
    raise exception 'AQS: invalid invitation link';
  end if;

  select * into v_inv from public.invitations
   where token_hash = sha256(convert_to(p_token, 'UTF8'))
   for update;
  if not found then
    raise exception 'AQS: invalid invitation link';
  end if;

  -- D18 (replaces the 0004 account-email check): the signed-in account must hold a
  -- verified Google identity whose email matches the invitation. Checked before any
  -- status or expiry message, so the invitation's state is not revealed to anyone
  -- else who holds the token. Fail closed.
  if private.caller_verified_google_email() is distinct from lower(v_inv.email::text) then
    raise exception 'AQS: this invitation needs a verified Google account with the invited email' using errcode = '42501';
  end if;

  if v_inv.status <> 'pending' then
    raise exception 'AQS: this invitation is % and cannot be used', v_inv.status;
  end if;
  if v_inv.expires_at <= now() then
    raise exception 'AQS: this invitation has expired';
  end if;
  -- Nobody accepts an invitation they issued (owner decision; D17).
  if v_inv.invited_by = v_uid then
    raise exception 'AQS: you cannot accept an invitation you created' using errcode = '42501';
  end if;
  -- Authorized role: the inviter must still hold the authority to issue it.
  if not (private.person_is_platform_admin(v_inv.invited_by)
          or (v_inv.role <> 'org_admin' and private.person_is_org_admin(v_inv.invited_by, v_inv.org_id))) then
    raise exception 'AQS: the person who sent this invitation is no longer authorized; ask for a new invitation' using errcode = '42501';
  end if;

  select status into v_org_status from public.organizations where id = v_inv.org_id for update;
  if v_org_status = 'suspended' then
    raise exception 'AQS: the organization is suspended';
  end if;

  select id, status into v_mid, v_mstatus
    from public.organization_memberships
   where org_id = v_inv.org_id and user_id = v_uid
   for update;

  if not found then
    insert into public.organization_memberships (org_id, user_id, created_by)
    values (v_inv.org_id, v_uid, v_inv.invited_by)
    returning id into v_mid;
    perform private.org_audit('membership.create', v_inv.org_id, v_uid, jsonb_build_object('invitation_id', v_inv.id));
  elsif v_mstatus = 'suspended' then
    raise exception 'AQS: your membership is suspended; an administrator must lift the suspension first';
  elsif v_mstatus = 'removed' then
    -- C2: return with ONLY the invited role.
    select coalesce(array_agg(r.role::text order by r.role), '{}') into v_cleared
      from public.membership_roles r where r.membership_id = v_mid;
    delete from public.membership_roles where membership_id = v_mid;
    update public.organization_memberships
       set status = 'active', status_changed_at = now()
     where id = v_mid;
    perform private.org_audit('membership.reactivate', v_inv.org_id, v_uid,
      jsonb_build_object('invitation_id', v_inv.id, 'cleared_roles', v_cleared));
  end if;

  insert into public.membership_roles (membership_id, role, granted_by)
  values (v_mid, v_inv.role, v_inv.invited_by)
  on conflict (membership_id, role) do nothing;
  if found then
    perform private.org_audit('role.grant', v_inv.org_id, v_uid,
      jsonb_build_object('role', v_inv.role, 'invitation_id', v_inv.id));
  end if;

  update public.invitations
     set status = 'accepted', accepted_by = v_uid, accepted_at = now()
   where id = v_inv.id;
  perform private.org_audit('invitation.accept', v_inv.org_id, v_uid,
    jsonb_build_object('invitation_id', v_inv.id, 'role', v_inv.role));

  return v_mid;
end;
$$;

-- 3. preview_invitation: returns NOTHING unless the verified-identity rule passes ----
-- Signature and columns unchanged. email_matches is always true on any returned row
-- (D34, T3). Removing the column is a separate, later change.

create or replace function public.preview_invitation(p_token text)
returns table (organization_name text, role public.org_role, expires_at timestamptz, email_matches boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_active_user();
  if p_token is null or char_length(p_token) not between 32 and 200 then
    return;
  end if;
  return query
    select o.name, i.role, i.expires_at, true
      from public.invitations i
      join public.organizations o on o.id = i.org_id
     where i.token_hash = sha256(convert_to(p_token, 'UTF8'))
       and i.status = 'pending'
       and i.expires_at > now()
       and o.status <> 'suspended'
       -- D18: no row (no name, role or expiry) unless the verified-identity rule passes.
       and lower(i.email::text) = private.caller_verified_google_email();
end;
$$;

-- 4. Execute privileges: unchanged from 0004 section 6 and the 0005 interim -------

revoke execute on function
  public.preview_invitation(text),
  public.accept_invitation(text)
  from public, anon, service_role;

grant execute on function
  public.preview_invitation(text),
  public.accept_invitation(text)
  to authenticated;


-- 2. private.caller_verified_google_email() exactly as 0015 left it
create or replace function private.caller_verified_google_email()
returns text
language sql
stable
set search_path = ''
as $$
  select lower(i.identity_data ->> 'email')
    from auth.identities i
    join auth.users u on u.id = i.user_id
   where i.user_id = (select auth.uid())
     and i.provider = 'google'
     -- A1: the JSON boolean true only. The string "true" is refused.
     and i.identity_data -> 'email_verified' = 'true'::jsonb
     -- The identity's email must equal the current account email (case-insensitive only).
     and lower(i.identity_data ->> 'email') = lower(u.email)
     -- D33: gmail.com, or Workspace whose hd claim equals the email domain exactly (A2).
     -- 0015: hd may sit at the top level or under custom_claims (where Supabase Auth
     -- puts it); a non-string hd, or two hd values that disagree, is refused.
     and (
       split_part(lower(u.email), '@', 2) = 'gmail.com'
       or (
         jsonb_typeof(coalesce(i.identity_data -> 'hd', 'null'::jsonb)) in ('string', 'null')
         and jsonb_typeof(coalesce(i.identity_data -> 'custom_claims' -> 'hd', 'null'::jsonb)) in ('string', 'null')
         and coalesce(i.identity_data ->> 'hd', i.identity_data -> 'custom_claims' ->> 'hd') is not null
         and (
           i.identity_data ->> 'hd' is null
           or i.identity_data -> 'custom_claims' ->> 'hd' is null
           or lower(i.identity_data ->> 'hd') = lower(i.identity_data -> 'custom_claims' ->> 'hd')
         )
         and lower(coalesce(i.identity_data ->> 'hd', i.identity_data -> 'custom_claims' ->> 'hd'))
             = split_part(lower(u.email), '@', 2)
       )
     )
     -- D33 strict: any other Google identity of this account that is unverified or
     -- carries a different email blocks access.
     and not exists (
       select 1
         from auth.identities c
        where c.user_id = i.user_id
          and c.provider = 'google'
          and (
            c.identity_data -> 'email_verified' is distinct from 'true'::jsonb
            or lower(c.identity_data ->> 'email') is distinct from lower(u.email)
          )
     )
     -- Any identity from another provider (for example an email/password identity
     -- created earlier for the same address) blocks access. Fail closed.
     and not exists (
       select 1
         from auth.identities x
        where x.user_id = i.user_id
          and x.provider <> 'google'
     )
   limit 1;
$$;
comment on function private.caller_verified_google_email() is
  'D33: the caller''s verified Google email (Gmail, or Workspace with matching hd, read from the top level or custom_claims; 0015), or no row. Fail closed. Not callable by client roles.';

revoke execute on function private.caller_verified_google_email()
  from public, anon, authenticated, service_role;

-- 3. The helper 0029 added
drop function private.caller_verified_email(text);

-- Remove the migration-history row, like the earlier rollbacks (P10 review 2 Dec, L4).
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    delete from supabase_migrations.schema_migrations where version = '20261201120000';
  end if;
end $$;
commit;
