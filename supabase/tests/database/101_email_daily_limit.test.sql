-- =============================================================================
-- Tests for migration 0033 (email daily limit; A3, A11; 8 December 2026). Synthetic addresses only; the
-- whole file is rolled back.
--
-- Checks: the settings and their bounds; the rolling 24-hour count (old rows do not count, refunded rows
-- do not count); a claim never exceeds what is left; emails that do not fit stay queued with no attempt
-- used (no loss, no failure); the certificate share; request and invitation emails before certificates;
-- oldest first after a pause (backlog); a retry counts again; release refunds; stale claims stay counted;
-- the attempts cap still ends in 'failed'; the log only records a refund once; no client role reaches the
-- log, the settings or the status; the settings change is audited without the address; outbox clean-up
-- cannot erase quota history inside the window (review of 8 December 2026).
-- Two claimers at the same time: scripts/db-sandbox/email-quota-concurrency-check.sh.
-- now() is constant inside the test transaction.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
             join pg_depend d on d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
             join pg_extension e on e.oid = d.refobjid and e.extname = 'pgtap'
  loop execute format('grant execute on function %s to anon, authenticated, service_role', f); end loop;
end $$;

-- Test-owner helpers.
create function pg_temp.mail(p_n integer, p_kind text default 'org_request_received', p_due interval default '0 seconds')
returns uuid language plpgsql as $$
declare v uuid;
begin
  if p_kind = 'certificate_issued' then
    v := private.enqueue_email('certificate_issued', format('zz.cert%s@example.test', p_n),
           jsonb_build_object('learner_name', 'ZZ Learner', 'course_title', 'ZZ Course', 'certificate_path', format('/certificates/ZZ%s', p_n)),
           format('zz-quota-cert-%s', p_n));
  else
    v := private.enqueue_email('org_request_received', format('zz.req%s@example.test', p_n),
           jsonb_build_object('organization_name', 'ZZ Org', 'contact_name', 'ZZ Contact', 'reference', format('REQ-%s', p_n)),
           format('zz-quota-req-%s', p_n));
  end if;
  update private.email_outbox set next_attempt_at = now() - interval '1 hour' + p_due where id = v;
  return v;
end $$;
create function pg_temp.claim(p_limit integer) returns setof uuid language plpgsql as $$
begin
  set local role service_role;
  return query select c.id from public.email_claim_batch(p_limit) c;
  reset role;
end $$;
create function pg_temp.used() returns integer language sql as $$ select used_24h from private.email_quota_status() $$;
create function pg_temp.st(p uuid) returns text language sql as $$ select status from private.email_outbox where id = p $$;
create function pg_temp.att(p uuid) returns integer language sql as $$ select attempts from private.email_outbox where id = p $$;
create function pg_temp.limits(p_daily integer, p_cert integer) returns void language sql as $$
  update private.email_settings set daily_recipient_limit = p_daily, certificate_daily_limit = p_cert;
$$;
create function pg_temp.only_due(p_ids uuid[]) returns void language sql as $$
  update private.email_outbox
     set next_attempt_at = case when id = any (p_ids) then now() - interval '1 second' else now() + interval '1 day' end
   where status = 'queued';
$$;

select plan(45);

-- 1-6. Settings ---------------------------------------------------------------------------------------
select is((select daily_recipient_limit from private.email_settings), 150, 'the daily recipient limit defaults to 150');
select is((select certificate_daily_limit from private.email_settings), 50, 'the certificate limit defaults to 50');
select throws_ok($$ update private.email_settings set certificate_daily_limit = 151 $$, '23514', null,
  'the certificate limit cannot exceed the daily limit');
select throws_ok($$ update private.email_settings set daily_recipient_limit = 0 $$, '23514', null,
  'the daily limit cannot be zero');
select throws_ok($$ update private.email_settings set daily_recipient_limit = 2001 $$, '23514', null,
  'the daily limit cannot exceed 2000');
select pg_temp.limits(5, 2);
select ok((select detail = '{"daily_recipient_limit": 5, "certificate_daily_limit": 2, "operations_inbox_set": false, "operations_inbox_changed": false}'::jsonb
             from private.organization_audit where action = 'email.settings_change' order by occurred_at desc, id desc limit 1),
  'a limit change is audited with the numbers and without any address');

-- 7-11. No client role reaches the quota ---------------------------------------------------------------
select ok(not has_table_privilege('authenticated', 'private.email_quota_log', 'select')
          and not has_table_privilege('anon', 'private.email_quota_log', 'select')
          and not has_table_privilege('service_role', 'private.email_quota_log', 'select,insert,update,delete'),
  'no client role and not service_role can read or write the quota log');
