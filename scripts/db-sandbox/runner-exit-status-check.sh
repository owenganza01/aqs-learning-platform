#!/usr/bin/env bash
# Regression check for the sandbox test runners: a failed run must never report success.
#
# Defect (reported on PR #58, 8 December 2026): on macOS, whose bash is 3.2, `run.sh` with no
# arguments stopped at `"${DRAFTS[@]}"` ("unbound variable": an empty array under `set -u` before
# bash 4.4) before any migration or test ran, and the `trap cleanup EXIT` handler then ended with
# status 0, so `npm run test:db` exited 0. Fixed by guarding possibly-empty array expansions and by
# making every cleanup handler keep the script's exit status.
#
# This check:
#   1. static: every cleanup handler saves `$?` first and exits with it;
#   2. static: no unguarded "${NAME[@]}" expansion of an array that can be empty;
#   3. behaviour: run.sh exits non-zero when a draft migration fails, when a test fails, and when the
#      PostgreSQL tools are missing; and exits 0 when everything passes, with and without drafts.
# Behaviour is checked with the bash on this machine. The macOS bash 3.2 cases are covered by 1 and 2.
#
#   bash scripts/db-sandbox/runner-exit-status-check.sh      (as a non-root user, like run.sh)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DIR="$ROOT/scripts/db-sandbox"
FAILS=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; FAILS=$((FAILS + 1)); }

# 1. Every script with an EXIT trap keeps its exit status.
for f in "$DIR"/*.sh; do
  grep -Eq '^[^#]*trap cleanup EXIT' "$f" || continue
  name="$(basename "$f")"
  body="$(awk '/^cleanup\(\)/{on=1} on{print} on && /}$/{exit}' "$f")"
  if printf '%s' "$body" | grep -Eq '^cleanup\(\) \{ *(local rc=\$\?|$)' \
     && printf '%s' "$body" | grep -Eq '(local rc=\$\?|EXIT_STATUS=\$\?)' \
     && printf '%s' "$body" | grep -Eq 'exit "\$(rc|EXIT_STATUS)"'; then
    pass "$name: cleanup keeps the exit status"
  else
    fail "$name: cleanup does not save \$? and exit with it"
  fi
done

# 2. No unguarded expansion of an array that can be empty. Arrays that always have elements when
#    expanded are listed here: TESTS (run.sh gives it a default first), ALL and ORDER (rollback-check.sh,
#    built from the migration files).
NEVER_EMPTY='^(TESTS|ALL|ORDER)$'
bad=0
for f in "$DIR"/*.sh; do
  while IFS= read -r line; do
    for arr in $(printf '%s\n' "$line" | grep -oE '"\$\{[A-Za-z_][A-Za-z0-9_]*\[@\]\}"' | sed -E 's/^"\$\{([A-Za-z0-9_]+)\[@\]\}"$/\1/'); do
      [[ "$arr" =~ $NEVER_EMPTY ]] && continue
      printf '%s\n' "$line" | grep -Fq "\${$arr[@]+\"\${$arr[@]}\"}" && continue
      fail "$(basename "$f"): unguarded \"\${$arr[@]}\" ($line)"; bad=1
    done
  done < <(grep -v '^[[:space:]]*#' "$f")
done
[ $bad = 0 ] && pass "no unguarded expansion of a possibly-empty array"

# 3. Behaviour of run.sh.
WORK="$(mktemp -d /tmp/aqs-runner-check.XXXXXX)"
trap 'rm -rf "$WORK"' EXIT
# Same frame as the real test files: one transaction, pgTAP loaded, rolled back.
tap() { printf "begin;\ncreate extension if not exists pgtap with schema extensions;\nselect plan(1);\nselect ok(%s, 'runner check');\nselect * from finish();\nrollback;\n" "$1"; }
tap true  > "$WORK/ok.sql"
tap false > "$WORK/bad-test.sql"
printf "select this_function_does_not_exist();\n" > "$WORK/bad-draft.sql"

expect() { # expect <0|nonzero> <label> <command...>
  local want="$1" label="$2"; shift 2
  local rc=0
  "$@" > "$WORK/out.log" 2>&1 || rc=$?
  if { [ "$want" = 0 ] && [ $rc -eq 0 ]; } || { [ "$want" = nonzero ] && [ $rc -ne 0 ]; }; then
    pass "$label (exit $rc)"
  else
    fail "$label (exit $rc, wanted $want)"; tail -5 "$WORK/out.log" | sed 's/^/      /'
  fi
}
expect 0       "run.sh passes with a passing test and no drafts" bash "$DIR/run.sh" --test "$WORK/ok.sql"
expect 0       "run.sh passes with a passing test and an empty draft" bash "$DIR/run.sh" --draft /dev/null --test "$WORK/ok.sql"
expect nonzero "run.sh fails when a test fails" bash "$DIR/run.sh" --test "$WORK/bad-test.sql"
# The failing-test case must fail because of the test, not because the file could not run.
grep -q "Failed 1/1" "$WORK/out.log" && pass "the failing test ran and was counted as failed" || fail "the failing test did not run as a test"
expect nonzero "run.sh fails when a draft migration fails" bash "$DIR/run.sh" --draft "$WORK/bad-draft.sql" --test "$WORK/ok.sql"
expect nonzero "run.sh fails when the PostgreSQL tools are missing" env PGBIN="$WORK/no-such-dir" bash "$DIR/run.sh" --test "$WORK/ok.sql"

if [ $FAILS -eq 0 ]; then echo "Result: PASS"; else echo "Result: FAIL ($FAILS)"; exit 1; fi
