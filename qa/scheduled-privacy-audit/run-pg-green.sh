#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd); suite="$root/qa/scheduled-privacy-audit"
d=$(mktemp -d /tmp/ne-scheduled-green.XXXXXX); chmod 700 "$d"; mkdir -m 700 "$d/socket"
pgbin=/usr/local/opt/postgresql@15/bin
trap '"$pgbin/pg_ctl" -D "$d/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$d"' EXIT
"$pgbin/initdb" -D "$d/data" -U qq --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
"$pgbin/pg_ctl" -D "$d/data" -l "$d/pg.log" -o "-c listen_addresses='' -k $d/socket -p 18936" -w start >/dev/null
p(){ "$pgbin/psql" -X -v ON_ERROR_STOP=1 -h "$d/socket" -p 18936 -U qq -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -f "$root/supabase/migrations/20261228023000_secure_couple_invites_and_questions.sql" >/dev/null
awk '/^-- RETOS/{exit} {print}' "$root/supabase/migrations/20260908155930_6aad0aff-ef2b-4e6a-bd0e-ddcaccd72c79.sql" > "$d/capsules.sql"
p -f "$d/capsules.sql" >/dev/null
p -f "$suite/fixture.sql" >/dev/null
# Model the existing trusted Supabase server role explicitly, not just grants.
# This is local fixture role metadata only.
p -c "ALTER ROLE service_role BYPASSRLS; GRANT ALL ON public.notes,public.note_attachments,public.note_replies,public.note_reactions TO service_role" >/dev/null
test "$(p -Atqc "SELECT rolbypassrls FROM pg_roles WHERE rolname='service_role'")" = t
fingerprint(){ p -Atqc "SELECT md5(string_agg(v,'|' ORDER BY v)) FROM (SELECT row_to_json(x)::text v FROM notes x UNION ALL SELECT row_to_json(x)::text FROM note_replies x UNION ALL SELECT row_to_json(x)::text FROM note_reactions x UNION ALL SELECT row_to_json(x)::text FROM note_attachments x UNION ALL SELECT row_to_json(x)::text FROM time_capsules x UNION ALL SELECT row_to_json(x)::text FROM couple_members x)s"; }
before=$(fingerprint)
caps="$root/supabase/migrations/20261228205000_scope_capsule_opening.sql"
children="$root/supabase/migrations/20261228210000_scope_note_child_parent.sql"
p -c "CREATE POLICY qa_extra ON time_capsules FOR UPDATE TO authenticated USING(true) WITH CHECK(true)" >/dev/null
if p -f "$caps" >"$d/caps-red.log" 2>&1; then echo 'FAIL capsule guard accepted extra policy'; exit 1; fi
grep -q 'unexpected capsule policies' "$d/caps-red.log"
p -c 'DROP POLICY qa_extra ON time_capsules' >/dev/null
p -c "CREATE POLICY qa_extra ON note_replies FOR INSERT TO authenticated WITH CHECK(true)" >/dev/null
if p -f "$children" >"$d/children-red.log" 2>&1; then echo 'FAIL child guard accepted extra policy'; exit 1; fi
grep -q 'child policy or grant drift' "$d/children-red.log"
p -c 'DROP POLICY qa_extra ON note_replies' >/dev/null
echo 'PASS both guards reject unexpected policy drift';
p -f "$caps" >/dev/null
p -f "$caps" >/dev/null
p -f "$children" >/dev/null
p -f "$children" >/dev/null
test "$(fingerprint)" = "$before"
echo "PASS both migrations repeat safe with unchanged original row fingerprint $before"
p -f "$suite/cases-green.sql"
test "$(fingerprint)" = "$before"
echo "PASS all GREEN synthetic mutations rolled back; original fixture fingerprint $before unchanged"
# Two current actors race the exact direct PATCH predicate on a throwaway due
# capsule. One row can transition; remove only this synthetic probe afterward.
race_id=ffffffff-ffff-4fff-8fff-000000000099
p -c "INSERT INTO time_capsules(id,user_id,title,open_at) VALUES('$race_id','a1111111-1111-4111-8111-111111111111','QA_RACE',now()-interval '1 day')" >/dev/null
a="SET application_name='qa_capsule_race_a'; SET ROLE authenticated; SET request.jwt.claim.sub='a1111111-1111-4111-8111-111111111111'; BEGIN; UPDATE time_capsules SET opened_at='2099-01-01Z' WHERE id='$race_id' AND opened_at IS NULL RETURNING id; SELECT pg_sleep(3); COMMIT;"
b="SET application_name='qa_capsule_race_b'; SET ROLE authenticated; SET request.jwt.claim.sub='a2222222-2222-4222-8222-222222222222'; UPDATE time_capsules SET opened_at='1999-01-01Z' WHERE id='$race_id' AND opened_at IS NULL RETURNING id;"
p -Atqc "$a" > "$d/race-a.log" & race_pid=$!
# A must be demonstrably sleeping AFTER obtaining the row lock. Do not infer
# overlap from a fixed delay. B must then be observed blocked by A's PID.
barrier=0
for i in {1..60}; do
  if test "$(p -Atqc "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name='qa_capsule_race_a' AND state='active' AND wait_event='PgSleep')")" = t; then barrier=1; break; fi
  kill -0 "$race_pid" 2>/dev/null || break
  sleep 0.03
done
test "$barrier" = 1 || { echo 'FAIL A did not reach PgSleep barrier'; exit 1; }
p -Atqc "$b" > "$d/race-b.log" & race_b_pid=$!
blocked=0
for i in {1..60}; do
  if test "$(p -Atqc "SELECT EXISTS (SELECT 1 FROM pg_stat_activity b JOIN pg_stat_activity a ON a.pid=ANY(pg_blocking_pids(b.pid)) WHERE b.application_name='qa_capsule_race_b' AND a.application_name='qa_capsule_race_a' AND b.wait_event_type='Lock')")" = t; then blocked=1; break; fi
  kill -0 "$race_b_pid" 2>/dev/null || break
  sleep 0.03
done
test "$blocked" = 1 || { echo 'FAIL B was not observed blocked by A'; exit 1; }
wait "$race_pid"
wait "$race_b_pid"
test "$(cat "$d/race-a.log" "$d/race-b.log" | grep -cx "$race_id")" = 1
test "$(p -Atqc "SELECT opened_at BETWEEN now()-interval '10 seconds' AND now() FROM time_capsules WHERE id='$race_id'")" = t
p -c "DELETE FROM time_capsules WHERE id='$race_id'" >/dev/null
test "$(fingerprint)" = "$before"
echo "PASS concurrent owner/pair direct open: exactly one transition, server clock, original fingerprint unchanged"
