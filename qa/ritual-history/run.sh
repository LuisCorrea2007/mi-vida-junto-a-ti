#!/bin/bash
# Synthetic regression only; coordinate PG resource slot before executing.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
tmp=$(mktemp -d /tmp/ne-ritual-history.XXXXXX)
mkdir -m700 "$tmp/socket"
cleanup(){ pg_ctl -D "$tmp/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT HUP INT TERM
initdb -D "$tmp/data" -U syntheticqa --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$tmp/data" -l "$tmp/pg.log" -o "-c listen_addresses='' -k $tmp/socket -p 18936 -c wal_level=logical" -w start >/dev/null
p(){ command psql -X -v ON_ERROR_STOP=1 -h "$tmp/socket" -p 18936 -U syntheticqa -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -f "$root/supabase/migrations/20261228023000_secure_couple_invites_and_questions.sql" >/dev/null
p -c 'CREATE PUBLICATION supabase_realtime;' >/dev/null
# Execute exact original DDL; skip obsolete comments on unrelated game tables.
awk '/^COMMENT ON TABLE/{exit} {print}' "$root/drizzle/migrations/0015_couple_rituals_and_care.sql" >"$tmp/legacy.sql"
p -f "$tmp/legacy.sql" >/dev/null
p -f "$root/qa/ritual-history/fixture.sql" >/dev/null
# Old owner visibility shows an old, unrelated actor mark; this proves the regression.
test "$(p -Atqc "SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT count(*) FROM public.ritual_completions WHERE user_id='33333333-3333-4333-8333-333333333333'")" = 1
echo 'RED legacy former-actor mark visible'
fingerprint(){ p -Atqc "SELECT md5(string_agg(row_to_json(c)::text,',' ORDER BY id)) FROM public.ritual_completions c"; }
before=$(fingerprint)
p -f "$root/supabase/migrations/20261228220000_ritual_history_scope.sql" >/dev/null
test "$(fingerprint)" = "$before"
echo 'PASS exact historical fixture fingerprint preserved during migration'
p -f "$root/qa/ritual-history/cases.sql"
# Two independent SQL sessions: desired-state duplicate and revocation race.
p -c "INSERT INTO public.couple_members(couple_id,user_id) VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222'); INSERT INTO public.couple_rituals(id,user_id,title,cadence) VALUES('44444444-5555-4666-8777-888888888888','11111111-1111-4111-8111-111111111111','race fixture','daily');" >/dev/null
call="public.ne_set_ritual_completion_v1('44444444-5555-4666-8777-888888888888','11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','daily',(clock_timestamp() AT TIME ZONE 'UTC')::date,true)"
wait_sleep(){
 for i in $(seq 1 80);do
  [[ "$(p -Atqc "SELECT count(*) FROM pg_stat_activity WHERE application_name='$1' AND wait_event='PgSleep'")" == 1 ]] && return
  sleep 0.03
 done
 echo 'FAIL race barrier';exit 1
}
p -Atqc "SET application_name='ritual-race-a'; BEGIN; SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT $call; SELECT pg_sleep(1.5);COMMIT;" >"$tmp/a.log" 2>&1 & pid=$!
wait_sleep ritual-race-a
test "$(p -Atqc "SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT $call")" = t
wait "$pid"
test "$(p -Atqc "SELECT count(*) FROM public.ritual_completions WHERE ritual_id='44444444-5555-4666-8777-888888888888'")" = 1
echo 'PASS concurrent identical desired state one row'
p -Atqc "SET application_name='ritual-revoke';BEGIN;DELETE FROM public.couple_members WHERE user_id='22222222-2222-4222-8222-222222222222';SELECT pg_sleep(1.5);COMMIT;" >"$tmp/revoke.log" 2>&1 & pid=$!
wait_sleep ritual-revoke
if p -Atqc "SET ROLE authenticated;SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';SELECT $call" >"$tmp/after-revoke.log" 2>&1;then echo 'FAIL pending revocation accepted';exit 1;fi
wait "$pid"
grep -q 'Vínculo cambiado' "$tmp/after-revoke.log"
test "$(p -Atqc "SELECT count(*) FROM public.ritual_completions WHERE ritual_id='44444444-5555-4666-8777-888888888888'")" = 1
echo 'PASS pending membership revocation wins before stale write'
