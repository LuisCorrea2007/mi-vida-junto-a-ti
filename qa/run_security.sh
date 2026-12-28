#!/bin/sh
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
temp=$(mktemp -d /tmp/nuestro-qa-pg.XXXXXX)
mkdir -m 700 "$temp/socket"
cleanup(){ pg_ctl -D "$temp/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$temp"; }
trap cleanup EXIT HUP INT TERM
initdb -D "$temp/data" -U syntheticqa --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$temp/data" -l "$temp/pg.log" -o "-c listen_addresses='' -k $temp/socket -p 18767" -w start >/dev/null
psql() { command psql -X -v ON_ERROR_STOP=1 -h "$temp/socket" -p 18767 -U syntheticqa -d postgres "$@"; }
psql -f "$root/qa/security_fixture.sql" >/dev/null
if [ "${1:-}" != "--red" ]; then psql -f "$root/supabase/migrations/20261228023000_secure_couple_invites_and_questions.sql" >/dev/null; fi
psql -f "$root/qa/security_regression.sql"
if [ "${1:-}" = "--red" ]; then exit 0; fi
race_code=$(psql -Atq -c "SET ROLE authenticated; SET request.jwt.claim.sub='55555555-5555-4555-8555-555555555555'; SELECT public.create_couple_space();" -c "SELECT public.issue_couple_invite();" | tail -1)
race_a="SET ROLE authenticated; SET request.jwt.claim.sub='77777777-7777-4777-8777-777777777777'; BEGIN; SELECT public.join_couple_space('$race_code'); SELECT pg_sleep(1); COMMIT;"
race_b="SET ROLE authenticated; SET request.jwt.claim.sub='88888888-8888-4888-8888-888888888888'; SELECT public.join_couple_space('$race_code');"
# First client holds the parent-row lock while the second competes.
psql -c "$race_a" >"$temp/a.log" 2>&1 & first=$!
sleep 0.2
psql -c "$race_b" >"$temp/b.log" 2>&1 & second=$!
a=0;b=0;wait "$first" || a=$?;wait "$second" || b=$?
if [ "$a" = 0 ] && [ "$b" != 0 ] && grep -q invite_unavailable "$temp/b.log"; then :
elif [ "$b" = 0 ] && [ "$a" != 0 ] && grep -q invite_unavailable "$temp/a.log"; then :
else cat "$temp/a.log" "$temp/b.log"; exit 1; fi
members=$(psql -Atqc "SELECT count(*) FROM public.couple_members WHERE couple_id=(SELECT couple_id FROM public.couple_members WHERE user_id='55555555-5555-4555-8555-555555555555')")
test "$members" = 2
printf 'PASS concurrent join: one accepted, one denied, exactly two members\n'
