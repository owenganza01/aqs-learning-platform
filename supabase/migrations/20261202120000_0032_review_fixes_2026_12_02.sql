-- =============================================================================
-- 0032: fixes from the independent reviews of 2 December 2026 (P10 review of the 23 Nov code; A-20 review
-- of 0028-0031). Authored by Claude under Owen's authorisation of 2 December 2026. Not applied anywhere.
-- Needs Owen's written SQL approval before merge (A-19). Rollback: supabase/rollbacks/0032_review_fixes_2026_12_02.rollback.sql
--   L1  organisation requests: beyond the global cap a request is stored but its emails are held
--       (no refusal); a far higher ceiling still refuses. New column emails_held_at.
--   L2  email and certificate results: a run that lost its claim can no longer record a result or mint an
--       invitation link (optional p_attempt on email_mark_failed, issue_invitation_token_for_email and
--       record_certificate_result; the Edge Functions pass the attempt they claimed).
--   L3  certificate-template files never registered are cleaned up like other orphaned files (0017).
-- =============================================================================

-- L1 -----------------------------------------------------------------------------------------------------
alter table private.organization_requests add column emails_held_at timestamptz;
comment on column private.organization_requests.emails_held_at is
  '0032: set when the request arrived beyond the global hourly cap; its confirmation and operations emails were not sent.';

