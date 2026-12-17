-- =============================================================================
-- pgTAP tests for migration 0029 (D33 redesign R1, identity linking). Synthetic data only.
-- Proves the rules in a throwaway database; email identity_data must still be checked on staging (P7). Apple is
-- permanently excluded (D42 final, 7 December 2026): the Apple fixture proves an Apple identity is never accepted.
-- Replaces 037 (which recorded the pre-R1 rule) and keeps its still-valid checks.
-- =============================================================================

begin;
create extension if not exists pgtap with schema extensions;

do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure
      from pg_proc p
      join pg_depend d on d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
      join pg_extension e on e.oid = d.refobjid and e.extname = 'pgtap'
  loop
    execute format('grant execute on function %s to anon, authenticated, service_role', f);
  end loop;
end $$;

select plan(33);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000008a0', 'pa8@example.test', '{}'),
  ('00000000-0000-4000-8000-0000000008a1', 'li.person@northgate.test', '{"name":"LinkedIn Person","full_name":"LinkedIn Person"}'),   -- LinkedIn only
  ('00000000-0000-4000-8000-0000000008a2', 'apple.person@example.test', '{}'),  -- Apple only (excluded provider, D42 final: must prove nothing)
  ('00000000-0000-4000-8000-0000000008a3', 'pw.person@example.test', '{"full_name":"Email Person"}'),     -- email only, confirmed
  ('00000000-0000-4000-8000-0000000008a4', 'pw.unconfirmed@example.test', '{}'),-- email only, NOT confirmed
  ('00000000-0000-4000-8000-0000000008a5', 'staff@northgate.test', '{}'),       -- Workspace + LinkedIn
  ('00000000-0000-4000-8000-0000000008a6', 'planted@gmail.com', '{}'),          -- Google + planted unverified email identity
  ('00000000-0000-4000-8000-0000000008a7', 'other.addr@gmail.com', '{}'),       -- Google + LinkedIn with a DIFFERENT address
  ('00000000-0000-4000-8000-0000000008a8', 'member@northgate.test', '{}');      -- existing member who later adds LinkedIn

select private.grant_platform_admin('00000000-0000-4000-8000-0000000008a0', 'AQS Owner (R1 test)', 'Inviter for R1 tests');

insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at) values
  (gen_random_uuid(), 'li-8a1', '00000000-0000-4000-8000-0000000008a1', '{"sub":"li-8a1","email":"li.person@northgate.test","email_verified":true}', 'linkedin_oidc', now(), now(), now()),
  (gen_random_uuid(), 'ap-8a2', '00000000-0000-4000-8000-0000000008a2', '{"sub":"ap-8a2","email":"apple.person@example.test","email_verified":true}', 'apple', now(), now(), now()),
  (gen_random_uuid(), '00000000-0000-4000-8000-0000000008a3', '00000000-0000-4000-8000-0000000008a3', '{"sub":"00000000-0000-4000-8000-0000000008a3","email":"pw.person@example.test","email_verified":true}', 'email', now(), now(), now()),
  (gen_random_uuid(), '00000000-0000-4000-8000-0000000008a4', '00000000-0000-4000-8000-0000000008a4', '{"sub":"00000000-0000-4000-8000-0000000008a4","email":"pw.unconfirmed@example.test","email_verified":false}', 'email', now(), now(), now()),
  (gen_random_uuid(), 'g-8a5', '00000000-0000-4000-8000-0000000008a5', '{"sub":"g-8a5","email":"staff@northgate.test","email_verified":true,"hd":"northgate.test"}', 'google', now(), now(), now()),
  (gen_random_uuid(), 'li-8a5', '00000000-0000-4000-8000-0000000008a5', '{"sub":"li-8a5","email":"staff@northgate.test","email_verified":true}', 'linkedin_oidc', now(), now(), now()),
  (gen_random_uuid(), 'g-8a6', '00000000-0000-4000-8000-0000000008a6', '{"sub":"g-8a6","email":"planted@gmail.com","email_verified":true}', 'google', now(), now(), now()),
  (gen_random_uuid(), '00000000-0000-4000-8000-0000000008a6', '00000000-0000-4000-8000-0000000008a6', '{"sub":"00000000-0000-4000-8000-0000000008a6","email":"planted@gmail.com","email_verified":false}', 'email', now(), now(), now()),
  (gen_random_uuid(), 'g-8a7', '00000000-0000-4000-8000-0000000008a7', '{"sub":"g-8a7","email":"other.addr@gmail.com","email_verified":true}', 'google', now(), now(), now()),
  (gen_random_uuid(), 'li-8a7', '00000000-0000-4000-8000-0000000008a7', '{"sub":"li-8a7","email":"someone.else@corp.test","email_verified":true}', 'linkedin_oidc', now(), now(), now()),
  (gen_random_uuid(), 'g-8a8', '00000000-0000-4000-8000-0000000008a8', '{"sub":"g-8a8","email":"member@northgate.test","email_verified":true,"hd":"northgate.test"}', 'google', now(), now(), now());

