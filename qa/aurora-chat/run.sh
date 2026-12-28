#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
temp=$(mktemp -d /tmp/ne-aurora-chat-pg.XXXXXX)
mkdir -m 700 "$temp/socket"
cleanup(){ pg_ctl -D "$temp/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$temp"; }
trap cleanup EXIT HUP INT TERM
initdb -D "$temp/data" -U syntheticqa --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$temp/data" -l "$temp/pg.log" -o "-c listen_addresses='' -k $temp/socket -p 18883" -w start >/dev/null
p(){ psql -X -v ON_ERROR_STOP=1 -h "$temp/socket" -p 18883 -U syntheticqa -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -c 'CREATE PUBLICATION supabase_realtime;' >/dev/null
p -f "$root/drizzle/migrations/0008_create_private_chat.sql" >/dev/null
p -f "$root/qa/aurora-chat/storage_fixture.sql" >/dev/null
p -f "$root/docs/deploy/20261228_aurora_chat.sql" >/dev/null
p -f "$root/qa/aurora-chat/regression.sql"
race="SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT public.ne_chat_send_v1('abababab-abab-4aba-8aba-abababababab','33333333-3333-4333-8333-333333333333','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','race',NULL,NULL,NULL,NULL,NULL);"
p -Atqc "$race" >"$temp/race-a" & a=$!
p -Atqc "$race" >"$temp/race-b" & b=$!
wait "$a"; wait "$b"
test "$(cat "$temp/race-a" "$temp/race-b" | sort | tr '\n' ' ')" = 'f t '
test "$(p -Atqc "SELECT count(*) FROM public.private_messages WHERE id='abababab-abab-4aba-8aba-abababababab'")" = 1
echo "PASS concurrent idempotency: actual two sessions, one insert"
if p -f "$root/docs/deploy/20261228_aurora_chat.sql" >"$temp/rerun.log" 2>&1;then echo 'unexpected rerun success';exit 1;fi
p -c "SELECT count(*)=1 AS bucket_single FROM storage.buckets WHERE id='aurora-chat-private';"
