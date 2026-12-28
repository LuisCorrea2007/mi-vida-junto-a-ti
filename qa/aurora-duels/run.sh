#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
tmp=$(mktemp -d /tmp/ne-aurora-duel.XXXXXX)
mkdir -m 700 "$tmp/socket"
cleanup(){ pg_ctl -D "$tmp/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT HUP INT TERM
initdb -D "$tmp/data" -U syntheticqa --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$tmp/data" -l "$tmp/pg.log" -o "-c listen_addresses='' -k $tmp/socket -p 18903" -w start >/dev/null
p(){ command psql -X -v ON_ERROR_STOP=1 -h "$tmp/socket" -p 18903 -U syntheticqa -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -c 'CREATE PUBLICATION supabase_realtime;' >/dev/null
p -f "$root/docs/deploy/20261228_aurora_duels.sql"
wait_sleep() {
  local app=$1
  for i in $(seq 1 60); do
    if [ "$(p -Atqc "SELECT count(*) FROM pg_stat_activity WHERE application_name='$app' AND wait_event='PgSleep'")" = 1 ]; then return 0; fi
    sleep 0.03
  done
  echo "FAIL synthetic race did not reach lock barrier"; return 1
}
# Simultaneous first start by both current members converges to one match.
p -Atqc "SET application_name='duel-start-a'; BEGIN; SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT (public.ne_duel_start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222')).id; SELECT pg_sleep(1.5); COMMIT" >"$tmp/start-a.log" 2>&1 & first_pid=$!
wait_sleep duel-start-a
second_id=$(p -Atqc "SET ROLE authenticated; SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222'; SELECT (public.ne_duel_start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111')).id")
wait "$first_pid"
grep -qx "$second_id" "$tmp/start-a.log"
test "$(p -Atqc 'SELECT count(*) FROM public.aurora_duels')" = 1
echo 'PASS simultaneous first start converges to exactly one match'
p -f "$root/qa/aurora-duels/qa.sql"
duel=$(p -Atqc 'SELECT id FROM public.aurora_duels')
if p -c "SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT public.ne_duel_move('$duel',6,0)" >/dev/null 2>&1; then echo 'FAIL revoked movement';exit 1;fi
if p -c "SET ROLE authenticated; SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333'; SELECT public.ne_duel_move('$duel',6,0)" >/dev/null 2>&1; then echo 'FAIL outsider movement';exit 1;fi
p -c "INSERT INTO public.couple_members(couple_id,user_id) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222')" >/dev/null
(
 p -c "BEGIN; SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT public.ne_duel_move('$duel',6,0); SELECT pg_sleep(1); COMMIT" >"$tmp/race-a.log" 2>&1
)& a=$!
sleep 0.35
if p -c "SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT public.ne_duel_move('$duel',6,1)" >"$tmp/race-b.log" 2>&1; then echo 'FAIL race accepted';exit 1;fi
wait "$a"
grep -q 'La partida cambió' "$tmp/race-b.log"
test "$(p -Atqc 'SELECT revision FROM public.aurora_duels')" = 7
test "$(p -Atqc "SELECT count(*) FROM public.aurora_duels WHERE board[1]='X' AND board[2]=''")" = 1
echo 'PASS race exactly one move, revoked and outsider denied'
# Pending revocation must win the membership lock race. The move must wait,
# then reject, rather than reading the old MVCC membership while it is deleting.
p -c "SET application_name='duel-revoking'; BEGIN; DELETE FROM public.couple_members WHERE user_id='22222222-2222-4222-8222-222222222222'; SELECT pg_sleep(1.5); COMMIT" >"$tmp/revoke-race.log" 2>&1 & revoke_pid=$!

wait_sleep duel-revoking
set +e
p -c "SET ROLE authenticated; SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222'; SELECT public.ne_duel_move('$duel',7,3)" >"$tmp/revoked-inflight.log" 2>&1
move_status=$?
set -e
wait "$revoke_pid"
if [ "$move_status" = 0 ]; then echo 'FAIL move accepted while partner revocation held the membership lock';exit 1; fi
grep -q 'Partida no disponible' "$tmp/revoked-inflight.log"
test "$(p -Atqc 'SELECT revision FROM public.aurora_duels')" = 7
p -c "INSERT INTO public.couple_members(couple_id,user_id) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222')" >/dev/null
# Conversely a successful move must retain both membership locks until commit.
wait_mutation_lock() {
  local app=$1
  wait_sleep "$app"
  if p -c "SET lock_timeout='250ms'; DELETE FROM public.couple_members WHERE user_id='22222222-2222-4222-8222-222222222222'" >"$tmp/membership-locked.log" 2>&1; then
    echo "FAIL unlink did not wait for $app";exit 1
  fi
  grep -q 'lock timeout' "$tmp/membership-locked.log"
}
p -c "SET application_name='duel-move-lock'; BEGIN; SET ROLE authenticated; SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222'; SELECT public.ne_duel_move('$duel',7,3); SELECT pg_sleep(1.5); COMMIT" >"$tmp/move-lock.log" 2>&1 & move_pid=$!
wait_mutation_lock duel-move-lock
wait "$move_pid"
test "$(p -Atqc 'SELECT revision FROM public.aurora_duels')" = 8
p -c "SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT public.ne_duel_move('$duel',8,1)" >/dev/null
p -c "SET ROLE authenticated; SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222'; SELECT public.ne_duel_move('$duel',9,4)" >/dev/null
p -c "SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT public.ne_duel_move('$duel',10,2)" >/dev/null
p -c "SET application_name='duel-reset-lock'; BEGIN; SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT public.ne_duel_reset('$duel',11); SELECT pg_sleep(1.5); COMMIT" >"$tmp/reset-lock.log" 2>&1 & reset_pid=$!
wait_mutation_lock duel-reset-lock
wait "$reset_pid"
test "$(p -Atqc 'SELECT revision FROM public.aurora_duels')" = 12
test "$(p -Atqc 'SELECT score_x FROM public.aurora_duels')" = 2
echo 'PASS membership revocation wins pending lock; successful move/reset retain membership locks'
p -c "DELETE FROM public.couple_members WHERE user_id='22222222-2222-4222-8222-222222222222'; INSERT INTO public.couple_members(couple_id,user_id) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333')" >/dev/null
# The remaining member's stale "start" button cannot silently create a match with the replacement.
if p -c "SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT public.ne_duel_start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222')" >"$tmp/stale-start.log" 2>&1; then echo 'FAIL stale start implicitly paired a replacement';exit 1;fi
grep -q 'Necesitas una pareja vinculada' "$tmp/stale-start.log"
test "$(p -Atqc 'SELECT count(*) FROM public.aurora_duels')" = 1
newid=$(p -Atqc "SET ROLE authenticated; SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333'; SELECT (public.ne_duel_start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111')).id")
test "$newid" != "$duel"
test "$(p -Atqc "SET ROLE authenticated; SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333'; SELECT count(*) FROM public.aurora_duels")" = 1
test "$(p -Atqc "SELECT count(*) FROM public.aurora_duels")" = 2
echo 'PASS replacement partner cannot access former match, new match created without deleting history'
