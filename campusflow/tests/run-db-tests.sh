#!/usr/bin/env bash
# Applies all migrations to an EMPTY scratch database, runs the SQL test suite and the security audit.
#   tests/run-db-tests.sh "postgresql://user:pass@host:5432/scratch_db" [--supabase]
# Without --supabase it first installs tests/local_supabase_stub.sql (a minimal auth/storage emulation) so it runs on vanilla PostgreSQL.
# With --supabase (a Supabase branch / local `supabase start` database) the real auth and storage schemas are used instead.
# NEVER point this at production: the tests create and roll back data, and migrations alter the schema.
set -euo pipefail
URL="${1:?usage: run-db-tests.sh <database-url-of-an-EMPTY-scratch-db> [--supabase]}"; MODE="${2:-}"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
psqlq() { psql "$URL" -q -v ON_ERROR_STOP=1 "$@"; }
[ "$MODE" = "--supabase" ] || psqlq -f "$DIR/tests/local_supabase_stub.sql"
for f in "$DIR"/database/migrations/*.sql; do echo "apply $(basename "$f")"; psqlq -f "$f" >/dev/null; done
OUT="$(psqlq -f "$DIR/tests/rls_and_workflow_tests.sql" 2>&1)" || { echo "$OUT" | grep -E "FAIL|ERROR" | head; echo "SQL TESTS FAILED"; exit 1; }
echo "SQL tests passed: $(echo "$OUT" | grep -c 'PASS:') assertions"
AUDIT="$(psql "$URL" -f "$DIR/tests/security_audit.sql" 2>&1)"
echo "$AUDIT" | awk '/^== 1\./,/^== 5\./' | grep -v '^== 5' | grep -vE '^== [0-9]+\.' | grep -q . && { echo "SECURITY AUDIT FINDINGS (sections 1-4):"; echo "$AUDIT" | awk '/^== 1\./,/^== 5\./'; exit 2; }
echo "Security audit sections 1-4 clean. Review sections 5-12 manually: tests/security_audit.sql"
