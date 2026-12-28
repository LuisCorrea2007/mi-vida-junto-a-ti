#!/bin/bash
# Synthetic regression only; coordinate PG resource slot before executing.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
tmp=$(mktemp -d /tmp/ne-ritual-history.XXXXXX)
mkdir -m700 "$tmp/socket"
cleanup(){ [[ -z "${holder:-}" ]] || kill "$holder" 2>/dev/null || true; [[ -z "${waiter:-}" ]] || kill "$waiter" 2>/dev/null || true; pg_ctl -D "$tmp/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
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
migration="$root/supabase/migrations/20261228220000_ritual_history_scope.sql"
# Optional mutation-free RED replay: use the exact pre-P2 committed SQL.
if [[ "${RITUAL_RED_BASELINE:-0}" == 1 ]]; then
 git -C "$root" show 582674e2c8e2818827948f9d0de6c3cd16db1325:supabase/migrations/20261228220000_ritual_history_scope.sql >"$tmp/pre-p2.sql"
 migration="$tmp/pre-p2.sql"
else
 reject_guard(){
  if p -f "$migration" >"$tmp/guard.log" 2>&1;then echo 'FAIL unsafe membership preflight accepted';exit 1;fi
  grep -q "$1" "$tmp/guard.log"
  test "$(fingerprint)" = "$before"
  test "$(p -Atqc "SELECT to_regprocedure('public.ne_set_ritual_completion_v1(uuid,uuid,uuid,uuid,uuid,text,date,boolean)') IS NULL")" = t
 }
 p -c 'ALTER TABLE public.couple_members DISABLE TRIGGER couple_members_capacity;' >/dev/null
 reject_guard 'Membership uniqueness/capacity mismatch'
 p -c 'ALTER TABLE public.couple_members ENABLE TRIGGER couple_members_capacity; ALTER TABLE public.couple_members DROP CONSTRAINT couple_members_user_id_key;' >/dev/null
 reject_guard 'Membership uniqueness/capacity mismatch'
 p -c 'ALTER TABLE public.couple_members ADD CONSTRAINT couple_members_user_id_key UNIQUE(user_id); GRANT INSERT(user_id) ON public.couple_members TO authenticated;' >/dev/null
 reject_guard 'Membership browser ACL/policy mismatch'
 p -c 'REVOKE INSERT(user_id) ON public.couple_members FROM authenticated;' >/dev/null
 echo 'PASS membership preflight refuses disabled capacity, missing unique, column INSERT; no historical changes'
fi
# Production-shaped SELECT-only preflight/postflight also verified against
# the synthetic schema. Exact aggregate fingerprint must remain unchanged.
if [[ "${RITUAL_RED_BASELINE:-0}" != 1 ]]; then
 python3 "$root/qa/ritual-history/preflight_sql.py" --check >/dev/null
 p -Atq -f "$root/qa/ritual-history/preflight-readonly.sql" >"$tmp/preflight.tsv"
 test "$(grep -c '^guard|.*|t||$' "$tmp/preflight.tsv")" = 12
 test "$(grep -c '^table|' "$tmp/preflight.tsv")" = 2
fi
p -f "$migration" >/dev/null
if [[ "${RITUAL_RED_BASELINE:-0}" != 1 ]]; then
 p -Atq -f "$root/qa/ritual-history/postflight-readonly.sql" >"$tmp/postflight.tsv"
 test "$(grep -c '^guard|.*|t||$' "$tmp/postflight.tsv")" = 5
 grep '^table|' "$tmp/preflight.tsv" >"$tmp/pre-rows.tsv"
 grep '^table|' "$tmp/postflight.tsv" >"$tmp/post-rows.tsv"
 cmp "$tmp/pre-rows.tsv" "$tmp/post-rows.tsv"
 echo 'PASS read-only exact preflight/postflight and both table fingerprints'
fi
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

# Deterministic unpaired -> new membership while mark waits on ritual row.
# A stays in a real open transaction until explicitly released. B must
# appear in pg_blocking_pids with A, not just a guessed sleep interval.
solo='33333333-3333-4333-8333-333333333333'
solo_ritual='33333333-4444-4555-8666-777777777777'
solo_call="public.ne_set_ritual_completion_v1('$solo_ritual','$solo','$solo',NULL,NULL,'daily',(clock_timestamp() AT TIME ZONE 'UTC')::date,true)"
mkfifo "$tmp/hold"
exec 8<>"$tmp/hold"
p -Atq <"$tmp/hold" 8>&- >"$tmp/hold.log" 2>&1 & holder=$!
printf "SET application_name='ritual-unpaired-hold'; BEGIN; SELECT id FROM public.couple_rituals WHERE id='%s' FOR UPDATE;\n" "$solo_ritual" >&8
wait_for(){
 for i in $(seq 1 120);do
  [[ "$(p -Atqc "$1")" == 1 ]] && return
  sleep 0.04
 done
 echo 'FAIL deterministic race barrier';exit 1
}
wait_for "SELECT count(*) FROM pg_stat_activity WHERE application_name='ritual-unpaired-hold' AND state='idle in transaction'"
p -Atqc "SET application_name='ritual-unpaired-mark'; SET statement_timeout='12s'; SET ROLE authenticated; SET request.jwt.claim.sub='$solo'; SELECT $solo_call" >"$tmp/solo.log" 2>&1 & waiter=$!
wait_for "SELECT count(*) FROM pg_stat_activity b CROSS JOIN pg_stat_activity a WHERE b.application_name='ritual-unpaired-mark' AND a.application_name='ritual-unpaired-hold' AND a.pid=ANY(pg_blocking_pids(b.pid))"
# Exact normal create RPC commits membership while the mark remains blocked.
p -Atqc "SET statement_timeout='5s'; SET ROLE authenticated; SET request.jwt.claim.sub='$solo'; SELECT public.create_couple_space()" >/dev/null
test "$(p -Atqc "SELECT count(*) FROM public.couple_members WHERE user_id='$solo'")" = 1
wait_for "SELECT count(*) FROM pg_stat_activity b CROSS JOIN pg_stat_activity a WHERE b.application_name='ritual-unpaired-mark' AND a.application_name='ritual-unpaired-hold' AND a.pid=ANY(pg_blocking_pids(b.pid))"
printf 'COMMIT;\n\\q\n' >&8
exec 8>&-
wait "$holder"
holder=
if wait "$waiter";then
 test "$(p -Atqc "SELECT count(*) FROM public.ritual_completions WHERE ritual_id='$solo_ritual' AND user_id='$solo'")" = 1
 echo 'FAIL stale unpaired mark accepted after membership committed';exit 1
fi
waiter=
grep -q 'Vínculo cambiado' "$tmp/solo.log"
test "$(p -Atqc "SELECT count(*) FROM public.ritual_completions WHERE ritual_id='$solo_ritual' AND user_id='$solo'")" = 0
echo 'PASS unpaired mark revalidates after observed row-lock wait and committed membership'
if p -Atqc "BEGIN ISOLATION LEVEL REPEATABLE READ; SET ROLE authenticated; SET request.jwt.claim.sub='$solo'; SELECT $solo_call;COMMIT" >"$tmp/isolation.log" 2>&1;then echo 'FAIL stale snapshot transaction accepted';exit 1;fi
grep -q 'Se requiere una transacción de lectura confirmada' "$tmp/isolation.log"
echo 'PASS stale-snapshot isolation explicitly denied'
