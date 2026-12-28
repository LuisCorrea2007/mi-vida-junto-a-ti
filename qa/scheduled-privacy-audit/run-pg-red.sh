#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
suite="$root/qa/scheduled-privacy-audit"
d=$(mktemp -d /tmp/ne-scheduled-red.XXXXXX); chmod 700 "$d"; mkdir -m 700 "$d/socket"
pgbin=/usr/local/opt/postgresql@15/bin
cleanup(){ "$pgbin/pg_ctl" -D "$d/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$d"; }
trap cleanup EXIT
"$pgbin/initdb" -D "$d/data" -U qq --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
"$pgbin/pg_ctl" -D "$d/data" -l "$d/pg.log" -o "-c listen_addresses='' -k $d/socket -p 18936" -w start >/dev/null
p(){ "$pgbin/psql" -X -v ON_ERROR_STOP=1 -h "$d/socket" -p 18936 -U qq -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -f "$root/supabase/migrations/20261228023000_secure_couple_invites_and_questions.sql" >/dev/null
# Exact source capsule DDL, excluding unrelated feature tables.
awk '/^-- RETOS/{exit} {print}' "$root/supabase/migrations/20260908155930_6aad0aff-ef2b-4e6a-bd0e-ddcaccd72c79.sql" > "$d/capsules.sql"
test "$(grep -c '^CREATE POLICY' "$d/capsules.sql")" = 4
p -f "$d/capsules.sql" >/dev/null
p -f "$suite/fixture.sql" >/dev/null
fingerprint(){ p -Atqc "SELECT md5(string_agg(v,'|' ORDER BY v)) FROM (SELECT row_to_json(x)::text v FROM notes x UNION ALL SELECT row_to_json(x)::text FROM note_replies x UNION ALL SELECT row_to_json(x)::text FROM note_reactions x UNION ALL SELECT row_to_json(x)::text FROM note_attachments x UNION ALL SELECT row_to_json(x)::text FROM time_capsules x UNION ALL SELECT row_to_json(x)::text FROM couple_members x)s"; }
before=$(fingerprint)
p -f "$suite/cases-red.sql"
test "$(fingerprint)" = "$before"
echo "PASS fixture RED mutations rolled back; pre/post fingerprint $before unchanged"