insert into public.organizations (id, name, slug, status, created_by, activated_at) values
  ('00000000-0000-4000-8000-0000000008f0', 'R1 Test Org', 'r1-test-org', 'active', '00000000-0000-4000-8000-0000000008a0', now());
insert into private.organization_domains (org_id, domain, verified_at, admission_enabled, created_by) values
  ('00000000-0000-4000-8000-0000000008f0', 'northgate.test', now(), true, '00000000-0000-4000-8000-0000000008a0');

insert into public.invitations (org_id, email, role, token_hash, invited_by) values
  ('00000000-0000-4000-8000-0000000008f0', 'li.person@northgate.test', 'learner', sha256(convert_to('token-r1-lnkd-0123456789abcdefghijklmnopq', 'UTF8')), '00000000-0000-4000-8000-0000000008a0'),
  ('00000000-0000-4000-8000-0000000008f0', 'apple.person@example.test', 'learner', sha256(convert_to('token-r1-appl-0123456789abcdefghijklmnopq', 'UTF8')), '00000000-0000-4000-8000-0000000008a0'),
  ('00000000-0000-4000-8000-0000000008f0', 'pw.person@example.test', 'learner', sha256(convert_to('token-r1-pwok-0123456789abcdefghijklmnopq', 'UTF8')), '00000000-0000-4000-8000-0000000008a0'),
  ('00000000-0000-4000-8000-0000000008f0', 'pw.unconfirmed@example.test', 'learner', sha256(convert_to('token-r1-pwno-0123456789abcdefghijklmnopq', 'UTF8')), '00000000-0000-4000-8000-0000000008a0'),
  ('00000000-0000-4000-8000-0000000008f0', 'planted@gmail.com', 'learner', sha256(convert_to('token-r1-plnt-0123456789abcdefghijklmnopq', 'UTF8')), '00000000-0000-4000-8000-0000000008a0'),
  ('00000000-0000-4000-8000-0000000008f0', 'other.addr@gmail.com', 'learner', sha256(convert_to('token-r1-othr-0123456789abcdefghijklmnopq', 'UTF8')), '00000000-0000-4000-8000-0000000008a0'),
  ('00000000-0000-4000-8000-0000000008f0', 'someone.else@corp.test', 'learner', sha256(convert_to('token-r1-diff-0123456789abcdefghijklmnopq', 'UTF8')), '00000000-0000-4000-8000-0000000008a0'),
  ('00000000-0000-4000-8000-0000000008f0', 'li.person@northgate.test', 'instructor', sha256(convert_to('token-r1-wrng-0123456789abcdefghijklmnopq', 'UTF8')), '00000000-0000-4000-8000-0000000008a0');

-- 1-2. The helpers stay closed to clients
select ok(not has_function_privilege('authenticated', 'private.caller_verified_email(text)', 'EXECUTE'), 'clients cannot call the new helper');
select ok((select not prosecdef from pg_proc where oid = 'private.caller_verified_email(text)'::regprocedure), 'the new helper is SECURITY INVOKER');

