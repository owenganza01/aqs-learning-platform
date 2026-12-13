#!/usr/bin/env bash
# AQS DB sandbox: concurrency check for the email daily limit (0033, A3).
#
# pgTAP runs in one rolled-back transaction, so it cannot show simultaneous senders. Like
# onboarding-concurrency-check.sh, this script creates a brand-new throwaway PostgreSQL cluster in a temporary
# directory (Unix socket only, no TCP port), applies the shim and every migration, commits a synthetic fixture,
# releases many claimers at once through an advisory-lock barrier, checks the result and deletes the cluster.
# It never connects to an existing database.
#
# Checks:
#   1. Daily limit 12, certificate limit 4; 30 request emails and 10 certificate emails queued. 20 simultaneous
#      claimers, each asking for 5 (each holds its transaction 0.2 s after claiming, as a slow sender would):
#      exactly 12 claimed in total, no email claimed twice, at most 4 certificate emails, 12 rows counted, every
#      other email still queued with no attempt used.
#   2. A repeated scheduler run after the limit is reached claims nothing.
#   3. The limit raised to 40 (as after a pause, or as the 24-hour window moves): the backlog is claimed oldest
#      first in one go (18 requests + 4 certificates), never more than the new limit, and certificate emails
#      stay within their share (the other 6 wait, queued, with no attempt used).
#   4. (after 3) Outbox and quota-log clean-up attempted while 10 more claimers run: every deletion is refused,
#      the 24-hour count never drops, and the total stays within the limit.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}"
SANDBOX="$(mktemp -d /tmp/aqs-db-emailquota.XXXXXX)"
# Keep the script's own exit status (see runner-exit-status-check.sh, the Q-6 runner fix).
cleanup() { local rc=$?; "$PGBIN/pg_ctl" -D "$SANDBOX/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$SANDBOX"; exit "$rc"; }
trap cleanup EXIT
"$PGBIN/initdb" -D "$SANDBOX/data" -U postgres --auth=trust >/dev/null
"$PGBIN/pg_ctl" -D "$SANDBOX/data" -l "$SANDBOX/log" \
  -o "-c listen_addresses='' -k $SANDBOX -c unix_socket_permissions=0700 -c max_connections=100" -w start >/dev/null