select ok(not has_function_privilege('authenticated', 'private.email_quota_status()', 'execute')
          and not has_function_privilege('service_role', 'private.email_quota_status()', 'execute')
          and not has_function_privilege('anon', 'private.email_quota_status()', 'execute'),
  'no client role can read the quota status');
select ok(not has_function_privilege('authenticated', 'private.email_quota_used()', 'execute')
          and not has_function_privilege('service_role', 'private.email_quota_used()', 'execute'),
  'no client role can call the counter');
select ok(has_function_privilege('service_role', 'public.email_claim_batch(integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.email_claim_batch(integer)', 'execute')
          and not has_function_privilege('anon', 'public.email_claim_batch(integer)', 'execute'),
  'only service_role can claim, as before');
select ok(has_function_privilege('service_role', 'public.email_release(uuid[])', 'execute')
          and not has_function_privilege('authenticated', 'public.email_release(uuid[])', 'execute'),
  'only service_role can release, as before');

-- 12-19. The limit, the certificate share and the order ---------------------------------------------
-- Four request emails and four certificate emails, all due. Certificates were queued first.
select set_config('t.c1', pg_temp.mail(1, 'certificate_issued', '-10 minutes')::text, true);
select set_config('t.c2', pg_temp.mail(2, 'certificate_issued', '-9 minutes')::text, true);
select set_config('t.c3', pg_temp.mail(3, 'certificate_issued', '-8 minutes')::text, true);
select set_config('t.c4', pg_temp.mail(4, 'certificate_issued', '-7 minutes')::text, true);
select set_config('t.r1', pg_temp.mail(1, 'org_request_received', '-6 minutes')::text, true);
select set_config('t.r2', pg_temp.mail(2, 'org_request_received', '-5 minutes')::text, true);
select set_config('t.r3', pg_temp.mail(3, 'org_request_received', '-4 minutes')::text, true);
select set_config('t.r4', pg_temp.mail(4, 'org_request_received', '-3 minutes')::text, true);

create temp table first_claim as select * from pg_temp.claim(50) as id;
select is((select count(*)::int from first_claim), 5, 'a batch of 50 claims only the 5 left in the 24-hour limit');
select is((select count(*)::int from first_claim f join private.email_outbox o on o.id = f.id where o.kind = 'org_request_received'), 4,
  'all four request emails are claimed first, although the certificates were queued earlier');
select is((select count(*)::int from first_claim f join private.email_outbox o on o.id = f.id where o.kind = 'certificate_issued'), 1,
  'one certificate email fills the last place');
select ok(exists (select 1 from first_claim where id = current_setting('t.c1')::uuid),
  'the oldest certificate email is the one claimed');
select is(pg_temp.used(), 5, 'the quota status counts 5 recipients in the last 24 hours');
select is((select count(*)::int from pg_temp.claim(50)), 0, 'with the limit reached, a further claim returns nothing');
select ok(pg_temp.st(current_setting('t.c2')::uuid) = 'queued' and pg_temp.att(current_setting('t.c2')::uuid) = 0
          and pg_temp.st(current_setting('t.c4')::uuid) = 'queued' and pg_temp.att(current_setting('t.c4')::uuid) = 0,
  'emails that did not fit stay queued and used no attempt (nothing lost, nothing failed)');
select is((select queued_due from private.email_quota_status()), 3, 'the status shows the 3 waiting emails');

-- 20-24. Release refunds; the certificate share holds ------------------------------------------------
set local role service_role;
select is(public.email_release(array[current_setting('t.r4')::uuid]), 1, 'an email not attempted is released');
reset role;
select is(pg_temp.used(), 4, 'the released email no longer counts');
select ok((select refunded_at is not null from private.email_quota_log where outbox_id = current_setting('t.r4')::uuid),
  'its quota row is marked refunded');
-- One place is free. r4 is due again and is a request email, so it goes before the certificates.
select is((select array_agg(id)::text from pg_temp.claim(50) as id), array[current_setting('t.r4')::uuid]::text,
  'the free place goes to the released request email, not to a waiting certificate');
select pg_temp.limits(10, 2);
-- Five places are free now, but one certificate is already counted and the certificate share is 2.
select is((select count(*)::int from pg_temp.claim(50)), 1, 'only one more certificate email is claimed: the certificate share is 2');

-- 25-28. Rolling window: old rows age out ------------------------------------------------------------
select is(pg_temp.used(), 6, '6 recipients are counted now');
insert into private.email_quota_log (outbox_id, kind, claimed_at)
values (current_setting('t.r1')::uuid, 'org_request_received', now() - interval '25 hours'),
       (current_setting('t.r2')::uuid, 'org_request_received', now() - interval '23 hours');
