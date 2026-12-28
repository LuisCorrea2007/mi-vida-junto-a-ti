#!/bin/bash
set -euo pipefail
out=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$out/../.." && pwd)
temp=$(mktemp -d /tmp/ne-hardening-book-pg.XXXXXX)
mkdir -m 700 "$temp/socket"
cleanup(){ pg_ctl -D "$temp/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$temp"; }
trap cleanup EXIT HUP INT TERM
initdb -D "$temp/data" -U syntheticqa --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$temp/data" -l "$temp/pg.log" -o "-c listen_addresses='' -c wal_level=logical -k $temp/socket -p 18878" -w start >/dev/null
p(){ command psql -X -v ON_ERROR_STOP=1 -h "$temp/socket" -p 18878 -U syntheticqa -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -f "$root/supabase/migrations/20261228023000_secure_couple_invites_and_questions.sql" >/dev/null
p -c 'CREATE PUBLICATION supabase_realtime;' >/dev/null
p -f "$root/docs/deploy/20261228_install_world_and_books.sql" >/dev/null
p -c "INSERT INTO public.dedicated_books(id,user_id,title,dedication,unlock_at) VALUES ('52000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','preexisting','old content',now()+interval '1 day');" >/dev/null
snapshot=$(p -Atqc 'SELECT md5(jsonb_agg(to_jsonb(b))::text) FROM public.dedicated_books b')
p -f "$root/docs/deploy/20261228_locked_book_dedication.sql"
test "$snapshot" = "$(p -Atqc 'SELECT md5(jsonb_agg(to_jsonb(b))::text) FROM public.dedicated_books b')"
echo 'PASS preexisting data snapshot unchanged'
p -f "$out/book_qa.sql"
if p -f "$root/docs/deploy/20261228_locked_book_dedication.sql" >"$temp/book-rerun.log" 2>&1; then echo 'FAIL rerun'; exit 1; fi
test "$(p -Atqc 'SELECT count(*) FROM public.dedicated_books')" = 3
echo 'PASS fail-closed rerun preserves books'
