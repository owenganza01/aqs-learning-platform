-- =============================================================================
-- Tests for migration 0038 (retention and deletion, OD-12, owner decisions of 21 December 2026).
-- Synthetic rows only; the whole file is rolled back. now() is constant inside the transaction.
--
-- Checks: only the service role can plan or apply; a plan changes nothing; documents of requests declined
-- more than 90 days ago are deleted only when their ids are passed (files already removed), never those of
-- approved, recent or undecided requests; finished emails older than 90 days go with their events and
-- resolved held events, while queued or recent ones and those with a held event stay; attempts older than
-- 30 days go; audit rows older than 2 years go; the append-only tables still refuse DELETE outside a
-- retention run, and UPDATE always; every run is logged.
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
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('t.' || p_name)::uuid $$;
grant execute on function pg_temp.id(text) to anon, authenticated, service_role;

select plan(30);

-- Fixtures ---------------------------------------------------------------------------------------------
create function pg_temp.request(p_name text, p_status text, p_decided interval) returns uuid language sql as $$
  insert into private.organization_requests (organization_name, organization_type, country, contact_name, contact_email,
         contact_role, learner_range, status, review_started_at, decided_at, decision_note, submitted_at)
  values (p_name, 'company', 'Kenya', 'ZZ Retention Contact', 'contact@zz-retention.example.test', 'Owner', '1-25',
          p_status, case when p_status = 'new' then null else now() - p_decided - interval '1 day' end,
          case when p_status = 'declined' then now() - p_decided end,
          case when p_status = 'declined' then 'ZZ not a fit' end, now() - p_decided - interval '2 days')
  returning id;
$$;
create function pg_temp.document(p_request uuid) returns uuid language sql as $$
  insert into private.organization_request_documents (request_id, file_name, content_type, size_bytes, sha256, object_path, uploaded_at)
  values (p_request, 'zz.pdf', 'application/pdf', 10, repeat('a', 64), p_request::text || '/' || gen_random_uuid()::text || '.pdf', now() - interval '200 days')
  returning id;
$$;
select set_config('t.old_declined', pg_temp.request('ZZ Old Declined', 'declined', interval '91 days')::text, true);
select set_config('t.new_declined', pg_temp.request('ZZ New Declined', 'declined', interval '10 days')::text, true);
select set_config('t.undecided', pg_temp.request('ZZ Undecided', 'new', interval '200 days')::text, true);
select set_config('t.doc_old1', pg_temp.document(pg_temp.id('old_declined'))::text, true);
select set_config('t.doc_old2', pg_temp.document(pg_temp.id('old_declined'))::text, true);
select set_config('t.doc_new', pg_temp.document(pg_temp.id('new_declined'))::text, true);
select set_config('t.doc_undecided', pg_temp.document(pg_temp.id('undecided'))::text, true);

create function pg_temp.mail(p_status text, p_age interval) returns uuid language sql as $$
  insert into private.email_outbox (kind, recipient, dedupe_key, status, provider_message_id, created_at, claimed_at)
  values ('org_request_declined', 'zz-mail@zz-retention.example.test', 'zz-' || gen_random_uuid()::text, p_status,
          case when p_status in ('accepted', 'delivered', 'bounced', 'complained') then 'zz-provider-' || gen_random_uuid()::text end,
          now() - p_age, case when p_status = 'sending' then now() end)
  returning id;
$$;
select set_config('t.mail_old', pg_temp.mail('delivered', interval '91 days')::text, true);
select set_config('t.mail_failed_old', pg_temp.mail('failed', interval '120 days')::text, true);
select set_config('t.mail_recent', pg_temp.mail('delivered', interval '10 days')::text, true);
select set_config('t.mail_queued_old', pg_temp.mail('queued', interval '120 days')::text, true);
select set_config('t.mail_held_old', pg_temp.mail('accepted', interval '120 days')::text, true);
insert into private.email_events (outbox_id, event, occurred_at)
values (pg_temp.id('mail_old'), 'queued', now() - interval '91 days'), (pg_temp.id('mail_old'), 'delivered', now() - interval '90 days'),
       (pg_temp.id('mail_recent'), 'delivered', now() - interval '9 days');
insert into private.email_held_events (provider_message_id, provider_event_id, event, occurred_at, state, outbox_id, resolved_at)
values ('zz-pm-1', 'zz-pe-1', 'delivered', now() - interval '91 days', 'applied', pg_temp.id('mail_old'), now() - interval '90 days'),
       ('zz-pm-2', 'zz-pe-2', 'delivered', now() - interval '1 hour', 'held', pg_temp.id('mail_held_old'), null);

insert into private.organization_request_attempts (ip_hash, attempted_at, outcome)
values (repeat('0', 64), now() - interval '31 days', 'rejected'), (repeat('1', 64), now() - interval '29 days', 'rejected');
insert into private.organization_audit (actor_id, org_id, action, target_user_id, detail, occurred_at)
values (null, null, 'zz.retention_old', null, '{}', now() - interval '2 years 1 day'),
       (null, null, 'zz.retention_new', null, '{}', now() - interval '2 years' + interval '1 day');

-- 1-4. Who may call ------------------------------------------------------------------------------------
select ok(has_function_privilege('service_role', 'public.retention_plan()', 'execute')
          and has_function_privilege('service_role', 'public.retention_apply(uuid[])', 'execute')
          and has_function_privilege('service_role', 'public.retention_record_dry_run()', 'execute'),
  'the service role (retention-run) can plan, apply and record a dry run');
select ok(not has_function_privilege('authenticated', 'public.retention_apply(uuid[])', 'execute')
          and not has_function_privilege('anon', 'public.retention_apply(uuid[])', 'execute'),
  'signed-in and signed-out callers cannot delete');
