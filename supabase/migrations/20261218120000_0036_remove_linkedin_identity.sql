-- =============================================================================
-- 0036: invitations no longer accept a LinkedIn identity (AQS-SEC-17).
--
-- Why: D42 was amended on 15 December 2026 (owner decision): LinkedIn sign-in is removed and the approved
-- methods are Google and email with a password. 0029's private.caller_verified_email('invitation') still
-- treats a verified linkedin_oidc identity as proof of the invited address. The branch is unreachable
-- while the LinkedIn provider is disabled in Supabase Auth, but it would come back silently if the
-- provider were ever re-enabled. The security audit (16 December 2026) recorded it as AQS-SEC-17.
--
-- What changes: private.caller_verified_email is re-created from 0029 with one edit only. For learner
-- invitations the non-Google identity that can prove the address is now 'email' alone (was
-- 'linkedin_oidc', 'email'). Google rules (D33), staff invitations (Google only, D42 final) and domain
-- admission (D40) are unchanged, as are the signature, invoker rights and privileges.
-- No migration 0001-0035 is edited. Rollback: supabase/rollbacks/0036_remove_linkedin_identity.rollback.sql.
-- =============================================================================

create or replace function private.caller_verified_email(p_purpose text)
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
            -- Email with a password: learner invitations only (the token was delivered to that mailbox).
            -- Staff invitations ('staff_invitation': instructor, org_admin) stay Google-only (D42 final).
            -- Apple (D42, 7 December 2026) and LinkedIn (D42 amended, 15 December 2026) are excluded: such an
            -- identity proves nothing.
            or (p_purpose = 'invitation' and i.provider = 'email')
          )
     )
     -- Owen's R1 amendments (1 December 2026): an unverified secondary identity does not block an
     -- otherwise independently verified identity, and an identity with a different email proves nothing
     -- about this address (linking such identities needs a secure linking or account-recovery process).
     ;
$$;
comment on function private.caller_verified_email(text) is
  'D33 redesign R1 (0029), LinkedIn removed (0036, AQS-SEC-17): the caller''s proven email for invitations or domain admission, or null. Fail closed. Not callable by client roles.';
revoke execute on function private.caller_verified_email(text) from public, anon, authenticated, service_role;
