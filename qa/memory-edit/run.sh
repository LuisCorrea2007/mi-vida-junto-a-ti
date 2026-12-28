#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
suite="$root/qa/memory-edit"
d=$(mktemp -d /tmp/ne-memory-edit.XXXXXX)
mkdir -m 700 "$d/socket"
pgbin=/usr/local/opt/postgresql@15/bin
trap '"$pgbin/pg_ctl" -D "$d/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$d"' EXIT
"$pgbin/initdb" -D "$d/data" -U qq --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
"$pgbin/pg_ctl" -D "$d/data" -l "$d/pg.log" -o "-c listen_addresses='' -k $d/socket -p 18928" -w start >/dev/null
p(){ "$pgbin/psql" -X -v ON_ERROR_STOP=1 -h "$d/socket" -p 18928 -U qq -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -f "$suite/assertions.sql" >/dev/null
migration="$root/supabase/migrations/20260908044135_d65f5e60-af38-4b09-8d3a-3c5aaa3247ba.sql"
awk '/CREATE POLICY (milestones_update|notes_select|notes_update) / {printing=1} printing {print} printing && /;$/ {printing=0}' "$migration" > "$d/policies.sql"
test "$(grep -c '^CREATE POLICY' "$d/policies.sql")" = 3
p -f "$d/policies.sql" >/dev/null
# Extract exact hardened helper definitions/grants from deployed-source migration.
secure="$root/supabase/migrations/20261228023000_secure_couple_invites_and_questions.sql"
awk '/CREATE OR REPLACE FUNCTION public.my_couple_id/ {printing=1} printing {print} /GRANT EXECUTE ON FUNCTION public.my_couple_id.*, public.same_space/ {exit}' "$secure" > "$d/helper.sql"
p -f "$d/helper.sql" >/dev/null
p -f "$suite/seed.sql" >/dev/null
fingerprint(){ p -Atqc "SELECT md5(string_agg(v,'|' ORDER BY v)) FROM (SELECT row_to_json(m)::text v FROM milestones m UNION ALL SELECT row_to_json(n)::text FROM notes n)s"; }
before=$(fingerprint)
sql="$root/supabase/migrations/20261228203000_scope_diary_milestones.sql"
# Unexpected policy must fail closed, preserving original policy and rows.
p -c "CREATE POLICY unexpected ON milestones FOR SELECT TO authenticated USING(true)" >/dev/null
if p -f "$sql" >"$d/guard.log" 2>&1; then echo "FAIL guard accepted extra policy"; exit 1; fi
grep -q 'unexpected milestone policy' "$d/guard.log"
p -c "DROP POLICY unexpected ON milestones" >/dev/null
test "$(p -Atqc "SELECT pg_get_expr(polqual,polrelid) FROM pg_policy WHERE polrelid='milestones'::regclass AND polname='milestones_select'")" = true
echo "PASS unexpected policy guard rolled back"
p -f "$sql" >/dev/null
p -f "$sql" >/dev/null
test "$(fingerprint)" = "$before"
echo "PASS migration repeat-safe; pre/post data fingerprints match: $before"
p -f "$suite/cases.sql"