create or replace function private.submit_organization_request(p_request jsonb, p_ip_hash text, p_documents jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_name      text := private.request_text(p_request, 'organization_name');
  v_type      text := private.request_text(p_request, 'organization_type');
  v_desc      text := private.request_text(p_request, 'organization_description');
  v_address   text := private.request_text(p_request, 'address');
  v_country   text := private.request_text(p_request, 'country');
  v_website   text := private.request_text(p_request, 'website');
  v_cname     text := private.request_text(p_request, 'contact_name');
  v_cemail    text := lower(private.request_text(p_request, 'contact_email'));
  v_crole     text := private.request_text(p_request, 'contact_role');
  v_cphone    text := private.request_text(p_request, 'contact_phone');
  v_rname     text := private.request_text(p_request, 'representative_name');
  v_rtitle    text := private.request_text(p_request, 'representative_title');
  v_range     text := private.request_text(p_request, 'learner_range');
  v_needs     text := private.request_text(p_request, 'training_needs');
  v_wants     jsonb := p_request -> 'wants_domain_admission';
  v_domain    text := lower(private.request_text(p_request, 'email_domain'));
  v_terms     jsonb := p_request -> 'terms_accepted';
  v_tversion  text := private.request_text(p_request, 'terms_version');
  -- Review finding 3 (23 Nov 2026): the form of 0021 (no form_version) stays accepted with 0021's rules, so
  -- applying this migration before the new organisation-request function and the new frontend are live never
  -- breaks the form people are using. The new form sends form_version 2 and gets every 0025 check.
  v_legacy    boolean := not (p_request ? 'form_version');
  v_admins_in jsonb;
  v_admin_list extensions.citext[] := '{}';
  v_admins    jsonb := '[]'::jsonb;
  v_docs      jsonb := coalesce(p_documents, '[]'::jsonb);
  v_doc_out   jsonb := '[]'::jsonb;
  v_item      jsonb;
  v_email     text;
  v_count     bigint;
  v_held      boolean;
  v_aname     text;
  v_id        uuid;
  v_doc_id    uuid;
  v_ext       text;
  v_ref       text;
begin
  if p_request is null or jsonb_typeof(p_request) <> 'object' then
    raise exception 'AQS: the request must be an object' using errcode = '22023';
  end if;
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'AQS: a hashed caller address is required' using errcode = '22023';
  end if;
  if not v_legacy and (p_request -> 'form_version') is distinct from '2'::jsonb then
    raise exception 'AQS: form_version: this form version is not supported; reload the page' using errcode = '22023';
  end if;
  if v_legacy then
    -- The 0021 form had none of these fields and no documents; whatever is sent for them is ignored.
    v_desc := null; v_address := null; v_rname := null; v_rtitle := null; v_tversion := null;
    if jsonb_typeof(coalesce(p_documents, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_documents, '[]'::jsonb)) > 0 then
      raise exception 'AQS: documents: reload the page to attach documents' using errcode = '22023';
    end if;
  end if;

  -- P10 L1: one caller address at a time (as 0022 does per person), then one submission at a time
  -- across all callers, so neither the per-address counts nor the global cap nor the duplicate check
  -- can be raced. Volume is tiny; the global lock costs nothing. Always taken in this order.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('aqs.org_request:' || p_ip_hash, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('aqs.org_request:all', 0));

  -- Limits (attempt rows older than a day are removed first):
  --   per address hash: 5 stored requests an hour, 20 a day (0021), and 20 attempts of any outcome an
  --   hour (0025: refused submissions reported by the Edge Function count too);
  --   all callers together: 30 stored requests an hour (0025, P10 M1: no header trick floods the queue).
  delete from private.organization_request_attempts where attempted_at < now() - interval '1 day';
  if (select count(*) from private.organization_request_attempts
       where ip_hash = p_ip_hash and outcome = 'stored' and attempted_at > now() - interval '1 hour') >= 5
     or (select count(*) from private.organization_request_attempts where ip_hash = p_ip_hash and outcome = 'stored') >= 20
     or (select count(*) from private.organization_request_attempts
          where ip_hash = p_ip_hash and attempted_at > now() - interval '1 hour') >= 20 then
    raise exception 'AQS: too many requests from this connection; try again later' using errcode = '54000';
  end if;
  -- 0032 (P10 review 2 Dec, L1): the global cap no longer turns real applicants away. Beyond 30 stored
  -- requests an hour from all callers, a request is still stored but held: no email goes to the address
  -- typed into the form and none to the operations inbox, so a flood can neither block applicants nor
  -- send AQS email. Platform Admins see every request in the queue as usual. Only a far higher ceiling
  -- (300 an hour) still refuses, to protect the database.
  v_count := (select count(*) from private.organization_request_attempts
               where outcome = 'stored' and attempted_at > now() - interval '1 hour');
  if v_count >= 300 then
    raise exception 'AQS: the request service is busy; try again later' using errcode = '54000';
  end if;
  v_held := v_count >= 30;

  if v_name is null or char_length(v_name) not between 2 and 200 then
    raise exception 'AQS: organization_name: enter your organisation''s name (2 to 200 characters)' using errcode = '22023';
  end if;
  if v_type is null or v_type not in ('company', 'nonprofit', 'government', 'education', 'training_provider', 'other') then
    raise exception 'AQS: organization_type: choose the type of organisation' using errcode = '22023';
  end if;
  if not v_legacy and (v_desc is null or char_length(v_desc) not between 10 and 1000) then
    raise exception 'AQS: organization_description: describe your organisation and why you want a workspace (10 to 1,000 characters)' using errcode = '22023';
  end if;
  if not v_legacy and (v_address is null or char_length(v_address) not between 5 and 300) then
    raise exception 'AQS: address: enter your organisation''s address (5 to 300 characters)' using errcode = '22023';
  end if;
  if v_country is null or char_length(v_country) not between 2 and 100 then
    raise exception 'AQS: country: enter the country' using errcode = '22023';
  end if;
  if v_website is not null and not private.valid_website(v_website) then
    raise exception 'AQS: website: enter a web address starting with http:// or https://' using errcode = '22023';
  end if;
  if v_cname is null or char_length(v_cname) not between 2 and 200 then
    raise exception 'AQS: contact_name: enter your full name' using errcode = '22023';
  end if;
  if v_cemail is null or char_length(v_cemail) > 254 or v_cemail !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'AQS: contact_email: enter a valid work email address' using errcode = '22023';
  end if;
  if v_crole is null or char_length(v_crole) not between 2 and 120 then
    raise exception 'AQS: contact_role: enter your role' using errcode = '22023';
  end if;
  if v_cphone is not null and not (case when v_legacy
                                        then char_length(v_cphone) between 6 and 40 and v_cphone ~ '^[0-9+() .-]+$'   -- 0021's rule
                                        else private.valid_phone(v_cphone) end) then
    raise exception 'AQS: contact_phone: enter a phone number with 7 to 15 digits, for example +250 788 123 456' using errcode = '22023';
  end if;
  if not v_legacy and (v_rname is null or char_length(v_rname) not between 2 and 200) then
    raise exception 'AQS: representative_name: enter the name of the person authorised to act for the organisation' using errcode = '22023';
  end if;
  if not v_legacy and (v_rtitle is null or char_length(v_rtitle) not between 2 and 120) then
    raise exception 'AQS: representative_title: enter their job title' using errcode = '22023';
  end if;
  if v_range is null or v_range not in ('1-25', '26-100', '101-500', '501-2000', '2000+') then
    raise exception 'AQS: learner_range: choose the approximate number of learners' using errcode = '22023';
  end if;
  if v_needs is not null and char_length(v_needs) > 1000 then
    raise exception 'AQS: training_needs: keep this to 1,000 characters' using errcode = '22023';
  end if;
  if v_wants is null or jsonb_typeof(v_wants) <> 'boolean' then
    raise exception 'AQS: wants_domain_admission: answer yes or no' using errcode = '22023';
  end if;
  if (v_wants)::boolean then
    if v_domain is null or char_length(v_domain) not between 4 and 253
       or v_domain !~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$' then
      raise exception 'AQS: email_domain: enter your organisation''s email domain, for example example.org' using errcode = '22023';
    end if;
  else
    v_domain := null;
  end if;

  -- Administrators: [{"name", "email"}] (0025) or the 0021 list of addresses; one to three, distinct.
  if p_request ? 'proposed_admins' then
    v_admins_in := p_request -> 'proposed_admins';
  else
    v_admins_in := coalesce(p_request -> 'proposed_admin_emails', '[]'::jsonb);
    if jsonb_typeof(v_admins_in) = 'array' then
      select coalesce(jsonb_agg(jsonb_build_object('name', null, 'email', e.value) order by e.ordinality), '[]'::jsonb)
        into v_admins_in
        from jsonb_array_elements(v_admins_in) with ordinality e;
    end if;
  end if;
  if jsonb_typeof(v_admins_in) <> 'array' or jsonb_array_length(v_admins_in) > 3 then
    raise exception 'AQS: proposed_admin_emails: up to three email addresses' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(v_admins_in) loop
    if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(coalesce(v_item -> 'email', 'null'::jsonb)) not in ('string', 'null')
       or jsonb_typeof(coalesce(v_item -> 'name', 'null'::jsonb)) not in ('string', 'null') then
      raise exception 'AQS: proposed_admin_emails: up to three email addresses' using errcode = '22023';
    end if;
    v_email := lower(btrim(coalesce(v_item ->> 'email', '')));
    v_aname := nullif(btrim(coalesce(v_item ->> 'name', '')), '');
    continue when v_email = '';
    if char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      raise exception 'AQS: proposed_admin_emails: % is not a valid email address', v_email using errcode = '22023';
    end if;
    if v_aname is not null and char_length(v_aname) not between 2 and 200 then
      raise exception 'AQS: proposed_admin_emails: enter a name of 2 to 200 characters for %', v_email using errcode = '22023';
    end if;
    if not (v_email::extensions.citext = any (v_admin_list)) then
      v_admin_list := v_admin_list || v_email::extensions.citext;
      v_admins := v_admins || jsonb_build_array(jsonb_build_object('name', v_aname, 'email', v_email));
    end if;
  end loop;
  if cardinality(v_admin_list) = 0 and not v_legacy then   -- 0021 allowed none: approval then invites the contact
    raise exception 'AQS: proposed_admin_emails: name at least one person to manage your workspace (it can be you)' using errcode = '22023';
  end if;

  if not v_legacy then
    if v_terms is null or jsonb_typeof(v_terms) <> 'boolean' or not (v_terms)::boolean then
      raise exception 'AQS: terms_accepted: confirm that you accept the Terms of Use and may act for your organisation' using errcode = '22023';
    end if;
    if v_tversion is null or v_tversion !~ '^[a-z0-9][a-z0-9.-]{0,39}$' then
      raise exception 'AQS: terms_accepted: the version of the terms is missing' using errcode = '22023';
    end if;
  end if;

  -- Documents: metadata only here (the Edge Function has checked the bytes). Up to five.
  if jsonb_typeof(v_docs) <> 'array' or jsonb_array_length(v_docs) > 5 then
    raise exception 'AQS: documents: attach up to five files' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(v_docs) loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item ->> 'content_type', '') not in ('application/pdf', 'image/png', 'image/jpeg')
       or jsonb_typeof(v_item -> 'size_bytes') <> 'number'
       or not (case when (v_item ->> 'size_bytes') ~ '^[0-9]{1,9}$'
                    then (v_item ->> 'size_bytes')::bigint between 1 and 10485760 else false end)
       or coalesce(v_item ->> 'sha256', '') !~ '^[0-9a-f]{64}$'
       or char_length(coalesce(v_item ->> 'file_name', '')) not between 1 and 200
       or (v_item ->> 'file_name') ~ '[/\\[:cntrl:]]' then
      raise exception 'AQS: documents: each file must be a PDF, PNG or JPEG of up to 10 MB' using errcode = '22023';
    end if;
  end loop;

  -- Short-window duplicate: the same contact and organisation name within ten minutes answers with the
  -- first request's reference and stores nothing new (a double click, a resend after a timeout).
  select r.id into v_id
    from private.organization_requests r
   where r.contact_email = v_cemail::extensions.citext
     and lower(r.organization_name) = lower(v_name)
     and r.submitted_at > now() - interval '10 minutes'
   order by r.submitted_at desc
   limit 1;
  if v_id is not null then
    insert into private.organization_request_attempts (ip_hash, outcome) values (p_ip_hash, 'duplicate');
    return jsonb_build_object('reference', private.organization_request_reference(v_id), 'request_id', v_id,
                              'duplicate', true, 'documents', '[]'::jsonb);
  end if;

  insert into private.organization_request_attempts (ip_hash, outcome) values (p_ip_hash, 'stored');
  insert into private.organization_requests
    (organization_name, organization_type, country, website, contact_name, contact_email, contact_role,
     contact_phone, learner_range, training_needs, wants_domain_admission, email_domain, proposed_admin_emails,
     organization_description, address, representative_name, representative_title, proposed_admins,
     terms_version, terms_accepted_at, emails_held_at)
  values
    (v_name, v_type, v_country, v_website, v_cname, v_cemail::extensions.citext, v_crole,
     v_cphone, v_range, v_needs, (v_wants)::boolean, v_domain::extensions.citext, v_admin_list,
     v_desc, v_address, v_rname, v_rtitle, v_admins, v_tversion, case when v_tversion is null then null else now() end,
     case when v_held then now() end)
  returning id into v_id;
  v_ref := private.organization_request_reference(v_id);
  perform private.request_history(v_id, 'submitted', null, 'new');

  for v_item in select value from jsonb_array_elements(v_docs) loop
    v_doc_id := gen_random_uuid();
    v_ext := case v_item ->> 'content_type' when 'application/pdf' then 'pdf' when 'image/png' then 'png' else 'jpg' end;
    insert into private.organization_request_documents (id, request_id, file_name, content_type, size_bytes, sha256, object_path)
    values (v_doc_id, v_id, btrim(v_item ->> 'file_name'), v_item ->> 'content_type', (v_item ->> 'size_bytes')::bigint,
            v_item ->> 'sha256', v_id::text || '/' || v_doc_id::text || '.' || v_ext);
    v_doc_out := v_doc_out || jsonb_build_array(jsonb_build_object('id', v_doc_id, 'object_path', v_id::text || '/' || v_doc_id::text || '.' || v_ext,
                                                                    'sha256', v_item ->> 'sha256'));
  end loop;

  if not v_held then
    perform private.enqueue_email('org_request_received', v_cemail,
      jsonb_build_object('reference', v_ref, 'organization_name', v_name, 'contact_name', v_cname),
      'org_request_received:' || v_id::text);
    -- To the AQS operations inbox: 0024 resolves the address from private.email_settings, so no
    -- recipient is passed (0024 refuses one for this kind).
    perform private.enqueue_email('org_request_received_admin', null,
      jsonb_build_object('reference', v_ref, 'request_id', v_id::text, 'organization_name', v_name, 'organization_type', v_type,
                         'country', v_country, 'learner_range', v_range),
      'org_request_received_admin:' || v_id::text);
  end if;

  return jsonb_build_object('reference', v_ref, 'request_id', v_id, 'duplicate', false, 'documents', v_doc_out);
