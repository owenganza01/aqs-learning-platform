-- Rollback of 0037 (request abuse limits): restores 0033's email_claim_batch and email_settings_guard and
-- 0025's submit_organization_request_with_documents exactly.
-- DATA: drops private.email_settings.request_daily_limit and private.organization_request_document_bytes
-- (hashed addresses and byte counts of the last day only). Queued emails and stored requests are untouched.
-- After rollback, request emails can again use the whole daily limit and documents have no daily cap.
-- Runs as one transaction, like the other rollbacks.
begin;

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
                  else '{}'::jsonb end);
  return new;
end;
$$;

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
  v_used       integer;
  v_cert_used  integer;
  v_room       integer;
  v_cert_room  integer;
begin
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception 'AQS: the batch size must be between 1 and 50' using errcode = '22023';
  end if;

  -- One claimer at a time: the quota check and the claim happen under the same lock, so concurrent runs
  -- (two scheduler ticks, a manual call) cannot both spend the same remaining quota. Released at commit.
  perform pg_advisory_xact_lock(hashtextextended('aqs:email_claim_batch', 0));

  select s.operations_inbox::text, s.daily_recipient_limit, s.certificate_daily_limit
    into v_inbox, v_daily, v_cert_limit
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
  v_room      := least(p_limit, greatest(coalesce(v_daily, 0) - v_used, 0));
  v_cert_room := least(v_room, greatest(coalesce(v_cert_limit, 0) - v_cert_used, 0));
  if v_room = 0 then
    return;   -- the 24-hour limit is reached: everything stays queued, nothing uses an attempt
  end if;

  return query
  with other_due as (
    select o.id, o.next_attempt_at, o.created_at from private.email_outbox o
     where o.status = 'queued' and o.next_attempt_at <= now() and o.kind <> 'certificate_issued'
       and (o.recipient is not null or v_inbox is not null)
     order by o.next_attempt_at, o.created_at
     limit v_room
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

create or replace function public.submit_organization_request_with_documents(p_request jsonb, p_ip_hash text, p_documents jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return private.submit_organization_request(p_request, p_ip_hash, p_documents);
end;
$$;
comment on function public.submit_organization_request_with_documents(jsonb, text, jsonb) is
  '0025 (A5): store one workspace request and register its documents; returns {reference, request_id, duplicate, documents: [{id, object_path, sha256}]}. Service role only (the organisation-request Edge Function).';

drop function private.request_document_limits();
drop table private.organization_request_document_bytes;
alter table private.email_settings drop column request_daily_limit;

commit;