export PGHOST="$SANDBOX" PGUSER=postgres PGDATABASE=postgres
echo "sandbox cluster: $SANDBOX/data (socket only, no TCP); server $("$PGBIN/postgres" --version)"
psql -q -v ON_ERROR_STOP=1 -f "$ROOT/scripts/db-sandbox/supabase-shim.sql"
for m in "$ROOT"/supabase/migrations/*.sql; do
  psql -q -v ON_ERROR_STOP=1 --single-transaction -f "$m"
done
echo "applied $(ls "$ROOT"/supabase/migrations/*.sql | wc -l) migrations"

psql -q -v ON_ERROR_STOP=1 <<'SQL' >/dev/null
begin;
update private.email_settings set daily_recipient_limit = 12, certificate_daily_limit = 4;
select private.enqueue_email('org_request_received', format('zz.req%s@example.test', g),
         jsonb_build_object('organization_name', 'ZZ Org', 'contact_name', 'ZZ Contact', 'reference', format('REQ-%s', g)),
         format('zz-cc-req-%s', g))
  from generate_series(1, 30) g;
select private.enqueue_email('certificate_issued', format('zz.cert%s@example.test', g),
         jsonb_build_object('learner_name', 'ZZ Learner', 'course_title', 'ZZ Course', 'certificate_path', format('/certificates/ZZ%s', g)),
         format('zz-cc-cert-%s', g))
  from generate_series(1, 10) g;
-- Distinct due times, oldest first: certificates are the oldest, so only the priority can put requests first.
update private.email_outbox o set next_attempt_at = now() - interval '1 hour' + (r.n * interval '1 second')
  from (select id, row_number() over (order by case when kind = 'certificate_issued' then 0 else 1 end, recipient) n
          from private.email_outbox) r
 where r.id = o.id;
commit;
SQL
echo "fixture committed: daily limit 12, certificate limit 4, 30 request and 10 certificate emails due"

FAIL=0
check() { if [ "$2" = "$3" ]; then echo "  PASS $1 ($2)"; else echo "  FAIL $1: got $2, expected $3"; FAIL=1; fi; }
q() { psql -qAtX -v ON_ERROR_STOP=1 -c "$1"; }

OUT="$SANDBOX/claims"; mkdir -p "$OUT"
psql -qAtX -c "select pg_advisory_lock(515151); select pg_sleep(2)" >/dev/null &
sleep 0.5
for i in $(seq 1 20); do
  psql -qAtX -v ON_ERROR_STOP=1 >"$OUT/$i" 2>&1 <<'SQL' &
select pg_advisory_lock_shared(515151);
begin;
set local role service_role;
select id from public.email_claim_batch(5);
select pg_sleep(0.2) \g /dev/null
commit;
SQL
done
wait
cat "$OUT"/* | grep -E '^[0-9a-f-]{36}$' | sort > "$SANDBOX/all_ids" || true
ERRORS=$(cat "$OUT"/* | grep -ci 'error' || true)
echo "1. 20 simultaneous claimers asking for 5 each"
check "claimed in total" "$(wc -l < "$SANDBOX/all_ids")" 12
check "distinct emails claimed" "$(sort -u "$SANDBOX/all_ids" | wc -l)" 12
check "errors" "$ERRORS" 0
check "rows counted in the quota log" "$(q "select count(*) from private.email_quota_log where refunded_at is null")" 12
check "certificate emails claimed (share 4)" "$(q "select count(*) from private.email_outbox where status = 'sending' and kind = 'certificate_issued'")" 0
check "emails still queued with no attempt used" "$(q "select count(*) from private.email_outbox where status = 'queued' and attempts = 0")" 28
check "request emails claimed first" "$(q "select count(*) from private.email_outbox where status = 'sending' and kind = 'org_request_received'")" 12

echo "2. A repeated scheduler run after the limit is reached"
check "claimed" "$(q "set role service_role; select count(*) from public.email_claim_batch(50)")" 0

echo "3. Limit raised to 40 (backlog after a pause)"
q "update private.email_settings set daily_recipient_limit = 40" >/dev/null
q "set role service_role; select count(*) from public.email_claim_batch(50)" > "$SANDBOX/n3"
check "claimed now: the 18 remaining requests plus 4 certificates (their share)" "$(cat "$SANDBOX/n3")" 22
check "total counted never above the limit" "$(q "select count(*) <= 40 from private.email_quota_log where refunded_at is null")" t
check "certificate emails within their share" "$(q "select count(*) from private.email_outbox where status = 'sending' and kind = 'certificate_issued'")" 4
check "request emails all claimed (oldest first)" "$(q "select count(*) from private.email_outbox where status = 'sending' and kind = 'org_request_received'")" 30
check "certificates still waiting, not lost" "$(q "select count(*) from private.email_outbox where status = 'queued' and kind = 'certificate_issued' and attempts = 0")" 6
check "the oldest certificate emails were the ones claimed" \
  "$(q "select bool_and(o.next_attempt_at <= (select min(next_attempt_at) from private.email_outbox where status = 'queued' and kind = 'certificate_issued')) from private.email_outbox o where o.status = 'sending' and o.kind = 'certificate_issued'")" t

echo "4. Clean-up attempted while claimers run (limit raised to 45; 6 certificates still queued)"
q "update private.email_settings set daily_recipient_limit = 45, certificate_daily_limit = 10" >/dev/null
BEFORE=$(q "select count(*) from private.email_quota_log where refunded_at is null")
OUT4="$SANDBOX/cleanup"; mkdir -p "$OUT4"
psql -qAtX -c "select pg_advisory_lock(616161); select pg_sleep(2)" >/dev/null &
sleep 0.5
for i in $(seq 1 10); do
  psql -qAtX -v ON_ERROR_STOP=1 >"$OUT4/claim$i" 2>&1 <<'SQL' &
select pg_advisory_lock_shared(616161);
begin;
set local role service_role;
select id from public.email_claim_batch(3);
commit;
SQL
done
for i in 1 2 3; do
  psql -qAtX >"$OUT4/del$i" 2>&1 <<'SQL' &
select pg_advisory_lock_shared(616161);
delete from private.email_outbox;
delete from private.email_quota_log;
SQL
done
wait
check "outbox deletions refused" "$(grep -l 'violates foreign key constraint' "$OUT4"/del* | wc -l)" 3
check "quota rows still present (none deleted)" "$(q "select count(*) >= $BEFORE from private.email_quota_log where refunded_at is null")" t
check "claimed during clean-up (the 6 queued certificates, within limits)" "$(cat "$OUT4"/claim* | grep -cE '^[0-9a-f-]{36}$')" 6
check "total counted never above the limit" "$(q "select count(*) <= 45 from private.email_quota_log where refunded_at is null")" t
check "outbox rows still all present" "$(q "select count(*) from private.email_outbox")" 40

if [ "$FAIL" = 0 ]; then echo "RESULT: ALL PASS"; else echo "RESULT: FAILED"; exit 1; fi
