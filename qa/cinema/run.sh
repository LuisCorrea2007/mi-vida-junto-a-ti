#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
tmp=$(mktemp -d /tmp/ne-cinema.XXXXXX)
mkdir -m 700 "$tmp/socket"
cleanup(){ pg_ctl -D "$tmp/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT HUP INT TERM
initdb -D "$tmp/data" -U syntheticqa --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$tmp/data" -l "$tmp/pg.log" -o "-c listen_addresses='' -k $tmp/socket -p 18905 -c wal_level=logical" -w start >/dev/null
p(){ command psql -X -v ON_ERROR_STOP=1 -h "$tmp/socket" -p 18905 -U syntheticqa -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -f "$root/qa/cinema/fixture.sql" >/dev/null
p -f "$root/drizzle/migrations/0011_couple_cinema.sql" >/dev/null
if [[ -f "$root/docs/deploy/20261228_restauracion_cine.sql" ]]; then p -f "$root/docs/deploy/20261228_restauracion_cine.sql" >/dev/null; fi
p -f "$root/qa/cinema/qa.sql"
# Verify real DB locks with two concurrent sessions.
movie=$(p -Atqc "SELECT id FROM public.cinema_movies WHERE title='silent test'")
p -Atqc "SET application_name='cinema-start-a'; BEGIN; SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT (public.ne_cinema_start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333','$movie')).id; SELECT pg_sleep(1.5); COMMIT" >"$tmp/a.log" 2>&1 & pid=$!
wait_for_sleep(){
 for i in $(seq 1 80); do
  if [[ "$(p -Atqc "SELECT count(*) FROM pg_stat_activity WHERE application_name='$1' AND wait_event='PgSleep'")" == 1 ]]; then return;fi
  sleep 0.03
 done
 echo 'FAIL lock barrier';exit 1
}
wait_for_sleep cinema-start-a
rid=$(p -Atqc "SET ROLE authenticated; SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333'; SELECT (public.ne_cinema_start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','$movie')).id")
wait "$pid"
grep -qx "$rid" "$tmp/a.log"
test "$(p -Atqc "SELECT count(*) FROM public.aurora_cinema_rooms WHERE movie_id='$movie'")" = 1
echo 'PASS simultaneous start converges'
p -Atqc "SET application_name='cinema-race'; BEGIN; SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT (public.ne_cinema_change('$rid',0,'00000000-0000-4000-8000-000000000004','play',1,'file')).revision; SELECT pg_sleep(1.5); COMMIT" >"$tmp/race-a.log" 2>&1 & pid=$!
wait_for_sleep cinema-race
if p -Atqc "SET ROLE authenticated; SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333'; SELECT (public.ne_cinema_change('$rid',0,'00000000-0000-4000-8000-000000000005','pause',1,'file')).revision" >"$tmp/race-b.log" 2>&1; then echo 'FAIL accepted concurrent stale command';exit 1;fi
wait "$pid"
grep -q 'La sala cambió' "$tmp/race-b.log"
test "$(p -Atqc "SELECT revision FROM public.aurora_cinema_rooms WHERE id='$rid'")" = 1
echo 'PASS concurrent conflicting commands exactly one accepted'
p -Atqc "SET application_name='cinema-revoke'; BEGIN; DELETE FROM public.couple_members WHERE user_id='33333333-3333-4333-8333-333333333333'; SELECT pg_sleep(1.5); COMMIT" >"$tmp/revoke.log" 2>&1 & pid=$!
wait_for_sleep cinema-revoke
if p -Atqc "SET ROLE authenticated; SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333'; SELECT (public.ne_cinema_change('$rid',1,'00000000-0000-4000-8000-000000000006','pause',1,'file')).revision" >"$tmp/revoke-b.log" 2>&1; then echo 'FAIL command survived in-flight revocation';exit 1;fi
wait "$pid"
grep -q 'Sala no disponible' "$tmp/revoke-b.log"
test "$(p -Atqc "SELECT revision FROM public.aurora_cinema_rooms WHERE id='$rid'")" = 1
echo 'PASS in-flight membership revocation denies pending command'
