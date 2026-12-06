-- =============================================================================
-- 0031 review fixes from the 24-25 Nov session (Q-9, P11; inputs to A4, A11, Q-7).
-- Authored by Claude under Owen's authorisation of 2 December 2026. Q-9 option B: the fixes are one new
-- migration on top of 0028-0030, because 0024-0026 will already be applied when P11 runs (A-19, T1).
-- Changes (the Q-9 versions of these objects, from the recovered 24-25 Nov work):
--   0024: private.email_data_fields, private.email_check_data (A11 attachment field);
--         public.queue_invitation_email (review L3: the inviter is re-checked)
--   0025: organization_requests.applicant_reason (A4), organization_request_detail (returns it),
--         decline_organization_request(uuid, text, text default null) (A4: reason sent to the applicant)
--   0026: claim_certificates, record_certificate_result (review M2 retry cap and back-off; A11 attachment)
-- Not applied anywhere. Needs Owen's written SQL approval before merge (A-19).
-- Rollback: supabase/rollbacks/0031_review_fixes_q9.rollback.sql
-- =============================================================================


-- 0024 (A11, L3) ------------------------------------------------------------

create or replace function private.email_data_fields(p_kind text, out required text[], out optional text[])
language sql
immutable
set search_path = ''
as $$
  select r, o from (values
    ('org_request_received',       '{organization_name,contact_name,reference}'::text[], '{}'::text[]),
    ('org_request_received_admin', '{organization_name,reference,request_id}',          '{organization_type,country,learner_range}'),
    ('org_request_more_info',      '{organization_name,contact_name,reference}',        '{message}'),
    ('org_request_declined',       '{organization_name,contact_name,reference}',        '{reason}'),
    ('org_workspace_activated',    '{organization_name}',                               '{contact_name}'),
    ('org_admin_invitation',       '{invitation_id,organization_name}',                 '{invitee_name}'),
    ('certificate_issued',         '{learner_name,course_title,certificate_path}',      '{organization_name,issued_on,verification_code,attachment}'),
    ('invitation',                 '{invitation_id,organization_name}',                 '{invitee_name}')
  ) k(kind, r, o)
  where k.kind = p_kind;
$$;