end;
$$;

-- L2 -----------------------------------------------------------------------------------------------------
create function private.email_require_claim(p_id uuid, p_attempt integer)
returns private.email_outbox
language plpgsql
set search_path = ''
as $$
declare
  v_row private.email_outbox;
begin
  -- Without p_attempt: the 0024 rule (the row must be 'sending'; otherwise an error).
  if p_attempt is null then
    return private.email_require_sending(p_id);
  end if;
  -- With p_attempt (the attempts value email_claim_batch returned): the row must still be held by THIS
  -- claim. A run whose claim went stale and was taken by a later run gets an empty row back, so it can
  -- neither overwrite the later run's result nor mint a second invitation link.
  select * into v_row from private.email_outbox o where o.id = p_id for update;
  if not found then
    raise exception 'AQS: this email is not being sent' using errcode = '22023';
  end if;
  if v_row.status <> 'sending' or v_row.attempts <> p_attempt then
    return null;
  end if;
  return v_row;
end;
$$;
revoke execute on function private.email_require_claim(uuid, integer) from public, anon, authenticated, service_role;

drop function public.email_mark_failed(uuid, text, boolean);
create function public.email_mark_failed(p_id uuid, p_error text, p_permanent boolean default false, p_attempt integer default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    private.email_outbox := private.email_require_claim(p_id, p_attempt);
  v_error  text := left(coalesce(nullif(btrim(p_error), ''), 'unknown error'), 300);
  v_final  boolean := coalesce(p_permanent, false) or v_row.attempts >= private.email_max_attempts();
  v_next   timestamptz := now() + private.email_backoff(v_row.attempts);
begin
  if v_row.id is null then
    return 'stale';   -- this run's claim was lost (reclaimed by a later run): change nothing
  end if;
  update private.email_outbox o
     set status          = case when v_final then 'failed' else 'queued' end,
         next_attempt_at = case when v_final then o.next_attempt_at else v_next end,
         last_error      = v_error,
         updated_at      = now()
   where o.id = v_row.id;
  insert into private.email_events (outbox_id, event, detail)
  values (v_row.id, case when v_final then 'failed' else 'retry_scheduled' end,
          jsonb_build_object('attempt', v_row.attempts, 'permanent', coalesce(p_permanent, false), 'error', v_error)
          || case when v_final then '{}'::jsonb else jsonb_build_object('retry_at', v_next) end);
  return case when v_final then 'failed' else 'queued' end;
end;
$$;

drop function public.issue_invitation_token_for_email(uuid, bytea);
create function public.issue_invitation_token_for_email(p_outbox uuid, p_token_hash bytea, p_attempt integer default null)
returns table (organization_name text, role public.org_role, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row        private.email_outbox;
  v_inv        public.invitations;
  v_org_name   text;
  v_org_status public.organization_status;
begin
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'AQS: a SHA-256 token hash is required' using errcode = '22023';
  end if;
  v_row := private.email_require_claim(p_outbox, p_attempt);
  if v_row.id is null then
    raise exception 'AQS: this email is not being sent' using errcode = '22023';   -- claim lost: no new link
  end if;
  if v_row.kind not in ('org_admin_invitation', 'invitation') then
    raise exception 'AQS: this email does not carry an invitation link' using errcode = '22023';
  end if;

  select * into v_inv from public.invitations i where i.id = (v_row.data ->> 'invitation_id')::uuid for update;
  if not found then
    raise exception 'AQS: the invitation no longer exists; no link was issued';
  end if;
  if lower(v_inv.email::text) <> lower(v_row.recipient::text) or v_inv.org_id is distinct from v_row.org_id
     or (v_row.kind = 'org_admin_invitation' and v_inv.role <> 'org_admin') then
    raise exception 'AQS: the email does not match the invitation; no link was issued' using errcode = '42501';
  end if;
  if v_inv.status <> 'pending' then
    raise exception 'AQS: the invitation is %; no link was issued', v_inv.status;
  end if;
  if v_inv.expires_at <= now() then
    raise exception 'AQS: the invitation has expired; no link was issued';
  end if;
  select o.name, o.status into v_org_name, v_org_status from public.organizations o where o.id = v_inv.org_id;
  if v_org_status = 'suspended' then
    raise exception 'AQS: the organization is suspended; no link was issued';
  end if;

  perform set_config('aqs.invitation_token_rotation', v_inv.id::text, true);
  update public.invitations i set token_hash = p_token_hash where i.id = v_inv.id;
  perform set_config('aqs.invitation_token_rotation', '', true);

  perform private.org_audit_as(null, 'invitation.token_issued_for_email', v_inv.org_id, null,
    jsonb_build_object('invitation_id', v_inv.id, 'email_id', v_row.id, 'attempt', v_row.attempts));
  insert into private.email_events (outbox_id, event, detail)
  values (v_row.id, 'token_issued', jsonb_build_object('attempt', v_row.attempts));

  return query select v_org_name, v_inv.role, v_inv.expires_at;
end;
$$;

drop function public.record_certificate_result(uuid, boolean, text);
create function public.record_certificate_result(p_certificate uuid, p_ok boolean, p_error text default null, p_attempt integer default null)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c     public.certificates;
  v_path  text;
  v_email text;
  v_mail  uuid;
begin
  select * into v_c from public.certificates where id = p_certificate for update;
  if not found then
    raise exception 'AQS: unknown certificate' using errcode = '22023';
  end if;
  if v_c.status in ('generated', 'emailed') then
    return v_c.status;
  end if;
  if not coalesce(p_ok, false) then
    -- A failure from a run whose claim was lost (the row was claimed again since) changes nothing:
    -- it would end the later run's lease and let a third run start (review 2 Dec, L2).
    if p_attempt is not null and (v_c.attempts <> p_attempt or v_c.locked_until is null or v_c.locked_until < now()) then
      return 'stale';
    end if;
    update public.certificates
       set status = 'failed',
           last_error = left(coalesce(nullif(btrim(p_error), ''), 'unknown error'), 500),
           locked_until = null,
           next_attempt_at = now() + make_interval(mins => 5 * power(2, least(greatest(v_c.attempts - 1, 0), 6))::integer),
           updated_at = now()
     where id = p_certificate;
    return 'failed';
  end if;
  v_path := v_c.org_id::text || '/' || v_c.id::text || '.pdf';
  if not private.storage_object_exists('certificates', v_path) then
    raise exception 'AQS: the certificate file did not arrive' using errcode = '22023';
  end if;
  update public.certificates
     set status = 'generated', file_path = v_path, generated_at = now(), last_error = null,
         locked_until = null, updated_at = now()
   where id = p_certificate;
  perform private.org_audit('certificate.generated', v_c.org_id, v_c.user_id,
    jsonb_build_object('certificate_id', v_c.id, 'course_id', v_c.course_id));
  select p.email::text into v_email from public.profiles p where p.id = v_c.user_id and p.status = 'active';
  if v_email is null then
    return 'generated';
  end if;
  v_mail := private.enqueue_email(
    'certificate_issued', v_email,
    jsonb_build_object(
      'learner_name', v_c.participant_name,
      'course_title', v_c.course_title,
      'certificate_path', '/certificates/' || v_c.id::text,
      'organization_name', v_c.organization_name,
      'issued_on', to_char(now() at time zone 'UTC', 'YYYY-MM-DD'),
      'verification_code', v_c.code,
      -- A11: the certificate PDF is attached by email-send, read from the private bucket with the service
      -- key. Only this reference is stored, never the file; email-send accepts nothing but this
      -- organisation's own certificate file here.
      'attachment', jsonb_build_object('bucket', 'certificates', 'path', v_path,
                                       'filename', 'AQS-certificate-' || v_c.code || '.pdf')),
    v_c.id::text, v_c.org_id);
  update public.certificates set status = 'emailed', emailed_at = now(), email_id = v_mail, updated_at = now()
   where id = p_certificate;
  return 'emailed';
end;
$$;

revoke execute on function
  public.email_mark_failed(uuid, text, boolean, integer),
  public.issue_invitation_token_for_email(uuid, bytea, integer),
  public.record_certificate_result(uuid, boolean, text, integer)
  from public, anon, authenticated;
grant execute on function
  public.email_mark_failed(uuid, text, boolean, integer),
  public.issue_invitation_token_for_email(uuid, bytea, integer),
  public.record_certificate_result(uuid, boolean, text, integer)
  to service_role;
comment on function public.email_mark_failed(uuid, text, boolean, integer) is
  '0024, replaced by 0032: records a failed send attempt (retry with back-off, or failed). With p_attempt, a run that lost its claim changes nothing and gets ''stale''. service_role only.';
comment on function public.issue_invitation_token_for_email(uuid, bytea, integer) is
  '0024, replaced by 0032: stores the hash of a freshly minted invitation token for an invitation email being sent; refuses revoked, accepted, expired or mismatched invitations, and (with p_attempt) a lost claim. Each send rotates the token. service_role only.';
comment on function public.record_certificate_result(uuid, boolean, text, integer) is
  '0026, replaced by 0031 and 0032: the certificate generator records a result; success queues the certificate_issued email (0024). With p_attempt, a failure from a run that lost its claim changes nothing (''stale''). service_role only.';

-- L3 -----------------------------------------------------------------------------------------------------
create or replace function private.storage_object_orphaned(p_bucket text, p_name text, p_created_at timestamptz, p_min_age_hours integer)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_created_at is not null
     and p_created_at < now() - make_interval(hours => greatest(coalesce(p_min_age_hours, 168), 24))
     and case
       -- 0032 (P10 review 2 Dec, L3): a certificate-template file that no template row refers to
       -- (uploaded, never registered with create_certificate_template).
       when p_bucket = 'certificate-templates' then
         p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|png|jpg)$'
         and not exists (select 1 from public.certificate_templates t where t.file_path = p_name)
       when p_bucket in ('course-files', 'course-video', 'course-thumbnails') then
     private.object_course(p_name) is not null
     and p_created_at < now() - make_interval(hours => greatest(coalesce(p_min_age_hours, 168), 24))
     and not exists (select 1 from public.lesson_resources r where p_bucket = 'course-files' and r.storage_path = p_name)
     and not exists (select 1 from public.lesson_contents b where p_bucket = 'course-video' and b.video_path = p_name)
     and not exists (select 1 from public.courses c where c.thumbnail_path = p_bucket || '/' || p_name)
     -- 0018: never a file whose upload is still pending (it may be confirmed at any moment).
     and not exists (select 1 from private.pending_uploads u where u.bucket_id = p_bucket and u.object_name = p_name)
     -- 0019 (D39): never a submission or caption file, whatever refers to it.
     and not (p_bucket = 'course-video'
              and (regexp_replace(p_name, '^.*/', '') like 'submission-%'
                   or regexp_replace(p_name, '^.*/', '') like 'captions-%'))
       else false
     end;
$$;

create or replace function public.storage_cleanup_candidates(p_min_age_hours integer default 168, p_limit integer default 100)
returns table (bucket_id text, object_name text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_limit is null or p_limit not between 1 and 1000 then
    raise exception 'AQS: the limit must be between 1 and 1000' using errcode = '22023';
  end if;
  return query
    select o.bucket_id, o.name, o.created_at
      from storage.objects o
     where o.bucket_id in ('course-files', 'course-video', 'course-thumbnails', 'certificate-templates')
       and private.storage_object_orphaned(o.bucket_id, o.name, o.created_at, p_min_age_hours)
     order by o.created_at, o.bucket_id, o.name
     limit p_limit;
end;
$$;
