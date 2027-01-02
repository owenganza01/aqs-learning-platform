#!/usr/bin/env bash
# Rollback check (CM1). For each prepared rollback in supabase/rollbacks/, in a throwaway
# socket-only cluster: apply every migration before it (staging order: 0015 before 0014),
# record the catalog fingerprint and a schema-only dump, apply the migration and then its
# rollback, and require both to be identical to the "never applied" state.
# Sandbox evidence only; never connects to an existing database. Run as a non-root user.
#   scripts/db-sandbox/rollback-check.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}"
M="$ROOT/supabase/migrations"; R="$ROOT/supabase/rollbacks"
# Staging application order: timestamp order except 0014 goes after 0015.
mapfile -t ALL < <(ls "$M"/*.sql | sort)
F14="$M/20261102120000_0014_course_staff_ids_restricted.sql"
ORDER=()
for f in "${ALL[@]}"; do
  [ "$f" = "$F14" ] && continue
  ORDER+=("$f")
  case "$f" in *_0015_*) ORDER+=("$F14") ;; esac
done
check() { # $1 = migration number, $2 = rollback file
  local num="$1" rb="$2" target="" SB
  for f in "${ORDER[@]}"; do case "$f" in *_"$num"_*) target="$f" ;; esac; done
  SB="$(mktemp -d /tmp/aqs-rollback.XXXXXX)"
  "$PGBIN/initdb" -D "$SB/data" -U postgres --auth=trust >/dev/null
  "$PGBIN/pg_ctl" -D "$SB/data" -l "$SB/log" -o "-c listen_addresses='' -k $SB -c unix_socket_permissions=0700" -w start >/dev/null
  export PGHOST="$SB" PGUSER=postgres PGDATABASE=postgres PGOPTIONS="-c client_min_messages=warning"
  psql -q -v ON_ERROR_STOP=1 -f "$ROOT/scripts/db-sandbox/supabase-shim.sql"
  for f in "${ORDER[@]}"; do
    [ "$f" = "$target" ] && break
    psql -q -v ON_ERROR_STOP=1 --single-transaction -f "$f"
  done
  psql -qAt -v ON_ERROR_STOP=1 -f "$ROOT/scripts/db-sandbox/fingerprint.sql" > "$SB/before.txt"
  "$PGBIN/pg_dump" --schema-only --no-comments postgres | grep -v '^\\\(un\)\?restrict ' > "$SB/before.sql"
  psql -q -v ON_ERROR_STOP=1 --single-transaction -f "$target"
  psql -qAt -v ON_ERROR_STOP=1 -f "$ROOT/scripts/db-sandbox/fingerprint.sql" > "$SB/applied.txt"
  psql -q -v ON_ERROR_STOP=1 -f "$rb"
  psql -qAt -v ON_ERROR_STOP=1 -f "$ROOT/scripts/db-sandbox/fingerprint.sql" > "$SB/after.txt"
  "$PGBIN/pg_dump" --schema-only --no-comments postgres | grep -v '^\\\(un\)\?restrict ' > "$SB/after.sql"
  local ok=1
  cmp -s "$SB/before.txt" "$SB/applied.txt" && { echo "  $num: migration changed nothing?"; ok=0; }
  diff -u "$SB/before.txt" "$SB/after.txt" || ok=0
  diff -u "$SB/before.sql" "$SB/after.sql" || ok=0
  echo "$num: $( [ $ok = 1 ] && echo PASS || echo FAIL ) (fingerprint $(wc -l < "$SB/after.txt") lines, sha256 $(sha256sum < "$SB/after.txt" | cut -c1-12))"
  "$PGBIN/pg_ctl" -D "$SB/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$SB"
  [ $ok = 1 ]
}
status=0
check 0014 "$R/0014_course_staff_ids_restricted.rollback.sql" || status=1
check 0016 "$R/0016_suspended_org_learner_titles.rollback.sql" || status=1
check 0017 "$R/0017_orphaned_file_cleanup.rollback.sql"        || status=1
check 0018 "$R/0018_upload_integrity.rollback.sql"             || status=1
check 0019 "$R/0019_video_review.rollback.sql"                || status=1
check 0020 "$R/0020_youtube_check_actor.rollback.sql"         || status=1
check 0021 "$R/0021_organization_data.rollback.sql"          || status=1
check 0022 "$R/0022_organization_domains.rollback.sql"       || status=1
check 0023 "$R/0023_learning_summaries.rollback.sql"         || status=1
check 0024 "$R/0024_email_outbox.rollback.sql"               || status=1
check 0025 "$R/0025_onboarding_activation.rollback.sql"       || status=1
check 0026 "$R/0026_certificates.rollback.sql"               || status=1
check 0027 "$R/0027_multi_document_upload.rollback.sql"       || status=1
check 0028 "$R/0028_security_fixes.rollback.sql"              || status=1
check 0029 "$R/0029_identity_linking_r1.rollback.sql"         || status=1
check 0030 "$R/0030_course_documents.rollback.sql"           || status=1
check 0031 "$R/0031_review_fixes_q9.rollback.sql"            || status=1
check 0032 "$R/0032_youtube_r2_upload.rollback.sql"           || status=1
check 0033 "$R/0033_email_daily_limit.rollback.sql"           || status=1
check 0038 "$R/0038_retention.rollback.sql"                 || status=1
check 0039 "$R/0039_course_tagline.rollback.sql"             || status=1
check 0040 "$R/0040_access_check_plans.rollback.sql"            || status=1
check 0041 "$R/0041_uniform_refusals.rollback.sql"              || status=1
check 0042 "$R/0042_publication_checklist.rollback.sql"         || status=1
check 0043 "$R/0043_reading_content.rollback.sql"               || status=1
check 0044 "$R/0044_suspended_members.rollback.sql"             || status=1
check 0045 "$R/0045_profile_name_required.rollback.sql"         || status=1
check 0046 "$R/0046_course_facts.rollback.sql"                 || status=1
check 0047 "$R/0047_decline_reason.rollback.sql"               || status=1
check 0048 "$R/0048_rename_organization.rollback.sql"          || status=1
check 0049 "$R/0049_published_course_access.rollback.sql"      || status=1
check 0050 "$R/0050_removed_members_return_by_invitation.rollback.sql" || status=1
check 0051 "$R/0051_move_lesson.rollback.sql"                   || status=1
check 0052 "$R/0052_current_access_and_member_counts.rollback.sql" || status=1
check 0053 "$R/0053_course_tasks_and_safer_changes.rollback.sql" || status=1
exit $status