set local role authenticated;

-- 3-8. Invitations: any approved provider that proves the invited address
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a1","role":"authenticated"}', true);
select is((select count(*)::int from public.preview_invitation('token-r1-lnkd-0123456789abcdefghijklmnopq')), 0, 'LinkedIn is excluded (D42 amended 15 Dec, 0036): a verified LinkedIn account cannot preview its own invitation');
select throws_ok($$ select public.accept_invitation('token-r1-lnkd-0123456789abcdefghijklmnopq') $$, '42501', null, 'LinkedIn is excluded (0036): a verified LinkedIn account cannot accept its own invitation');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a2","role":"authenticated"}', true);
select throws_ok($$ select public.accept_invitation('token-r1-appl-0123456789abcdefghijklmnopq') $$, '42501', null, 'Apple is excluded (D42 final): an Apple identity cannot accept, even for its own address');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a3","role":"authenticated"}', true);
select lives_ok($$ select public.accept_invitation('token-r1-pwok-0123456789abcdefghijklmnopq') $$, 'a confirmed email account accepts its own invitation');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a4","role":"authenticated"}', true);
select throws_ok($$ select public.accept_invitation('token-r1-pwno-0123456789abcdefghijklmnopq') $$, '42501', null, 'an unconfirmed email account cannot accept');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a3","role":"authenticated"}', true);
select throws_ok($$ select public.accept_invitation('token-r1-appl-0123456789abcdefghijklmnopq') $$, '42501', null, 'a verified account cannot accept someone else''s invitation');

-- 9-11. Linking another provider no longer removes eligibility; amendment (a)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a7","role":"authenticated"}', true);
select lives_ok($$ select public.accept_invitation('token-r1-othr-0123456789abcdefghijklmnopq') $$, 'a Google account with a linked LinkedIn identity (different address) still accepts');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a6","role":"authenticated"}', true);
select is((select count(*)::int from public.preview_invitation('token-r1-plnt-0123456789abcdefghijklmnopq')), 1, 'amendment (a): an unverified secondary identity does not block the verified one (preview)');
select lives_ok($$ select public.accept_invitation('token-r1-plnt-0123456789abcdefghijklmnopq') $$, 'amendment (a): nor acceptance');

-- 12-15. Domain admission (D40) stays Google Workspace only, but a linked identity no longer blocks it
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a5","role":"authenticated"}', true);
select is(public.claim_domain_membership() ->> 'status', 'joined', 'a Workspace staff account with a linked LinkedIn identity is admitted');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a1","role":"authenticated"}', true);
select is(public.claim_domain_membership() ->> 'status', 'not_eligible', 'a LinkedIn-only account is never admitted by domain (it joined only through its invitation)');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a3","role":"authenticated"}', true);
select is(public.claim_domain_membership() ->> 'status', 'not_eligible', 'an email-only account is never admitted by domain');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a2","role":"authenticated"}', true);
select is(public.claim_domain_membership() ->> 'status', 'not_eligible', 'an Apple (excluded) identity is never admitted by domain');

-- 16-18. An existing membership is not removed or changed when a provider is added
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a8","role":"authenticated"}', true);
select is(public.claim_domain_membership() ->> 'status', 'joined', 'member joins with Google Workspace');
reset role;
insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at) values
  (gen_random_uuid(), 'li-8a8', '00000000-0000-4000-8000-0000000008a8', '{"sub":"li-8a8","email":"member@northgate.test","email_verified":true}', 'linkedin_oidc', now(), now(), now());
select is((select status::text from public.organization_memberships where user_id = '00000000-0000-4000-8000-0000000008a8'), 'active',
  'after adding LinkedIn, the membership is still active');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a8","role":"authenticated"}', true);
select is(public.claim_domain_membership() ->> 'status', 'already_member', 'and the account is still recognised as a member');

-- 19-20. Roles are still enforced independently: the invited role is what is granted, nothing more
reset role;
select is((select count(*)::int from public.membership_roles r join public.organization_memberships m on m.id = r.membership_id
            where m.user_id = '00000000-0000-4000-8000-0000000008a3'), 1, 'the email member has exactly the invited role');
