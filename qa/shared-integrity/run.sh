#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
suite="$root/qa/shared-integrity"
d=$(mktemp -d /tmp/ne-shared-pg.XXXXXX)
mkdir -m 700 "$d/socket"
trap 'pg_ctl -D "$d/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$d"' EXIT
initdb -D "$d/data" -U syntheticqa --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$d/data" -l "$d/pg.log" -o "-c listen_addresses='' -k $d/socket -p 18879" -w start >/dev/null
p(){ command psql -X -v ON_ERROR_STOP=1 -h "$d/socket" -p 18879 -U syntheticqa -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -f "$root/supabase/migrations/20261228023000_secure_couple_invites_and_questions.sql" >/dev/null
sed -n '/^-- ACUERDOS/,/^CREATE TABLE public.agreement_comments/p; /^-- PLANES PARA DOS/,/^CREATE TABLE public.plan_votes/p' "$root/supabase/migrations/20260912022202_3afb574a-56e7-4625-a43b-54fe1978a91c.sql" | sed '/^CREATE TABLE public.agreement_comments/d; /^CREATE TABLE public.plan_votes/d' | p >/dev/null
p -c 'CREATE PUBLICATION supabase_realtime;' >/dev/null
for migration in 0000_create_coupons 0001_create_goals_and_tasks 0006_create_compliments 0009_create_couple_games 0014_trivia_and_watchlist; do p -f "$root/drizzle/migrations/$migration.sql" >/dev/null; done
p -f "$root/docs/deploy/20261228_owner_receipt_coupon.sql" >/dev/null
p -f "$root/docs/deploy/20261228_revoke_browser_ddl_privileges.sql" >/dev/null
p -f "$suite/fixture.sql" >/dev/null
if [ "${1:-red}" = green ]; then
 fingerprint(){ p -Atqc "SELECT md5(string_agg(v,'|' ORDER BY v)) FROM (SELECT row_to_json(x)::text v FROM public.couple_tasks x UNION ALL SELECT row_to_json(x)::text FROM public.trivia_questions x UNION ALL SELECT row_to_json(x)::text FROM public.watchlist x) s;"; }
 before=$(fingerprint)
 pg_dump --no-owner -h "$d/socket" -p 18879 -U syntheticqa -d postgres -Fc -f "$d/backup.dump"
 test -s "$d/backup.dump"
 p -f "$root/docs/deploy/20261228_shared_integrity.sql" >/dev/null
 p -f "$root/docs/deploy/20261228_shared_integrity.sql" >/dev/null
 test "$(fingerprint)" = "$before"
 echo 'PASS idempotent migration preserved exact synthetic row fingerprints'
 p -c 'CREATE DATABASE backup_verification;' >/dev/null
 pg_restore --no-owner -h "$d/socket" -p 18879 -U syntheticqa -d backup_verification "$d/backup.dump" >/dev/null
 restored=$(command psql -X -At -h "$d/socket" -p 18879 -U syntheticqa -d backup_verification -c "SELECT md5(string_agg(v,'|' ORDER BY v)) FROM (SELECT row_to_json(x)::text v FROM public.couple_tasks x UNION ALL SELECT row_to_json(x)::text FROM public.trivia_questions x UNION ALL SELECT row_to_json(x)::text FROM public.watchlist x) s;")
 test "$restored" = "$before"
 echo 'PASS disposable backup restored exact synthetic row fingerprints'
fi
p -f "$suite/qa.sql" | tee "$d/assertions.log"
if grep -Eq "^[[:space:]]*FAIL " "$d/assertions.log"; then exit 1; fi
