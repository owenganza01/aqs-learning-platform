-- =============================================================================
-- Tests for migration 0037 (request abuse limits; security review, December 2026). Synthetic data only;
-- the whole file is rolled back. now() is constant inside the test transaction.
--
-- Checks: the request-email share and its bounds; request emails stop at the share and stay queued with no
-- attempt used, while a decision email queued later is still claimed; the certificate share is unchanged;
-- the smaller of the share and the daily limit applies; a share change is audited (number only); the daily
-- document caps per hashed address and in total refuse at the boundary and accept just under it, before
-- anything is stored; duplicates and requests without documents are not counted; no client role reaches
-- the new table or the entry point.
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

create function pg_temp.mail(p_n integer, p_kind text, p_age interval) returns uuid language plpgsql as $$
declare v uuid;
begin
  if p_kind = 'certificate_issued' then
    v := private.enqueue_email('certificate_issued', format('zz.cert%s@example.test', p_n),
           jsonb_build_object('learner_name', 'ZZ Learner', 'course_title', 'ZZ Course', 'certificate_path', format('/certificates/ZZ%s', p_n)),
           format('zz-0037-cert-%s', p_n));
  elsif p_kind = 'org_request_received_admin' then
    v := private.enqueue_email('org_request_received_admin', null,
           jsonb_build_object('organization_name', 'ZZ Org', 'reference', format('REQ-%s', p_n), 'request_id', gen_random_uuid()::text),
           format('zz-0037-adm-%s', p_n));
  else
    v := private.enqueue_email(p_kind, format('zz.%s%s@example.test', replace(p_kind, '_', ''), p_n),
           jsonb_build_object('organization_name', 'ZZ Org', 'contact_name', 'ZZ Contact', 'reference', format('REQ-%s', p_n)),
           format('zz-0037-%s-%s', p_kind, p_n));
  end if;
  update private.email_outbox set next_attempt_at = now() - p_age where id = v;
  return v;
end $$;
create function pg_temp.claim(p_limit integer) returns setof uuid language plpgsql as $$
begin
  set local role service_role;
  return query select c.id from public.email_claim_batch(p_limit) c;
  reset role;
end $$;
create function pg_temp.st(p uuid) returns text language sql as $$ select status from private.email_outbox where id = p $$;
create function pg_temp.att(p uuid) returns integer language sql as $$ select attempts from private.email_outbox where id = p $$;
create function pg_temp.hash(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
create function pg_temp.req(p_name text) returns jsonb language sql as $$
  select jsonb_build_object(
    'organization_name', p_name, 'organization_type', 'company', 'country', 'Kenya',
    'organization_description', 'ZZ A fictional company that trains its staff.', 'address', 'ZZ 2 Test Road, Nairobi',
    'contact_name', 'ZZ Cora Contact', 'contact_email', 'cora@zz-0037.example.test', 'contact_role', 'People lead',
    'representative_name', 'ZZ Rex Rep', 'representative_title', 'Director',
    'learner_range', '26-100', 'wants_domain_admission', false,
    'proposed_admins', jsonb_build_array(jsonb_build_object('name', 'ZZ Adm One', 'email', 'adm1@zz-0037.example.test')),
    'terms_accepted', true, 'terms_version', 'terms-2026-11-15', 'form_version', 2);
$$;
-- p_n documents of p_size bytes each.
create function pg_temp.docs(p_tag text, p_n integer, p_size bigint) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('file_name', format('%s-%s.pdf', p_tag, g), 'content_type', 'application/pdf',
                                      'size_bytes', p_size, 'sha256', encode(sha256(convert_to(p_tag || g, 'UTF8')), 'hex')))
    from generate_series(1, p_n) g;
$$;
create function pg_temp.submit(p_name text, p_ip text, p_docs jsonb) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  set local role service_role;
  v := public.submit_organization_request_with_documents(pg_temp.req(p_name), pg_temp.hash(p_ip), p_docs);
  reset role;
  return v;
