-- =============================================================================
-- 0033 (A3, A11): a daily recipient limit for application email, enforced in the database.
--
-- Why: application email is sent from one Gmail account (owner decision, 7 December 2026). Gmail limits
-- an account to about 500 recipients in a rolling 24 hours, and the Supabase Auth emails (sign-up
-- confirmation, password reset) use the same account. Until now nothing limited how many emails
-- email-send could claim: a scheduler that runs every minute could try thousands a day.
--
-- What it does:
--   * private.email_settings gains daily_recipient_limit (default 150) and certificate_daily_limit
--     (default 50, never more than the daily limit). Both are set only by the owner in SQL. With the
--     Supabase Auth email rate at 5 an hour (at most 120 a day), the shared Gmail account sends at most
--     about 270 a day, leaving room for the owner's own mail under Gmail's ~500 (review of 8 December 2026).
--   * private.email_quota_log: one row per claimed email (every email has exactly one recipient).
--     A row released before any send attempt (public.email_release) is marked refunded and stops counting.
--     Stale claims keep their row: the sender may have sent before it stopped, so the count stays safe.
--     Retention: rows from the last 25 hours can never be deleted, and an outbox row that still has a
--     quota row cannot be deleted (on delete restrict, as for 0024's event history), so no clean-up of
--     the outbox can shrink the 24-hour count. Older rows may be pruned later, log first, then outbox.
--   * public.email_claim_batch (same signature and result as 0024) now:
--       - takes one transaction-scoped advisory lock, so two runs can never both spend the same quota;
--       - counts the recipients claimed in the last 24 hours (rolling, like Gmail);
--       - claims at most what is left, and at most what is left of the certificate limit for
--         certificate_issued;
--       - claims request, decision and invitation emails before certificate emails, oldest first.
--     Emails that do not fit stay 'queued'. They use no attempt and are not failed, so a backlog after a
--     pause is sent oldest first as the 24-hour window moves. Nothing is dropped.
--   * private.email_quota_status(): counts for the owner (used, left, queued, failed, oldest queued).
--     Not callable by any client role.
-- Retries are unchanged (8 attempts with backoff up to 6 hours, then 'failed', visible in the outbox and
-- its event log).
--
-- Rollback: supabase/rollbacks/0033_email_daily_limit.rollback.sql (restores 0024's function exactly;
-- the quota log is dropped).
-- =============================================================================

-- 1. Settings ---------------------------------------------------------------------------------------
alter table private.email_settings
  add column daily_recipient_limit   integer not null default 150 check (daily_recipient_limit between 1 and 2000),
  add column certificate_daily_limit integer not null default 50 check (certificate_daily_limit between 0 and 2000),
  add constraint email_settings_certificate_within_daily check (certificate_daily_limit <= daily_recipient_limit);

comment on column private.email_settings.daily_recipient_limit is
  '0033: most recipients application email may claim in any rolling 24 hours. Keep it, plus the Supabase Auth email rate, under the sending account''s own limit.';
comment on column private.email_settings.certificate_daily_limit is
  '0033: most certificate_issued emails in any rolling 24 hours (part of daily_recipient_limit, not in addition).';

-- The guard keeps auditing every change exactly as in 0024; when a limit changes it also records the new
-- limits (numbers only, never the address).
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

-- 2. The quota log ----------------------------------------------------------------------------------
create table private.email_quota_log (
  id           bigint generated always as identity primary key,
  outbox_id    uuid not null references private.email_outbox (id) on delete restrict,
  kind         text not null,
  claimed_at   timestamptz not null default now(),
  refunded_at  timestamptz
);
comment on table private.email_quota_log is
  '0033: one row per claimed email (one recipient each). Counts toward the rolling 24-hour limit unless refunded (released before any send attempt). Rows from the last 25 hours cannot be deleted; the outbox row cannot be deleted while a quota row points to it. No client role can reach it.';
create index email_quota_log_window on private.email_quota_log (claimed_at) where refunded_at is null;
create index email_quota_log_outbox on private.email_quota_log (outbox_id, claimed_at desc);
revoke all on table private.email_quota_log from public, anon, authenticated, service_role;

-- Only refunded_at may change, and only once. A row may be deleted only when it is older than 25 hours
-- (outside the rolling window, with an hour's margin), so retention can never shrink the current count.
create function private.email_quota_log_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.refunded_at is null and new.refunded_at is not null
       and (new.id, new.outbox_id, new.kind, new.claimed_at) = (old.id, old.outbox_id, old.kind, old.claimed_at) then
      return new;
    end if;
    raise exception 'AQS: the email quota log only records a refund once';
  elsif tg_op = 'DELETE' then
    if old.claimed_at > now() - interval '25 hours' then
      raise exception 'AQS: quota rows from the last 25 hours cannot be deleted';
    end if;
    return old;
  end if;
  raise exception 'AQS: the email quota log cannot be truncated';
end;
$$;
create trigger email_quota_log_update   before update or delete on private.email_quota_log for each row       execute function private.email_quota_log_guard();
create trigger email_quota_log_truncate before truncate          on private.email_quota_log for each statement execute function private.email_quota_log_guard();

-- Recipients counted now (rolling 24 hours), in total and for certificate emails.
create function private.email_quota_used(out total integer, out certificates integer)
language sql
stable
set search_path = ''
as $$
  select count(*)::integer,
         (count(*) filter (where l.kind = 'certificate_issued'))::integer
    from private.email_quota_log l
   where l.refunded_at is null and l.claimed_at > now() - interval '24 hours';
$$;

-- 3. Claiming within the limit ----------------------------------------------------------------------
-- Same signature, result and stale-claim handling as 0024. Changes: the advisory lock, the quota, the
-- certificate share, and the order (non-certificate kinds first, then oldest due first).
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

-- A released email was never attempted: its latest quota row is refunded. (Unchanged otherwise from 0024.)
create or replace function public.email_release(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  with released as (
    update private.email_outbox o
       set status = 'queued', attempts = greatest(o.attempts - 1, 0), next_attempt_at = now(), updated_at = now()
     where o.id = any (coalesce(p_ids, '{}')) and o.status = 'sending'
    returning o.id
  ), logged as (
    insert into private.email_events (outbox_id, event) select r.id, 'released' from released r
  ), refunded as (
    update private.email_quota_log l
       set refunded_at = now()
     where l.id in (select distinct on (q.outbox_id) q.id
                      from private.email_quota_log q
                     where q.outbox_id in (select r.id from released r) and q.refunded_at is null
                     order by q.outbox_id, q.claimed_at desc, q.id desc)
  )
  select count(*) into v_count from released;
  return v_count;
end;
$$;

-- 4. Status for the owner (SQL editor as postgres; no client role; not security definer) ----------------
create function private.email_quota_status()
returns table (daily_limit integer, used_24h integer, left_24h integer,
               certificate_limit integer, certificates_24h integer,
               queued integer, queued_due integer, sending integer, failed integer, oldest_queued_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select s.daily_recipient_limit, u.total, greatest(s.daily_recipient_limit - u.total, 0),
         s.certificate_daily_limit, u.certificates,
         (select count(*)::integer from private.email_outbox o where o.status = 'queued'),
         (select count(*)::integer from private.email_outbox o where o.status = 'queued' and o.next_attempt_at <= now()),
         (select count(*)::integer from private.email_outbox o where o.status = 'sending'),
         (select count(*)::integer from private.email_outbox o where o.status = 'failed'),
         (select min(o.created_at) from private.email_outbox o where o.status = 'queued')
    from private.email_settings s, private.email_quota_used() u;
$$;
comment on function private.email_quota_status() is
  '0033: application email quota and queue counts, for the owner in the SQL editor. No client role can call it.';

revoke all on function private.email_quota_used() from public, anon, authenticated, service_role;
revoke all on function private.email_quota_status() from public, anon, authenticated, service_role;
revoke all on function private.email_quota_log_guard() from public, anon, authenticated, service_role;
