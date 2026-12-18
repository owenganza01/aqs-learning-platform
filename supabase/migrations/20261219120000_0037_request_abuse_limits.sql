-- =============================================================================
-- 0037 (security review, December 2026): limits on what anonymous workspace requests can consume.
--
-- Why: "Request a workspace" is public. Each stored request queues two emails (one to the applicant, one
-- to the AQS operations inbox) and may carry up to five documents of 10 MB. The existing limits are per
-- hour (0025: 5 stored per address, 20 attempts per address, 30 stored in total), so a few addresses can
-- fill the shared daily email quota of 0033 (150) within hours and keep it full, delaying invitations
-- and decisions, and can store about 1.5 GB of documents an hour.
--
-- What it does:
--   * private.email_settings gains request_daily_limit (default 30, 0..2000): the most
--     org_request_received and org_request_received_admin emails claimed in any rolling 24 hours. It is a
--     share of daily_recipient_limit, not in addition (the smaller of the two applies). Set only by the
--     owner in SQL; a change is audited (number only).
--   * public.email_claim_batch (same signature and result as 0033) claims request emails only while their
--     24-hour count is under that share. Invitations, decisions and other kinds keep the rest of the daily
--     limit; the certificate share is unchanged. Request emails over the share stay 'queued' with no
--     attempt used and are sent later, oldest first. Nothing is dropped.
--   * public.submit_organization_request_with_documents (same signature and result as 0025) refuses a
--     request with documents before anything is stored when, over the last 24 hours,
--       - the documents registered from the same hashed address would pass 50 MB, or
--       - the documents registered from all callers together would pass 500 MB.
--     The refusals use 0025's error code and messages (54000: "too many requests from this connection" and
--     "the request service is busy"), so the organisation-request function and the form need no change.
--     Requests without documents, and resends that 0025 answers as duplicates (same contact and
--     organisation name within ten minutes; nothing new is stored), are not affected. Per-file (10 MB) and
--     per-request (5 files) limits are unchanged.
--   * private.organization_request_document_bytes: hashed address, bytes and time of each stored request
--     with documents, for the per-address cap. No raw address. Rows older than a day are pruned on the
--     next submission. No client role can reach it.
--
-- Rollback: supabase/rollbacks/0037_request_abuse_limits.rollback.sql (restores 0033's claimer and
-- 0025's entry point exactly; drops the column and the table).
-- =============================================================================

-- 1. Settings ---------------------------------------------------------------------------------------
alter table private.email_settings
  add column request_daily_limit integer not null default 30 check (request_daily_limit between 0 and 2000);

comment on column private.email_settings.request_daily_limit is
  '0037: most org_request_received and org_request_received_admin emails in any rolling 24 hours (part of daily_recipient_limit, not in addition; the smaller applies).';

-- Same as 0033, plus the new limit when it changes (number only, never the address).
create or replace function private.email_settings_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'AQS: the email settings row cannot be deleted';
  end if;
  new.updated_at := now();
  insert into private.organization_audit (actor_id, org_id, action, target_user_id, detail)
  values ((select auth.uid()), null, 'email.settings_change', null,
          jsonb_build_object('operations_inbox_set', new.operations_inbox is not null,
                             'operations_inbox_changed', new.operations_inbox is distinct from old.operations_inbox)
          || case when (new.daily_recipient_limit, new.certificate_daily_limit)
                       is distinct from (old.daily_recipient_limit, old.certificate_daily_limit)
                  then jsonb_build_object('daily_recipient_limit', new.daily_recipient_limit,
                                          'certificate_daily_limit', new.certificate_daily_limit)
                  else '{}'::jsonb end
          || case when new.request_daily_limit is distinct from old.request_daily_limit
                  then jsonb_build_object('request_daily_limit', new.request_daily_limit)
                  else '{}'::jsonb end);
  return new;
end;
$$;

-- 2. Claiming within the request share ----------------------------------------------------------------
-- Same signature, result, lock, stale-claim handling and order as 0033. Change: request kinds are claimed
-- only up to what is left of request_daily_limit.
create or replace function public.email_claim_batch(p_limit integer default 10)
returns table (id uuid, kind text, recipient text, data jsonb, attempts integer, org_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inbox      text;
  v_daily      integer;
  v_cert_limit integer;
  v_req_limit  integer;
  v_used       integer;
  v_cert_used  integer;
  v_req_used   integer;
  v_room       integer;
  v_cert_room  integer;
  v_req_room   integer;
begin
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception 'AQS: the batch size must be between 1 and 50' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('aqs:email_claim_batch', 0));

  select s.operations_inbox::text, s.daily_recipient_limit, s.certificate_daily_limit, s.request_daily_limit
    into v_inbox, v_daily, v_cert_limit, v_req_limit
    from private.email_settings s;

  with stale as (
    select o.id from private.email_outbox o
     where o.status = 'sending' and o.claimed_at < now() - interval '15 minutes'
     for update skip locked
  ), moved as (
    update private.email_outbox o
       set status          = case when o.attempts >= private.email_max_attempts() then 'failed' else 'queued' end,
           next_attempt_at = now(),
           last_error      = 'the sender stopped before reporting a result',
           updated_at      = now()
      from stale where o.id = stale.id
    returning o.id, o.status, o.attempts
  )
  insert into private.email_events (outbox_id, event, detail)
  select m.id, case when m.status = 'failed' then 'failed' else 'reclaimed' end,
         jsonb_build_object('attempt', m.attempts, 'reason', 'stale claim')
    from moved m;

  select u.total, u.certificates into v_used, v_cert_used from private.email_quota_used() u;
  select count(*)::integer into v_req_used
    from private.email_quota_log l
   where l.refunded_at is null and l.claimed_at > now() - interval '24 hours'
     and l.kind in ('org_request_received', 'org_request_received_admin');
  v_room      := least(p_limit, greatest(coalesce(v_daily, 0) - v_used, 0));
  v_cert_room := least(v_room, greatest(coalesce(v_cert_limit, 0) - v_cert_used, 0));
  v_req_room  := least(v_room, greatest(coalesce(v_req_limit, 0) - v_req_used, 0));
  if v_room = 0 then
    return;   -- the 24-hour limit is reached: everything stays queued, nothing uses an attempt
  end if;

  return query
  with other_due as (
    select o.id, o.next_attempt_at, o.created_at from private.email_outbox o
     where o.status = 'queued' and o.next_attempt_at <= now()
       and o.kind not in ('certificate_issued', 'org_request_received', 'org_request_received_admin')
       and (o.recipient is not null or v_inbox is not null)
     order by o.next_attempt_at, o.created_at
     limit v_room
     for update skip locked
  ), request_due as (
    select o.id, o.next_attempt_at, o.created_at from private.email_outbox o
     where o.status = 'queued' and o.next_attempt_at <= now()
       and o.kind in ('org_request_received', 'org_request_received_admin')
       and (o.recipient is not null or v_inbox is not null)
       and v_req_room > 0
     order by o.next_attempt_at, o.created_at
     limit v_req_room
     for update skip locked
  ), cert_due as (
    select o.id, o.next_attempt_at, o.created_at from private.email_outbox o
     where o.status = 'queued' and o.next_attempt_at <= now() and o.kind = 'certificate_issued'
       and v_cert_room > 0
     order by o.next_attempt_at, o.created_at
     limit v_cert_room
     for update skip locked
  ), due as (
    select d.id from (
      select x.id, 0 as rank, x.next_attempt_at, x.created_at from other_due x
      union all
      select r.id, 0 as rank, r.next_attempt_at, r.created_at from request_due r
      union all
      select y.id, 1 as rank, y.next_attempt_at, y.created_at from cert_due y
    ) d
    order by d.rank, d.next_attempt_at, d.created_at
    limit v_room
  ), claimed as (
    update private.email_outbox o
       set status     = 'sending',
           attempts   = o.attempts + 1,
           claimed_at = now(),
           updated_at = now(),
           recipient  = coalesce(o.recipient, v_inbox::extensions.citext)
      from due where o.id = due.id
    returning o.id, o.kind, o.recipient, o.data, o.attempts, o.org_id
  ), logged as (
    insert into private.email_events (outbox_id, event, detail)
    select c.id, 'claimed', jsonb_build_object('attempt', c.attempts) from claimed c
  ), counted as (
    insert into private.email_quota_log (outbox_id, kind)
    select c.id, c.kind from claimed c
  )
  select c.id, c.kind, c.recipient::text, c.data, c.attempts, c.org_id from claimed c;
end;
$$;

-- 3. Request documents: daily byte caps -----------------------------------------------------------------
create table private.organization_request_document_bytes (
  id          bigint generated always as identity primary key,
  ip_hash     text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  bytes       bigint not null check (bytes > 0),
  recorded_at timestamptz not null default now()
);
comment on table private.organization_request_document_bytes is
  '0037: hashed address and total document bytes of each stored workspace request with documents, for the 50 MB per-address daily cap. No raw address; pruned after one day. No client role can reach it.';
create index organization_request_document_bytes_lookup on private.organization_request_document_bytes (ip_hash, recorded_at);
revoke all on table private.organization_request_document_bytes from public, anon, authenticated, service_role;

create function private.request_document_limits(out per_address_bytes bigint, out global_bytes bigint)
language sql
immutable
set search_path = ''
as $$ select 52428800::bigint, 524288000::bigint $$;   -- 50 MB per hashed address, 500 MB in total, per rolling 24 hours
revoke all on function private.request_document_limits() from public, anon, authenticated, service_role;

-- Same signature and result as 0025. The checks run under 0025's two advisory locks (taken here first, in
-- the same order; they are re-entrant), so two submissions cannot both pass a cap.
create or replace function public.submit_organization_request_with_documents(p_request jsonb, p_ip_hash text, p_documents jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bytes  bigint := 0;
  v_result jsonb;
begin
  -- Sizes as 0025 will accept them; anything malformed is refused there with its own message.
  if p_ip_hash ~ '^[0-9a-f]{64}$' and jsonb_typeof(p_documents) = 'array' then
    select coalesce(sum((e.value ->> 'size_bytes')::bigint), 0) into v_bytes
      from jsonb_array_elements(p_documents) e
     where jsonb_typeof(e.value) = 'object' and jsonb_typeof(e.value -> 'size_bytes') = 'number'
       and (e.value ->> 'size_bytes') ~ '^[0-9]{1,9}$';
  end if;

  if v_bytes > 0 then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('aqs.org_request:' || p_ip_hash, 0));
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('aqs.org_request:all', 0));
    -- A resend that 0025 will answer as a duplicate stores nothing, so it is not counted or refused here.
    if exists (select 1 from private.organization_requests r
                where r.contact_email = lower(private.request_text(p_request, 'contact_email'))::extensions.citext
                  and lower(r.organization_name) = lower(private.request_text(p_request, 'organization_name'))
                  and r.submitted_at > now() - interval '10 minutes') then
      v_bytes := 0;
    end if;
  end if;

  if v_bytes > 0 then
    delete from private.organization_request_document_bytes where recorded_at < now() - interval '1 day';
    if (select coalesce(sum(b.bytes), 0) from private.organization_request_document_bytes b
         where b.ip_hash = p_ip_hash and b.recorded_at > now() - interval '24 hours') + v_bytes
       > (select l.per_address_bytes from private.request_document_limits() l) then
      raise exception 'AQS: too many requests from this connection; try again later' using errcode = '54000';
    end if;
    if (select coalesce(sum(d.size_bytes), 0) from private.organization_request_documents d
         where d.created_at > now() - interval '24 hours') + v_bytes
       > (select l.global_bytes from private.request_document_limits() l) then
      raise exception 'AQS: the request service is busy; try again later' using errcode = '54000';
    end if;
  end if;

  v_result := private.submit_organization_request(p_request, p_ip_hash, p_documents);

  if v_bytes > 0 and not coalesce((v_result ->> 'duplicate')::boolean, false) then
    insert into private.organization_request_document_bytes (ip_hash, bytes) values (p_ip_hash, v_bytes);
  end if;
  return v_result;
end;
$$;
comment on function public.submit_organization_request_with_documents(jsonb, text, jsonb) is
  '0025 (A5), 0037: store one workspace request and register its documents, within the daily document caps (50 MB per hashed address, 500 MB in total); returns {reference, request_id, duplicate, documents: [{id, object_path, sha256}]}. Service role only (the organisation-request Edge Function).';
