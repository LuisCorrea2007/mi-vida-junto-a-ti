#!/bin/sh
set -eu
out=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$out/../.." && pwd)
books="$out"
world="$out"
temp=$(mktemp -d /tmp/ne-install-pg.XXXXXX)
mkdir -m 700 "$temp/socket"
cleanup(){ pg_ctl -D "$temp/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$temp"; }
trap cleanup EXIT HUP INT TERM
initdb -D "$temp/data" -U syntheticqa --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$temp/data" -l "$temp/pg.log" -o "-c listen_addresses='' -c wal_level=logical -k $temp/socket -p 18875" -w start >/dev/null
psql() { db="$1"; shift; command psql -X -v ON_ERROR_STOP=1 -h "$temp/socket" -p 18875 -U syntheticqa -d "$db" "$@"; }
fixture() {
  # Roles are cluster-wide; skip the role declarations in subsequent DBs.
  if [ "$1" = postgres ]; then
    psql "$1" -f "$root/qa/security_fixture.sql" >/dev/null
  else
    sed '/^CREATE ROLE /d' "$root/qa/security_fixture.sql" | psql "$1" >/dev/null
  fi
  psql "$1" -f "$root/supabase/migrations/20261228023000_secure_couple_invites_and_questions.sql" >/dev/null
  psql "$1" -c 'CREATE PUBLICATION supabase_realtime;' >/dev/null
}
install="$root/docs/deploy/20261228_install_world_and_books.sql"
fixture postgres
echo '=== INSTALL EMPTY ==='
psql postgres -f "$install"
psql postgres -f "$out/catalog_qa.sql"

echo '=== BOOKS RLS ==='
psql postgres -f "$books/books_seed.sql" >/dev/null
psql postgres -f "$books/books_regression.sql"

echo '=== WORLD RLS ==='
psql postgres -f "$world/world_regression.sql"
psql postgres -f "$out/additional_world_qa.sql"

echo '=== RE-RUN AFTER SYNTHETIC CONTENT ==='
snapshot() {
  psql postgres -Atqc "SELECT (SELECT md5(COALESCE(jsonb_agg(to_jsonb(b) ORDER BY id)::text,'')) FROM public.dedicated_books b),(SELECT md5(COALESCE(jsonb_agg(to_jsonb(c) ORDER BY id)::text,'')) FROM public.dedicated_book_chapters c),(SELECT md5(COALESCE(jsonb_agg(to_jsonb(w) ORDER BY couple_id)::text,'')) FROM public.couple_worlds w),(SELECT md5(COALESCE(jsonb_agg(to_jsonb(p) ORDER BY couple_id,user_id)::text,'')) FROM public.couple_world_players p),(SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('couple_worlds','couple_world_players','dedicated_books','dedicated_book_chapters'))"
}
before=$(snapshot)
if psql postgres -f "$install" >"$temp/rerun.log" 2>&1; then echo 'FAIL second run did not abort'; exit 1; fi
grep -q 'ne_install_preflight: target already exists' "$temp/rerun.log"
after=$(snapshot)
test "$before" = "$after"
echo 'PASS second run rejected before any write; synthetic data/policies snapshot unchanged'

echo '=== PARTIAL TARGET EXISTS ==='
psql postgres -c 'CREATE DATABASE partial_db' >/dev/null
fixture partial_db
psql partial_db -c 'CREATE TABLE public.dedicated_books(id uuid);' >/dev/null
if psql partial_db -f "$install" >"$temp/partial.log" 2>&1; then echo 'FAIL partial installation not blocked'; exit 1; fi
grep -q 'ne_install_preflight: target already exists: public.dedicated_books' "$temp/partial.log"
test "$(psql partial_db -Atqc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('couple_worlds','couple_world_players','dedicated_books','dedicated_book_chapters')")" = 1
echo 'PASS existing partial table blocks all creation, unchanged'

echo '=== MISSING HELPER ==='
psql postgres -c 'CREATE DATABASE missing_db' >/dev/null
fixture missing_db
psql missing_db -c 'DROP FUNCTION public.update_updated_at_column() CASCADE;' >/dev/null
if psql missing_db -f "$install" >"$temp/missing-helper.log" 2>&1; then echo 'FAIL missing helper not blocked'; exit 1; fi
grep -q 'ne_install_preflight: required helper absent: public.update_updated_at_column()' "$temp/missing-helper.log"
test "$(psql missing_db -Atqc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('couple_worlds','couple_world_players','dedicated_books','dedicated_book_chapters')")" = 0
echo 'PASS missing required helper fails closed before new tables'

echo '=== FORCED DDL COLLISION TO VERIFY ATOMIC ROLLBACK ==='
psql postgres -c 'CREATE DATABASE collision_db' >/dev/null
fixture collision_db
psql collision_db -c 'CREATE INDEX couple_world_players_updated_idx ON public.couple_members(user_id);' >/dev/null
if psql collision_db -f "$install" >"$temp/collision.log" 2>&1; then echo 'FAIL forced index collision did not abort'; exit 1; fi
grep -q 'already exists' "$temp/collision.log"
test "$(psql collision_db -Atqc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('couple_worlds','couple_world_players','dedicated_books','dedicated_book_chapters')")" = 0
test "$(psql collision_db -Atqc "SELECT to_regclass('public.couple_world_players_updated_idx') IS NOT NULL")" = t
test "$(psql collision_db -Atqc "SELECT to_regprocedure('public.ne_game_touch_updated_at_v1()') IS NULL")" = t
echo 'PASS mid-DDL failure rolls back all newly created tables, preexisting index intact'