select is((select count(*)::int from public.organization_memberships where user_id = '00000000-0000-4000-8000-0000000008a1'), 0,
  'LinkedIn is excluded (0036): the LinkedIn-only account never became a member');
select ok(not exists (select 1 from public.platform_admins where user_id in
            ('00000000-0000-4000-8000-0000000008a1', '00000000-0000-4000-8000-0000000008a2', '00000000-0000-4000-8000-0000000008a3', '00000000-0000-4000-8000-0000000008a5')),
  'no sign-in method grants platform admin');

-- 21-25. Carried over from 037 (P7, LinkedIn replaces Facebook): profiles and accounts without an email
select is((select full_name from public.profiles where id = '00000000-0000-4000-8000-0000000008a1'), 'LinkedIn Person',
  'a LinkedIn (OIDC) account gets a profile with its name');
select is((select full_name from public.profiles where id = '00000000-0000-4000-8000-0000000008a3'), 'Email Person',
  'an email/password account gets a profile with its name');
select is((select full_name from public.profiles where id = '00000000-0000-4000-8000-0000000008a2'), '',
  'an account without a name gets a profile with an empty name');
select throws_ok($$ insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000008a9', null) $$, '23502', null,
  'an account without an email address is still refused (0002, unchanged)');
select is((select count(*)::int from public.profiles where id = '00000000-0000-4000-8000-0000000008a9'), 0,
  'and no profile is created for it');

-- 26-28. Amendment (b): an identity with a different email proves nothing for that address
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a7","role":"authenticated"}', true);
select is((select count(*)::int from public.preview_invitation('token-r1-diff-0123456789abcdefghijklmnopq')), 0,
  'amendment (b): a linked LinkedIn identity with another address does not reveal that address''s invitation');
select throws_ok($$ select public.accept_invitation('token-r1-diff-0123456789abcdefghijklmnopq') $$, '42501',
  'AQS: this invitation needs a verified account with the invited email',
  'amendment (b): nor accept it (that needs secure linking or account recovery, not an identity row)');
reset role;
select is((select status::text from public.invitations where email = 'someone.else@corp.test'), 'pending',
  'amendment (b): the invitation stays pending');

-- D42 final (7 December 2026): staff invitations are Google-only; LinkedIn and email are learner-only.
reset role;
insert into public.invitations (org_id, email, role, token_hash, invited_by) values
  ('00000000-0000-4000-8000-0000000008f0', 'pw.person@example.test', 'instructor', sha256(convert_to('token-r1-pwst-0123456789abcdefghijklmnopq', 'UTF8')), '00000000-0000-4000-8000-0000000008a0'),
  ('00000000-0000-4000-8000-0000000008f0', 'staff@northgate.test', 'instructor', sha256(convert_to('token-r1-gwst-0123456789abcdefghijklmnopq', 'UTF8')), '00000000-0000-4000-8000-0000000008a0');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a1","role":"authenticated"}', true);
select is((select count(*)::int from public.preview_invitation('token-r1-wrng-0123456789abcdefghijklmnopq')), 0, 'D42 final: a LinkedIn-only account cannot even preview a staff invitation');
select throws_ok($$ select public.accept_invitation('token-r1-wrng-0123456789abcdefghijklmnopq') $$, '42501', null, 'D42 final: a LinkedIn-only account cannot accept a staff (instructor) invitation');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a3","role":"authenticated"}', true);
select throws_ok($$ select public.accept_invitation('token-r1-pwst-0123456789abcdefghijklmnopq') $$, '42501', null, 'D42 final: an email/password account cannot accept a staff invitation');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000008a5","role":"authenticated"}', true);
select lives_ok($$ select public.accept_invitation('token-r1-gwst-0123456789abcdefghijklmnopq') $$, 'D42 final: a verified Google Workspace account accepts its staff invitation');
reset role;

select * from finish();
rollback;
