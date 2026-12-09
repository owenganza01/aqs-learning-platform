#!/usr/bin/env bash
# AQS: generate TypeScript types for the database API from the throwaway sandbox (agreement A-13).
#
# Creates a brand-new PostgreSQL cluster in a temporary directory (Unix socket only, no TCP), applies
# the Supabase shim and the committed migrations, reads the catalogue (public tables and the functions
# that signed-in or anonymous callers may execute), writes src/live/database.types.ts, then deletes the
# cluster. It never connects to an existing database.
#
#   scripts/db-sandbox/generate-types.sh            write src/live/database.types.ts
#   scripts/db-sandbox/generate-types.sh --check    exit 1 if the committed file is out of date
#
# Owned by Owen (backend). Run as a non-root user, like scripts/db-sandbox/run.sh.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}"
OUT="$ROOT/src/live/database.types.ts"
CHECK=0
[ "${1:-}" = "--check" ] && CHECK=1
SANDBOX="$(mktemp -d /tmp/aqs-db-types.XXXXXX)"
# Keep the script's own exit status: on some shells (macOS bash 3.2) the status of the last
# command in this handler would otherwise replace it, turning a failed run into a success.
cleanup() { local rc=$?; "$PGBIN/pg_ctl" -D "$SANDBOX/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$SANDBOX"; exit "$rc"; }
trap cleanup EXIT
"$PGBIN/initdb" -D "$SANDBOX/data" -U postgres --auth=trust >/dev/null
"$PGBIN/pg_ctl" -D "$SANDBOX/data" -l "$SANDBOX/log" \
  -o "-c listen_addresses='' -k $SANDBOX -c unix_socket_permissions=0700" -w start >/dev/null
export PGHOST="$SANDBOX" PGUSER=postgres PGDATABASE=postgres
psql -q -v ON_ERROR_STOP=1 -f "$ROOT/scripts/db-sandbox/supabase-shim.sql"
for m in "$ROOT"/supabase/migrations/*.sql; do
  psql -q -v ON_ERROR_STOP=1 --single-transaction -f "$m"
done
psql -qAt -v ON_ERROR_STOP=1 -f "$ROOT/scripts/db-sandbox/generate-types.sql" > "$SANDBOX/catalogue.json"
node "$ROOT/scripts/db-sandbox/generate-types.mjs" "$SANDBOX/catalogue.json" > "$SANDBOX/database.types.ts"
if [ $CHECK = 1 ]; then
  if cmp -s "$SANDBOX/database.types.ts" "$OUT"; then
    echo "database.types.ts is up to date"
  else
    echo "database.types.ts is out of date: run scripts/db-sandbox/generate-types.sh and commit the result" >&2
    diff -u "$OUT" "$SANDBOX/database.types.ts" | head -40 >&2 || true
    exit 1
  fi
else
  cp "$SANDBOX/database.types.ts" "$OUT"
  echo "wrote $OUT"
fi