end $$;
create function pg_temp.stored(p_name text) returns integer language sql as $$
  select count(*)::integer from private.organization_requests where organization_name = p_name $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

select plan(28);

-- 1. The setting --------------------------------------------------------------------------------------
select is((select request_daily_limit from private.email_settings), 30, 'the request-email share defaults to 30');
select throws_ok($$ update private.email_settings set request_daily_limit = -1 $$, '23514', null, 'the share cannot be negative');
select throws_ok($$ update private.email_settings set request_daily_limit = 2001 $$, '23514', null, 'the share has an upper bound');
update private.email_settings set operations_inbox = 'ops@example.test', daily_recipient_limit = 20,
                                  certificate_daily_limit = 2, request_daily_limit = 3;
select ok((select detail ->> 'request_daily_limit' = '3' and not (detail ? 'operations_inbox')
             from private.organization_audit where action = 'email.settings_change' order by id desc limit 1),
  'a change of the share is audited with the number only');

-- 2. Claiming: request emails stop at the share, nothing else does -------------------------------------
update private.email_outbox set next_attempt_at = now() + interval '1 day' where status = 'queued';
select set_config('t.r1', pg_temp.mail(1, 'org_request_received', '10 minutes')::text, true);
select set_config('t.a1', pg_temp.mail(1, 'org_request_received_admin', '9 minutes')::text, true);
select set_config('t.r2', pg_temp.mail(2, 'org_request_received', '8 minutes')::text, true);
select set_config('t.a2', pg_temp.mail(2, 'org_request_received_admin', '7 minutes')::text, true);
select set_config('t.r3', pg_temp.mail(3, 'org_request_received', '6 minutes')::text, true);
select set_config('t.d1', pg_temp.mail(1, 'org_request_declined', '1 minute')::text, true);
select set_config('t.c1', pg_temp.mail(1, 'certificate_issued', '1 minute')::text, true);

select is((select count(*)::integer from pg_temp.claim(50)), 5, 'one run claims three request emails, the decision and the certificate');
select is(pg_temp.st(current_setting('t.r1')::uuid) || pg_temp.st(current_setting('t.a1')::uuid) || pg_temp.st(current_setting('t.r2')::uuid),
  'sendingsendingsending', 'the three oldest request emails (both kinds) are claimed');
select is(pg_temp.st(current_setting('t.a2')::uuid), 'queued', 'the fourth request email stays queued');
select is(pg_temp.att(current_setting('t.a2')::uuid), 0, 'and uses no attempt');
select is(pg_temp.st(current_setting('t.d1')::uuid), 'sending', 'a decision email queued later is still claimed');
select is(pg_temp.st(current_setting('t.c1')::uuid), 'sending', 'the certificate share is unchanged');

select set_config('t.d2', pg_temp.mail(2, 'org_request_declined', '1 second')::text, true);
select set_config('t.r4', pg_temp.mail(4, 'org_request_received', '1 second')::text, true);
select is(array(select pg_temp.claim(50)), array[current_setting('t.d2')::uuid], 'once the share is used, only other kinds are claimed');
select is((select count(*)::integer from private.email_outbox where kind like 'org_request_received%' and status = 'queued'), 3,
  'request emails over the share wait in the queue (nothing is dropped or failed)');

-- A refund (released before any attempt) makes room again, as for the daily limit.
select ok((select public.email_release(array[current_setting('t.r1')::uuid]) = 1), 'a released request email is refunded');
select is((select count(*)::integer from pg_temp.claim(50)), 1, 'and one request email may be claimed in its place');

-- The smaller limit applies: a share above the daily limit cannot raise it.
update private.email_settings set daily_recipient_limit = 6, request_daily_limit = 2000;
select is((select count(*)::integer from pg_temp.claim(50)), 0, 'the daily limit (6, all used) still caps request emails when the share is larger');

