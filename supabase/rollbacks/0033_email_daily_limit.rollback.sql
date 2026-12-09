-- Rollback of 0033 (email daily limit): restores the 0024 definitions exactly.
-- DATA: drops private.email_quota_log (the count of recently claimed emails) and the two limit columns.
-- Queued emails are untouched. After rollback, email-send can again claim up to 50 per call with no daily
-- limit, so pause the scheduler first (cron.unschedule('aqs-email-send')).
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
                             'operations_inbox_changed', new.operations_inbox is distinct from old.operations_inbox));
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
  v_inbox text := (select s.operations_inbox::text from private.email_settings s);
begin
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception 'AQS: the batch size must be between 1 and 50' using errcode = '22023';
  end if;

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

  return query
  with due as (
    select o.id from private.email_outbox o
     where o.status = 'queued' and o.next_attempt_at <= now()
       and (o.recipient is not null or v_inbox is not null)
     order by o.next_attempt_at, o.created_at
     limit p_limit
     for update skip locked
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
  )
  select c.id, c.kind, c.recipient::text, c.data, c.attempts, c.org_id from claimed c;
end;
$$;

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
  )
  select count(*) into v_count from released;
  return v_count;
end;
$$;

drop function private.email_quota_status();
drop function private.email_quota_used();
drop table private.email_quota_log;
drop function private.email_quota_log_guard();
alter table private.email_settings
  drop constraint email_settings_certificate_within_daily,
  drop column certificate_daily_limit,
  drop column daily_recipient_limit;

commit;
