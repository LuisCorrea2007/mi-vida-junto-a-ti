#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
suite="$root/qa/notifications-scope"
d=$(mktemp -d /tmp/ne-notifications-qa.XXXXXX); chmod 700 "$d"; mkdir -m 700 "$d/socket"
pgbin=/usr/local/opt/postgresql@15/bin
cleanup(){ "$pgbin/pg_ctl" -D "$d/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$d"; }
trap cleanup EXIT
"$pgbin/initdb" -D "$d/data" -U qq --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
"$pgbin/pg_ctl" -D "$d/data" -l "$d/pg.log" -o "-c listen_addresses='' -k $d/socket -p 18934" -w start >/dev/null
p(){ "$pgbin/psql" -X -v ON_ERROR_STOP=1 -h "$d/socket" -p 18934 -U qq -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -f "$root/supabase/migrations/20261228023000_secure_couple_invites_and_questions.sql" >/dev/null
p -f "$suite/fixture.sql" >/dev/null
if p -f "$suite/outsider.sql" >"$d/red.log" 2>&1; then echo 'FAIL legacy outsider unexpectedly denied'; exit 1; fi
grep -q 'outsider insert accepted' "$d/red.log"; echo 'RED legacy arbitrary outsider INSERT confirmed (synthetic only, rolled back)'
if [[ ${QA_RED_ONLY:-0} == 1 ]]; then exit 1; fi
sql="$root/supabase/migrations/20261228204000_scope_notifications_insert.sql"
fingerprint(){ p -Atqc "SELECT md5(string_agg(row_to_json(n)::text,'|' ORDER BY id)) FROM notifications n"; }
before=$(fingerprint)
p -c "CREATE POLICY unexpected ON notifications FOR INSERT TO authenticated WITH CHECK(true)" >/dev/null
if p -f "$sql" >"$d/guard.log" 2>&1; then echo 'FAIL guard accepted extra policy'; exit 1; fi
grep -q 'unexpected notification policy' "$d/guard.log"
p -c "DROP POLICY unexpected ON notifications" >/dev/null
test "$(p -Atqc "SELECT pg_get_expr(polwithcheck,polrelid) FROM pg_policy WHERE polrelid='notifications'::regclass AND polname='notifications_insert'")" = true
echo 'PASS unexpected-policy drift rolls back'
p -f "$sql" >/dev/null
p -f "$sql" >/dev/null
test "$(fingerprint)" = "$before"
echo "PASS migration repeat safe, row fingerprint unchanged: $before"
p -f "$suite/outsider.sql" >/dev/null
echo 'GREEN unrelated recipient denied'
p -f "$suite/cases.sql"