create or replace function private.email_check_data(p_kind text, p_data jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_required text[];
  v_optional text[];
  v_key      text;
  v_value    jsonb;
  v_text     text;
begin
  select f.required, f.optional into v_required, v_optional from private.email_data_fields(p_kind) f;
  if v_required is null then
    raise exception 'AQS: unknown email kind %', coalesce(p_kind, '(none)') using errcode = '22023';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'AQS: email data must be a JSON object' using errcode = '22023';
  end if;
  foreach v_key in array v_required loop
    if not (p_data ? v_key) then
      raise exception 'AQS: email kind % needs data field %', p_kind, v_key using errcode = '22023';
    end if;
  end loop;
  for v_key, v_value in select * from jsonb_each(p_data) loop
    if not (v_key = any (v_required) or v_key = any (v_optional)) then
      raise exception 'AQS: email kind % does not accept data field %', p_kind, left(v_key, 60) using errcode = '22023';
    end if;
    -- A11 (25 Nov): the one structured field. A certificate email may refer to one file in the private
    -- certificates bucket, "<org id>/<certificate id>.pdf", attached by email-send when it sends.
    if v_key = 'attachment' then
      if jsonb_typeof(v_value) <> 'object'
         or (select array_agg(k order by k) from jsonb_object_keys(v_value) k) is distinct from array['bucket', 'filename', 'path']
         or v_value ->> 'bucket' is distinct from 'certificates'
         or coalesce(v_value ->> 'path', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
         or coalesce(v_value ->> 'filename', '') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.pdf$' then
        raise exception 'AQS: the attachment must be a certificate file in the private certificates bucket' using errcode = '22023';
      end if;
      continue;
    end if;
    if jsonb_typeof(v_value) <> 'string' then
      raise exception 'AQS: email data field % must be text', v_key using errcode = '22023';
    end if;
    v_text := v_value #>> '{}';
    if char_length(btrim(v_text)) = 0
       or char_length(v_text) > (case when v_key in ('message', 'reason') then 1000 else 300 end) then
      raise exception 'AQS: email data field % is blank or too long', v_key using errcode = '22023';
    end if;
    if v_key in ('invitation_id', 'request_id')
       and v_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'AQS: email data field % must be an id', v_key using errcode = '22023';
    end if;
    if v_key = 'certificate_path' and (v_text !~ '^/[A-Za-z0-9/_.~-]*$' or v_text ~ '^//' or v_text ~ '\.\.') then
      raise exception 'AQS: certificate_path must be a site path such as /certificates/ABC123' using errcode = '22023';
    end if;
    if v_key = 'issued_on' and v_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'AQS: issued_on must be a date (YYYY-MM-DD)' using errcode = '22023';
    end if;
  end loop;
end;
$$;

create or replace function public.queue_invitation_email(p_invitation uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_inv  public.invitations;
  v_org  text;
  v_kind text;
begin
  if v_uid is null then
    raise exception 'AQS: sign in to continue' using errcode = '42501';
  end if;
  select * into v_inv from public.invitations i where i.id = p_invitation;
  if not found or v_inv.invited_by is distinct from v_uid then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  -- Security review 25 Nov (L3): the caller must still be active and still allowed to send this
  -- invitation, by the same rule as create_invitation (0004): Platform Admins any role; an active Org
  -- Admin of that organisation any role except org_admin.
  perform private.require_active_user();
  if not (authz.is_platform_admin()
          or (v_inv.role <> 'org_admin' and authz.has_org_role(v_inv.org_id, array['org_admin']::public.org_role[]))) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  if v_inv.status <> 'pending' or v_inv.expires_at <= now() then
    raise exception 'AQS: the invitation is no longer pending' using errcode = '22023';
  end if;
  select o.name into v_org from public.organizations o where o.id = v_inv.org_id and o.status <> 'suspended';
  if v_org is null then
    raise exception 'AQS: the organization is suspended' using errcode = '22023';
  end if;
  v_kind := case when v_inv.role = 'org_admin' then 'org_admin_invitation' else 'invitation' end;
  return private.enqueue_email(v_kind, lower(v_inv.email::text),
    jsonb_build_object('invitation_id', v_inv.id::text, 'organization_name', v_org),
    v_kind || ':' || v_inv.id::text, v_inv.org_id);
end;
$$;


-- 0025 (A4) ----------------------------------------------------------------

alter table private.organization_requests
  add column applicant_reason text
    check (applicant_reason is null or char_length(btrim(applicant_reason)) between 1 and 1000),
  add constraint organization_requests_applicant_reason_declined check (applicant_reason is null or status = 'declined');


comment on column private.organization_requests.applicant_reason is
  '0025 (A4): the reason for a decline that is sent to the applicant. Separate from decision_note, which stays internal to AQS. Null for approved requests and for declines made without one (the 0021 call).';

drop function public.organization_request_detail(uuid);

create function public.organization_request_detail(p_id uuid)
returns table (
  id                       uuid,
  reference                text,
  organization_name        text,
  organization_type        text,
  country                  text,
  website                  text,
  contact_name             text,
  contact_email            text,
  contact_role             text,
  contact_phone            text,
  learner_range            text,
  training_needs           text,
  wants_domain_admission   boolean,
  email_domain             text,
  proposed_admin_emails    text[],
  status                   text,
  submitted_at             timestamptz,
  review_started_by_name   text,
  review_started_at        timestamptz,
  decided_by_name          text,
  decided_at               timestamptz,
  decision_note            text,
  org_id                   uuid,
  organization_description text,
  address                  text,
  representative_name      text,
  representative_title     text,
  proposed_admins          jsonb,
  terms_version            text,
  terms_accepted_at        timestamptz,
  applicant_reason         text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();
  if not exists (select 1 from private.organization_requests r where r.id = p_id) then
    raise exception 'AQS: no such request' using errcode = '22023';
  end if;
  return query
    select r.id, private.organization_request_reference(r.id), r.organization_name, r.organization_type,
           r.country, r.website, r.contact_name, r.contact_email::text, r.contact_role, r.contact_phone,
           r.learner_range, r.training_needs, r.wants_domain_admission, r.email_domain::text,
           r.proposed_admin_emails::text[], r.status, r.submitted_at,
           rs.full_name, r.review_started_at, dc.full_name, r.decided_at, r.decision_note, r.org_id,
           r.organization_description, r.address, r.representative_name, r.representative_title,
           r.proposed_admins, r.terms_version, r.terms_accepted_at, r.applicant_reason
      from private.organization_requests r
      left join public.profiles rs on rs.id = r.review_started_by
      left join public.profiles dc on dc.id = r.decided_by
     where r.id = p_id;
end;
$$;

comment on function public.organization_request_detail(uuid) is
  '0021, extended by 0025: one request in full, with who reviewed and decided it. Platform Admins only.';

revoke execute on function public.organization_request_detail(uuid) from public, anon, authenticated, service_role;
grant execute on function public.organization_request_detail(uuid) to authenticated;

drop function public.decline_organization_request(uuid, text);
create function public.decline_organization_request(p_id uuid, p_note text, p_applicant_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_platform_admin();
  v_req    private.organization_requests%rowtype;
  v_reason text := nullif(btrim(coalesce(p_applicant_reason, '')), '');
begin
  if p_note is null or char_length(btrim(p_note)) not between 1 and 1000 then
    raise exception 'AQS: say why the request is declined (up to 1,000 characters)' using errcode = '22023';
  end if;
  if p_applicant_reason is not null and (v_reason is null or char_length(v_reason) > 1000) then
    raise exception 'AQS: write the reason for the applicant (up to 1,000 characters)' using errcode = '22023';
  end if;
  if v_reason is not null and v_reason ~ '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]' then
    raise exception 'AQS: the reason for the applicant contains characters that cannot be sent' using errcode = '22023';
  end if;
  select * into v_req from private.organization_requests r where r.id = p_id for update;
  if v_req.id is null then
    raise exception 'AQS: no such request' using errcode = '22023';
  end if;
  if v_req.status not in ('in_review', 'more_info_requested') then
    raise exception 'AQS: start the review before deciding this request' using errcode = '22023';
  end if;
  update private.organization_requests
     set status = 'declined', decided_by = v_uid, decided_at = now(), decision_note = btrim(p_note),
         applicant_reason = v_reason
   where id = p_id;
  perform private.request_history(p_id, 'declined', v_req.status, 'declined', btrim(p_note));
  -- The audit row records whether a reason was sent, never the text.
  perform private.org_audit('organization_request.decline', null, null,
    jsonb_build_object('request_id', p_id, 'applicant_reason_sent', v_reason is not null));
  perform private.enqueue_email('org_request_declined', v_req.contact_email::text,
    jsonb_build_object('reference', private.organization_request_reference(p_id), 'organization_name', v_req.organization_name,
                       'contact_name', v_req.contact_name)
      || case when v_reason is null then '{}'::jsonb else jsonb_build_object('reason', v_reason) end,
    'org_request_declined:' || p_id::text);
end;
$$;
comment on function public.decline_organization_request(uuid, text, text) is
  '0021, replaced by 0025 (A4): decline a request in review (or awaiting information). p_note is the required internal note (AQS only); p_applicant_reason, when given, is stored separately and emailed to the applicant. Platform Admins only; audited (the audit row records only whether a reason was sent).';
revoke execute on function public.decline_organization_request(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.decline_organization_request(uuid, text, text) to authenticated;


-- 0026 (M2, A11) ------------------------------------------------------------

create or replace function public.claim_certificates(p_limit integer default 10)
returns table (
  certificate_id    uuid,
  code              text,
  template_kind     text,
  template_path     text,
  page_width        numeric,
  page_height       numeric,
  placements        jsonb,
  date_locale       text,
  participant_name  text,
  course_title      text,
  organization_name text,
  completed_at      timestamptz,
  output_path       text,
  attempts          integer
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- Security review 25 Nov (M2): a certificate whose worker run never reports back (out of memory, CPU
  -- limit) must not be claimed forever. After 5 claims without a result it is marked failed, visible to
  -- the organisation's admins like any other failure, and is never claimed again.
  update public.certificates c
     set status = 'failed', locked_until = null, updated_at = now(),
         last_error = 'stopped after 5 attempts without a result (the template may be too large or complex)'
   where c.status = 'pending' and c.attempts >= 5 and (c.locked_until is null or c.locked_until < now());
  return query
    with picked as (
      select c.id
        from public.certificates c
        join public.organizations o on o.id = c.org_id and o.status = 'active'
       where c.status in ('pending', 'failed') and c.attempts < 5
         and c.next_attempt_at <= now()
         and (c.locked_until is null or c.locked_until < now())
       order by c.next_attempt_at, c.created_at, c.id
       limit least(greatest(coalesce(p_limit, 10), 1), 25)
       for update of c skip locked
    )
    update public.certificates c
       set attempts = c.attempts + 1, locked_until = now() + interval '10 minutes', updated_at = now(),
           -- M2: a claim moves the row back in the queue (10, 20, 40, 80 minutes), so a row whose run
           -- crashed is not first in line again when its lease ends.
           next_attempt_at = now() + make_interval(mins => 10 * power(2, least(c.attempts, 6))::integer)
      from picked
     where c.id = picked.id
    returning c.id, c.code, c.template_kind, c.template_path, c.page_width, c.page_height, c.placements,
              c.date_locale, c.participant_name, c.course_title, c.organization_name, c.completed_at,
              c.org_id::text || '/' || c.id::text || '.pdf', c.attempts;
end;
$$;

create or replace function public.record_certificate_result(p_certificate uuid, p_ok boolean, p_error text default null)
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