-- 3. Request documents: daily byte caps ------------------------------------------------------------------
-- Per hashed address: 50 MB in 24 hours. 5 x 10 MB = 50 MB is exactly at the cap.
select ok(pg_temp.submit('ZZ Doc A1', 'ip-doc-a', pg_temp.docs('a1', 5, 10485760)) ->> 'reference' ~ '^REQ-', 'a request with 50 MB of documents is stored');
select throws_ok($$ select pg_temp.submit('ZZ Doc A2', 'ip-doc-a', pg_temp.docs('a2', 1, 1)) $$, '54000',
  'AQS: too many requests from this connection; try again later', 'one more byte from the same address in 24 hours is refused');
select is(pg_temp.stored('ZZ Doc A2'), 0, 'and nothing of it is stored');
select ok(pg_temp.submit('ZZ Doc A3', 'ip-doc-a', '[]'::jsonb) ->> 'reference' ~ '^REQ-', 'the same address can still send a request without documents');
select ok(pg_temp.submit('ZZ Doc A1', 'ip-doc-a', pg_temp.docs('a1', 5, 10485760)) ->> 'duplicate' = 'true',
  'a duplicate of the first request answers with its reference (0025), counting no bytes again');
select is((select count(*)::integer from private.organization_request_document_bytes where ip_hash = pg_temp.hash('ip-doc-a')), 1,
  'only the stored request with documents is counted for that address');
-- Rows older than 24 hours do not count and are pruned.
update private.organization_request_document_bytes set recorded_at = now() - interval '25 hours' where ip_hash = pg_temp.hash('ip-doc-a');
select ok(pg_temp.submit('ZZ Doc A4', 'ip-doc-b', pg_temp.docs('a4', 1, 1)) ->> 'reference' ~ '^REQ-', 'another address submits (and prunes old rows)');
select is((select count(*)::integer from private.organization_request_document_bytes where ip_hash = pg_temp.hash('ip-doc-a')), 0,
  'rows older than a day are removed');

-- In total: 500 MB in 24 hours. Documents registered today so far: 50 MB + 1 byte (above). Add a 40 MB
-- request, then filler rows on it up to 10 MB under the cap.
select ok(pg_temp.submit('ZZ Doc G1', 'ip-doc-g1', pg_temp.docs('g1', 4, 10485760)) ->> 'reference' ~ '^REQ-', 'a 40 MB request is stored');
do $$
declare
  v_req  uuid := (select id from private.organization_requests where organization_name = 'ZZ Doc G1');
  v_left bigint := 524288000 - 10485760
                   - (select sum(size_bytes) from private.organization_request_documents where created_at > now() - interval '24 hours');
  v_n    integer := 0;
begin
  while v_left > 0 loop
    v_n := v_n + 1;
    insert into private.organization_request_documents (request_id, file_name, content_type, size_bytes, sha256, object_path)
    values (v_req, 'filler-' || v_n || '.pdf', 'application/pdf', least(v_left, 10485760),
            encode(sha256(convert_to('filler' || v_n, 'UTF8')), 'hex'), v_req::text || '/' || gen_random_uuid()::text || '.pdf');
    v_left := v_left - least(v_left, 10485760);
  end loop;
end $$;
-- Now 490 MB today; 10 MB more is exactly 500 MB.
select ok(pg_temp.submit('ZZ Doc G2', 'ip-doc-g2', pg_temp.docs('g2', 1, 10485760)) ->> 'reference' ~ '^REQ-', 'a request reaching exactly 500 MB in total is stored');
select throws_ok($$ select pg_temp.submit('ZZ Doc G3', 'ip-doc-g3', pg_temp.docs('g3', 1, 1)) $$, '54000',
  'AQS: the request service is busy; try again later', 'one more byte from any address is refused');

-- 4. Access -------------------------------------------------------------------------------------------------
set local role anon;
select throws_ok($$ select count(*) from private.organization_request_document_bytes $$, '42501', null, 'a signed-out visitor cannot read the byte log');
reset role;
set local role authenticated;
select throws_ok($$ select public.submit_organization_request_with_documents(pg_temp.req('ZZ Auth'), pg_temp.hash('ip-x'), '[]') $$, '42501', null,
  'a signed-in user cannot call the document submission directly');
reset role;

select * from finish();
rollback;
