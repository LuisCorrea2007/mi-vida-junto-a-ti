#!/bin/bash
set -euo pipefail
out=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$out/../.." && pwd)
temp=$(mktemp -d /tmp/ne-hardening-pg.XXXXXX)
mkdir -m 700 "$temp/socket"
cleanup(){ pg_ctl -D "$temp/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$temp"; }
trap cleanup EXIT HUP INT TERM
initdb -D "$temp/data" -U syntheticqa --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$temp/data" -l "$temp/pg.log" -o "-c listen_addresses='' -k $temp/socket -p 18877" -w start >/dev/null
p(){ command psql -X -v ON_ERROR_STOP=1 -h "$temp/socket" -p 18877 -U syntheticqa -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -f "$root/supabase/migrations/20261228023000_secure_couple_invites_and_questions.sql" >/dev/null
sed -n '/^-- ACUERDOS/,/^CREATE TABLE public.agreement_comments/p; /^-- PLANES PARA DOS/,/^CREATE TABLE public.plan_votes/p' "$root/supabase/migrations/20260912022202_3afb574a-56e7-4625-a43b-54fe1978a91c.sql" | sed '/^CREATE TABLE public.agreement_comments/d; /^CREATE TABLE public.plan_votes/d' | p >/dev/null
p -c 'CREATE PUBLICATION supabase_realtime;' >/dev/null
for migration in 0000_create_coupons 0001_create_goals_and_tasks 0006_create_compliments 0009_create_couple_games 0010_create_naval_fleets; do
  p -f "$root/drizzle/migrations/$migration.sql" >/dev/null
done
p -f "$out/fixture.sql" >/dev/null
p -f "$root/docs/deploy/20261228_owner_receipt_coupon.sql"
p -f "$out/qa.sql"
for n in 3 4; do
  level="READ COMMITTED"; [ "$n" != 4 ] || level="REPEATABLE READ"
  coupon="40000000-0000-4000-8000-00000000000$n"
  insert="INSERT INTO public.coupon_redemptions(coupon_id,user_id) VALUES('$coupon',auth.uid());"
  (
   p -c "BEGIN ISOLATION LEVEL $level; SET ROLE authenticated; SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222'; $insert SELECT pg_sleep(2); COMMIT;" >"$temp/race-$n-a.log" 2>&1
  ) & a=$!
  sleep 0.4
  if p -c "BEGIN ISOLATION LEVEL $level; SET ROLE authenticated; SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222'; $insert COMMIT;" >"$temp/race-$n-b.log" 2>&1; then
    echo "FAIL race loser allowed ($level)"; exit 1
  fi
  wait "$a"
  grep -E 'no tiene canjes disponibles|could not serialize access' "$temp/race-$n-b.log"
  test "$(p -Atqc "SELECT count(*) FROM public.coupon_redemptions WHERE coupon_id='$coupon'")" = 1
  echo "PASS concurrent $level one use only"
done
if p -f "$root/docs/deploy/20261228_owner_receipt_coupon.sql" >"$temp/rerun.log" 2>&1; then echo 'FAIL rerun not rejected'; exit 1; fi
test "$(p -Atqc "SELECT count(*) FROM public.coupon_redemptions")" = 7
echo 'PASS rerun rollback preserves redemption rows'
p -f "$root/docs/deploy/20261228_archive_legacy_games.sql"
p -f "$out/archive_qa.sql"