select ok(not has_function_privilege('authenticated', 'public.retention_plan()', 'execute')
          and not has_function_privilege('anon', 'public.retention_plan()', 'execute'),
  'signed-in and signed-out callers cannot see the plan');
select ok(not has_table_privilege('service_role', 'private.retention_runs', 'select')
          and not has_table_privilege('authenticated', 'private.retention_runs', 'select'),
  'no client role reads the run log directly');

-- 5-8. The plan changes nothing ----------------------------------------------------------------------------
set local role service_role;
select set_config('t.plan', public.retention_plan()::text, true);
reset role;
select is((current_setting('t.plan')::jsonb ->> 'request_documents')::int, 2, 'the plan counts the two documents of the old declined request');
select is((select array_agg(x ->> 'id' order by x ->> 'id') from jsonb_array_elements(current_setting('t.plan')::jsonb -> 'documents') x),
          (select array_agg(id::text order by id::text) from unnest(array[pg_temp.id('doc_old1'), pg_temp.id('doc_old2')]) id),
  'the plan lists exactly those two documents with their paths');
select is((current_setting('t.plan')::jsonb ->> 'emails')::int, 2, 'the plan counts the two finished emails older than 90 days');
select is((select count(*)::int from private.organization_request_documents where request_id = pg_temp.id('old_declined')), 2,
  'planning deleted nothing');

-- 9-10. Outside a retention run the guards still refuse ------------------------------------------------
select throws_ok($$ delete from private.organization_request_documents where id = pg_temp.id('doc_old1') $$, 'P0001', null,
  'a request document cannot be deleted outside a retention run');
select throws_ok($$ delete from private.organization_audit where action = 'zz.retention_old' $$, 'P0001', null,
  'an audit row cannot be deleted outside a retention run');

-- 11-24. Apply: only the file-confirmed documents, and only what is due -----------------------------------
set local role service_role;
select set_config('t.run', public.retention_apply(array[pg_temp.id('doc_old1'), pg_temp.id('doc_new'), pg_temp.id('doc_undecided')])::text, true);
reset role;
select is((current_setting('t.run')::jsonb ->> 'request_documents')::int, 1, 'one document was deleted');
select is_empty($$ select 1 from private.organization_request_documents where id = pg_temp.id('doc_old1') $$,
  'the passed, due document is gone');
select isnt_empty($$ select 1 from private.organization_request_documents where id = pg_temp.id('doc_old2') $$,
  'a due document whose file was not confirmed removed (not passed) stays');
select isnt_empty($$ select 1 from private.organization_request_documents where id in (pg_temp.id('doc_new'), pg_temp.id('doc_undecided')) having count(*) = 2 $$,
  'documents of a recently declined or undecided request stay, even when passed');
select isnt_empty($$ select 1 from private.organization_requests where id = pg_temp.id('old_declined') $$,
  'the declined request itself stays');
select is_empty($$ select 1 from private.email_outbox where id in (pg_temp.id('mail_old'), pg_temp.id('mail_failed_old')) $$,
  'finished emails older than 90 days are gone');
select is_empty($$ select 1 from private.email_events where outbox_id = pg_temp.id('mail_old') $$, 'with their events');
select is_empty($$ select 1 from private.email_held_events where provider_event_id = 'zz-pe-1' $$, 'and their resolved held events');
select isnt_empty($$ select 1 from private.email_outbox where id in (pg_temp.id('mail_recent'), pg_temp.id('mail_queued_old'), pg_temp.id('mail_held_old')) having count(*) = 3 $$,
  'recent, still-queued and held-event emails stay');
select isnt_empty($$ select 1 from private.email_events where outbox_id = pg_temp.id('mail_recent') $$, 'a recent email keeps its events');
select is((select array_agg(ip_hash) from private.organization_request_attempts where ip_hash in (repeat('0', 64), repeat('1', 64))), array[repeat('1', 64)],
  'request attempts older than 30 days are gone; newer ones stay');
select is((select array_agg(action) from private.organization_audit where action like 'zz.retention_%'), array['zz.retention_new'],
  'organisation audit rows older than 2 years are gone; newer ones stay');
select is((select count(*)::int from private.retention_runs where not dry_run and counts = current_setting('t.run')::jsonb), 1,
  'the run is logged with its counts');
select is(current_setting('aqs.retention_run', true), 'off', 'the retention switch is off again after the run');

-- 25-27. Still append-only after a run ---------------------------------------------------------------
select throws_ok($$ update private.organization_audit set action = 'x' where action = 'zz.retention_new' $$, 'P0001', null,
  'audit rows still cannot be changed');
select throws_ok($$ delete from private.email_events where outbox_id = pg_temp.id('mail_recent') $$, 'P0001', null,
  'email events still cannot be deleted outside a run');
select throws_ok($$ delete from private.retention_runs $$, 'P0001', null, 'the run log cannot be deleted');

-- 28-30. The scheduler's secret check ------------------------------------------------------------------
set local role service_role;
select is(public.retention_caller_ok('anything-at-all-long-enough-0123456789'), false, 'without the Vault secret every caller is refused');
reset role;
select vault.create_secret('zz-retention-secret-0123456789-abcdefghij', 'aqs_retention_secret');
set local role service_role;
select is(public.retention_caller_ok('zz-retention-secret-0123456789-abcdefghij'), true, 'the Vault secret is accepted');
select is(public.retention_caller_ok('zz-retention-secret-0123456789-abcdefghiX'), false, 'any other value is refused');
reset role;

select * from finish();
rollback;
