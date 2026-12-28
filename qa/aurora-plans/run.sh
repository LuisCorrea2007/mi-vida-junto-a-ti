#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
suite="$root/qa/aurora-plans"
d=$(mktemp -d /tmp/ne-aurora-plans-pg.XXXXXX)
mkdir -m 700 "$d/socket"
pgbin=/usr/local/opt/postgresql@15/bin
trap '"$pgbin/pg_ctl" -D "$d/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$d"' EXIT
"$pgbin/initdb" -D "$d/data" -U syntheticqa --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
"$pgbin/pg_ctl" -D "$d/data" -l "$d/pg.log" -o "-c listen_addresses='' -k $d/socket -p 18922" -w start >/dev/null
p(){ "$pgbin/psql" -X -v ON_ERROR_STOP=1 -h "$d/socket" -p 18922 -U syntheticqa -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -c 'CREATE PUBLICATION supabase_realtime' >/dev/null
p -f "$root/drizzle/migrations/0001_create_goals_and_tasks.sql" >/dev/null
p -f "$suite/fixture.sql" >/dev/null
if [ "${1:-}" != "--red" ]; then
 fingerprint(){ p -Atqc "SELECT md5(string_agg(v,'|' ORDER BY v)) FROM (SELECT row_to_json(x)::text v FROM events x UNION ALL SELECT row_to_json(x)::text FROM event_responses x UNION ALL SELECT row_to_json(x)::text FROM couple_tasks x UNION ALL SELECT row_to_json(x)::text FROM couple_goals x UNION ALL SELECT row_to_json(x)::text FROM goal_contributions x)s"; }
 before=$(fingerprint)
 "$pgbin/pg_dump" --no-owner -h "$d/socket" -p 18922 -U syntheticqa -d postgres -Fc -f "$d/pre-aurora.dump"
 test -s "$d/pre-aurora.dump"
 p -c 'CREATE DATABASE restore_check' >/dev/null
 "$pgbin/pg_restore" --no-owner -h "$d/socket" -p 18922 -U syntheticqa -d restore_check "$d/pre-aurora.dump" >/dev/null
 restore(){ "$pgbin/psql" -X -v ON_ERROR_STOP=1 -h "$d/socket" -p 18922 -U syntheticqa -d restore_check "$@"; }
 restored=$(restore -Atqc "SELECT md5(string_agg(v,'|' ORDER BY v)) FROM (SELECT row_to_json(x)::text v FROM events x UNION ALL SELECT row_to_json(x)::text FROM event_responses x UNION ALL SELECT row_to_json(x)::text FROM couple_tasks x UNION ALL SELECT row_to_json(x)::text FROM couple_goals x UNION ALL SELECT row_to_json(x)::text FROM goal_contributions x)s")
 test "$restored" = "$before"
 echo 'PASS disposable pre-migration backup restores exact rows'
 # Deliberately simulate a duplicate historical RSVP. Migration aborts atomically
 # before grants/policies or history changes; no hidden destructive deduplication.
 restore -c "INSERT INTO event_responses(event_id,user_id,response_status) VALUES ('10000000-0000-4000-8000-000000000003','22222222-2222-4222-8222-222222222222','rechazada')" >/dev/null
 if restore -f "$root/docs/deploy/20261228_aurora_plans.sql" >"$d/expected-duplicate.log" 2>&1; then echo 'FAIL duplicate history migration accepted';exit 1;fi
 grep -q 'duplicate historical responses' "$d/expected-duplicate.log"
 test "$(restore -Atqc 'SELECT count(*) FROM event_responses')" = 2
 test "$(restore -Atqc "SELECT to_regclass('public.ne_aurora_event_responses_pair') IS NULL")" = t
 echo 'PASS duplicate historical response stops migration without deleting records'
 p -f "$root/docs/deploy/20261228_aurora_plans.sql" >/dev/null
 p -f "$root/docs/deploy/20261228_aurora_plans.sql" >/dev/null
 test "$(fingerprint)" = "$before"
 echo 'PASS migration rerun preserves exact row fingerprints'
fi
p -f "$suite/assertions.sql"
# Real concurrent clients, same pre-update revision. Exactly one writes.
if [ "${1:-}" != "--red" ]; then
 old=$(p -Atqc "SELECT updated_at::text FROM couple_tasks WHERE id='20000000-0000-4000-8000-000000000001'")
 a="SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; BEGIN; WITH changed AS (UPDATE couple_tasks SET title='Race A' WHERE id='20000000-0000-4000-8000-000000000001' AND updated_at='$old' RETURNING id) SELECT count(*) AS changed FROM changed; SELECT pg_sleep(0.5); COMMIT;"
 b="SET ROLE authenticated; SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222'; WITH changed AS (UPDATE couple_tasks SET title='Race B' WHERE id='20000000-0000-4000-8000-000000000001' AND updated_at='$old' RETURNING id) SELECT count(*) AS changed FROM changed;"
 p -Atqc "$a" >"$d/a.log" & pid=$!
 sleep 0.1
 p -Atqc "$b" >"$d/b.log"
 wait "$pid"
 grep -qx 1 "$d/a.log"
 grep -qx 0 "$d/b.log"
 test "$(p -Atqc "SELECT title FROM couple_tasks WHERE id='20000000-0000-4000-8000-000000000001'")" = "Race A"
 echo "PASS true concurrent task CAS: exactly one update; stale actor cannot overwrite"
 # Same actor in two tabs races UPSERT; only one row survives, no duplicated responses.
 a="SET ROLE authenticated; SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222'; BEGIN; INSERT INTO event_responses(event_id,user_id,response_status) VALUES('10000000-0000-4000-8000-000000000001',auth.uid(),'aceptada') ON CONFLICT(event_id,user_id) DO UPDATE SET event_id=excluded.event_id,user_id=excluded.user_id,response_status=excluded.response_status; SELECT pg_sleep(0.5); COMMIT;"
 b="SET ROLE authenticated; SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222'; INSERT INTO event_responses(event_id,user_id,response_status) VALUES('10000000-0000-4000-8000-000000000001',auth.uid(),'rechazada') ON CONFLICT(event_id,user_id) DO UPDATE SET event_id=excluded.event_id,user_id=excluded.user_id,response_status=excluded.response_status;"
 p -Atqc "$a" >"$d/a.log" & pid=$!
 sleep 0.1
 p -Atqc "$b" >"$d/b.log"
 wait "$pid"
 test "$(p -Atqc "SELECT count(*) FROM event_responses WHERE event_id='10000000-0000-4000-8000-000000000001' AND user_id='22222222-2222-4222-8222-222222222222'")" = 1
 test "$(p -Atqc "SELECT response_status FROM event_responses WHERE event_id='10000000-0000-4000-8000-000000000001' AND user_id='22222222-2222-4222-8222-222222222222'")" = rechazada
 echo "PASS true concurrent RSVP: one row with latest response"
fi