select is(pg_temp.used(), 7, 'a claim from 23 hours ago counts; one from 25 hours ago does not');
select is((select certificates_24h from private.email_quota_status()), 2, 'the status shows both certificate emails');
select is((select left_24h from private.email_quota_status()), 3, 'the status shows 3 places left');

-- 29-33. Retries count again; the attempts cap still fails ------------------------------------------
set local role service_role;
select is(public.email_mark_failed(current_setting('t.r1')::uuid, 'smtp 451 try later', false), 'queued',
  'a temporary failure is queued for a retry');
reset role;
select pg_temp.only_due(array[current_setting('t.r1')::uuid]);
select is((select array_agg(id)::text from pg_temp.claim(50) as id), array[current_setting('t.r1')::uuid]::text, 'the retry is claimed');
select is((select count(*)::int from private.email_quota_log where outbox_id = current_setting('t.r1')::uuid
             and refunded_at is null and claimed_at > now() - interval '24 hours'), 2,
  'the retry counts as a second recipient (each attempt may reach the provider)');
update private.email_outbox set attempts = private.email_max_attempts() where id = current_setting('t.r1')::uuid;
set local role service_role;
select is(public.email_mark_failed(current_setting('t.r1')::uuid, 'smtp 451 try later', false), 'failed',
  'after the last attempt the email is failed for good: no endless retries');
reset role;
select is((select failed from private.email_quota_status()), 1, 'the failed email is visible in the status');

-- 34-36. Stale claims stay counted ------------------------------------------------------------------
update private.email_outbox set claimed_at = now() - interval '20 minutes' where id = current_setting('t.r2')::uuid;
select pg_temp.only_due(array[]::uuid[]);
select is((select array_agg(id)::text from pg_temp.claim(50) as id), array[current_setting('t.r2')::uuid]::text,
  'a claim left for 15 minutes is put back in the queue and claimed again (there is room)');
select ok((select string_agg(event, ',' order by id) from private.email_events where outbox_id = current_setting('t.r2')::uuid) like '%reclaimed%',
  'the event history shows the stale claim');
select is((select count(*)::int from private.email_quota_log where outbox_id = current_setting('t.r2')::uuid
             and refunded_at is null and claimed_at > now() - interval '24 hours'), 3,
  'the stale claim still counts (the sender may have sent it), alongside the new claim and the older one');

-- 37-39. The log only records a refund, once -------------------------------------------------------
select throws_ok($$ update private.email_quota_log set claimed_at = now() - interval '2 days'
                     where outbox_id = current_setting('t.r3')::uuid $$, 'P0001', null,
  'a claim time cannot be moved back to free quota');
select throws_ok($$ update private.email_quota_log set refunded_at = now()
                     where outbox_id = current_setting('t.r4')::uuid and refunded_at is not null $$, 'P0001', null,
  'a refund cannot be recorded twice');
select throws_ok($$ truncate private.email_quota_log $$, 'P0001', null, 'the quota log cannot be emptied');

-- 40. Duplicates: the dedupe key still prevents a second email for the same event --------------------
select is(private.enqueue_email('org_request_received', 'zz.req1@example.test',
            jsonb_build_object('organization_name', 'ZZ Org', 'contact_name', 'ZZ Contact', 'reference', 'REQ-1'),
            'zz-quota-req-1'),
          current_setting('t.r1')::uuid, 'the same dedupe key returns the existing email, not a new one');

-- 41-45. Retention: clean-up cannot shrink the 24-hour count (review of 8 December 2026) ------------
-- An outbox row with no event history (inserted directly), so only the quota log can hold it.
insert into private.email_outbox (id, kind, recipient, dedupe_key)
values ('00000000-0000-4000-8000-0000000000aa', 'org_request_received', 'zz.ret@example.test', 'zz-quota-retention');
insert into private.email_quota_log (outbox_id, kind) values ('00000000-0000-4000-8000-0000000000aa', 'org_request_received');
select set_config('t.before', pg_temp.used()::text, true);
select throws_ok($$ delete from private.email_outbox where id = '00000000-0000-4000-8000-0000000000aa' $$, '23503', null,
  'an outbox row with recent quota history cannot be deleted (no cascade)');
select throws_ok($$ delete from private.email_quota_log where outbox_id = '00000000-0000-4000-8000-0000000000aa' $$, 'P0001', null,
  'a quota row from the last 25 hours cannot be deleted');
select lives_ok($$ delete from private.email_quota_log where claimed_at <= now() - interval '25 hours' $$,
  'a quota row older than 25 hours may be pruned (retention outside the window)');
select throws_ok($$ delete from private.email_outbox $$, '23503', null, 'a bulk outbox clean-up is refused while recent history exists');
select is(pg_temp.used(), current_setting('t.before')::int, 'after the clean-up attempts the 24-hour count is unchanged');

select * from finish();
rollback;
