-- Rollback of 0031 (Q-9 review fixes): restores the 0024-0028 definitions exactly.
-- DATA: drops private.organization_requests.applicant_reason; reasons already stored for declined requests
-- are lost (the emails already sent are not affected). Export them first if they must be kept.
-- Runs as one transaction, like the other rollbacks.
begin;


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
    ('certificate_issued',         '{learner_name,course_title,certificate_path}',      '{organization_name,issued_on,verification_code}'),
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

drop function public.decline_organization_request(uuid, text, text);

create function public.decline_organization_request(p_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_platform_admin();
  v_req private.organization_requests%rowtype;
begin
  if p_note is null or char_length(btrim(p_note)) not between 1 and 1000 then
    raise exception 'AQS: say why the request is declined (up to 1,000 characters)' using errcode = '22023';
  end if;
  select * into v_req from private.organization_requests r where r.id = p_id for update;
  if v_req.id is null then
    raise exception 'AQS: no such request' using errcode = '22023';
  end if;
  if v_req.status not in ('in_review', 'more_info_requested') then
    raise exception 'AQS: start the review before deciding this request' using errcode = '22023';
  end if;
  update private.organization_requests
     set status = 'declined', decided_by = v_uid, decided_at = now(), decision_note = btrim(p_note)
   where id = p_id;
  perform private.request_history(p_id, 'declined', v_req.status, 'declined', btrim(p_note));
  perform private.org_audit('organization_request.decline', null, null, jsonb_build_object('request_id', p_id));
  -- The reason is an internal note (seen only by AQS); the email carries no reason.
  perform private.enqueue_email('org_request_declined', v_req.contact_email::text,
    jsonb_build_object('reference', private.organization_request_reference(p_id), 'organization_name', v_req.organization_name,
                       'contact_name', v_req.contact_name),
    'org_request_declined:' || p_id::text);
end;
$$;

comment on function public.decline_organization_request(uuid, text) is
  '0021, extended by 0025: decline a request in review (or awaiting information), with a required internal reason; the applicant is emailed without it. Platform Admins only; audited.';

revoke execute on function public.decline_organization_request(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.decline_organization_request(uuid, text) to authenticated;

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
  terms_accepted_at        timestamptz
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
           r.proposed_admins, r.terms_version, r.terms_accepted_at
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

alter table private.organization_requests
  drop constraint organization_requests_applicant_reason_declined,
  drop column applicant_reason;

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
  return query
    with picked as (
      select c.id
        from public.certificates c
        join public.organizations o on o.id = c.org_id and o.status = 'active'
       where (c.status = 'pending' or (c.status = 'failed' and c.attempts < 5))
         and c.next_attempt_at <= now()
         and (c.locked_until is null or c.locked_until < now())
       order by c.next_attempt_at, c.created_at, c.id
       limit least(greatest(coalesce(p_limit, 10), 1), 25)
       for update of c skip locked
    )
    update public.certificates c
       set attempts = c.attempts + 1, locked_until = now() + interval '10 minutes', updated_at = now()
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
      'verification_code', v_c.code),
    v_c.id::text, v_c.org_id);
  update public.certificates set status = 'emailed', emailed_at = now(), email_id = v_mail, updated_at = now()
   where id = p_certificate;
  return 'emailed';
end;
$$;

-- Remove the migration-history row, like the earlier rollbacks (P10 review 2 Dec, L4).
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    delete from supabase_migrations.schema_migrations where version = '20261201140000';
  end if;
end $$;
commit;
