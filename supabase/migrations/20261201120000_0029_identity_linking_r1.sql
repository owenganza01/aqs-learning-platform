-- =============================================================================
-- Migration 0029: identity linking without losing access (D33 redesign R1).
-- Authored by Claude under Owen's authorisation of 2 December 2026. Owen approved R1 and its two security
-- amendments on 1 December 2026; both are included below.
-- Not applied anywhere. Needs Owen's written SQL approval before merge (A-19); order: after 0028.
-- Rollback: supabase/rollbacks/0029_identity_linking_r1.rollback.sql.
--
-- What changes (owner requirements of 1 December 2026, decisions D42):
--   1. New helper private.caller_verified_email(p_purpose):
--        'invitation'       -> the account email when one identity of the account proves it:
--                              Google (D33 Gmail/Workspace rules, unchanged), or LinkedIn (OIDC)
--                              or email, each with email_verified = JSON true and the same address.
--        'staff_invitation' -> Google only (D33 Gmail/Workspace rules): staff invitations are Google-only
--                              (D42 final decision, 7 December 2026). 'invitation' is used for learner invitations.
--        'domain_admission' -> D40 rule unchanged: a verified Google Workspace identity with matching hd.
--      Owen's two R1 security amendments (approved 1 December 2026):
--        (a) an unverified secondary identity does not, by itself, block an otherwise independently
--            verified identity;
--        (b) an identity with a different email is never treated as the same person: it proves nothing
--            for this address. Joining such identities needs a secure linking or account-recovery process.
--      Kept: exact verified-email matching for invitations; Google Workspace (hd) for automatic
--      company-domain admission.
--   2. private.caller_verified_google_email() keeps its name and signature (0022 calls it) and becomes
--      caller_verified_email('domain_admission').
--   3. accept_invitation and preview_invitation are re-created from 0006 with two edits only:
--      the helper call, and the refusal text no longer says "Google".
-- Memberships, roles, organisation status, expiry and revocation checks are unchanged.
-- =============================================================================

create function private.caller_verified_email(p_purpose text)
returns text
language sql
stable
set search_path = ''
as $$
  select lower(u.email)
    from auth.users u
   where u.id = (select auth.uid())
     and p_purpose in ('invitation', 'staff_invitation', 'domain_admission')
     and coalesce(u.email, '') <> ''
     -- At least one identity proves the account email for this purpose.
     and exists (
       select 1
         from auth.identities i
        where i.user_id = u.id
          and i.identity_data -> 'email_verified' = 'true'::jsonb
          and lower(i.identity_data ->> 'email') = lower(u.email)
          and (
            -- Google: unchanged D33 rules (0006, 0015). Gmail, or Workspace with a matching hd.
            (i.provider = 'google' and (
               (p_purpose in ('invitation', 'staff_invitation') and split_part(lower(u.email), '@', 2) = 'gmail.com')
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
            ))
            -- Other approved providers: learner invitations only (the token was delivered to that mailbox).
            -- Staff invitations ('staff_invitation': instructor, org_admin) stay Google-only (D42 final).
            -- Apple is permanently excluded from AQS (D42, final decision 7 December 2026): an Apple
            -- identity proves nothing.
            or (p_purpose = 'invitation' and i.provider in ('linkedin_oidc', 'email'))
          )
     )
     -- Owen's R1 amendments (1 December 2026): an unverified secondary identity does not block an
     -- otherwise independently verified identity, and an identity with a different email proves nothing
     -- about this address (linking such identities needs a secure linking or account-recovery process).
     ;
$$;
comment on function private.caller_verified_email(text) is
  'D33 redesign R1 (0029): the caller''s proven email for invitations or domain admission, or null. Fail closed. Not callable by client roles.';
revoke execute on function private.caller_verified_email(text) from public, anon, authenticated, service_role;

create or replace function private.caller_verified_google_email()
returns text
language sql
stable
set search_path = ''
as $$ select private.caller_verified_email('domain_admission') $$;
comment on function private.caller_verified_google_email() is
  'D40 domain admission (D33 redesign R1, 0029): verified Google Workspace identity with matching hd; other identities no longer block.';
revoke execute on function private.caller_verified_google_email() from public, anon, authenticated, service_role;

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

  -- D18, redesigned (R1): the signed-in account must hold a verified identity of an
  -- approved provider whose email matches the invitation. Checked before any
  -- status or expiry message, so the invitation's state is not revealed to anyone
  -- else who holds the token. Fail closed.
  -- D42 final (7 December 2026): staff invitations (any role but learner) are Google-only.
  if private.caller_verified_email(case when v_inv.role = 'learner' then 'invitation' else 'staff_invitation' end)
     is distinct from lower(v_inv.email::text) then
    raise exception 'AQS: this invitation needs a verified account with the invited email' using errcode = '42501';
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
       and lower(i.email::text) = private.caller_verified_email(
             case when i.role = 'learner' then 'invitation' else 'staff_invitation' end);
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

