#!/bin/bash
# Real local PostgREST HTTP + PostgreSQL pgoutput publication test. No Docker,
# real Supabase endpoint, production credential, network DB, or global install.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd); suite="$root/qa/scheduled-note-delivery"
binary=${1:?Provide verified official PostgREST v16.8 Intel binary path}
test -x "$binary"
# macOS protected shell strips inherited DYLD variables. Set process-local
# override only when invoking the verified binary; no global symlinks/install.
libpq_dir=${QA_LIBPQ_DIR:-/usr/local/opt/postgresql@15/lib}
test -f "$libpq_dir/libpq.5.dylib"
d=$(mktemp -d /tmp/ne-scheduled-http.XXXXXX);chmod 700 "$d";mkdir -m700 "$d/socket"
pgbin=/usr/local/opt/postgresql@15/bin
pgpid="";restpid=""
cleanup(){
 if [ -n "$restpid" ];then kill "$restpid" 2>/dev/null || true;wait "$restpid" 2>/dev/null || true;fi
 "$pgbin/pg_ctl" -D "$d/data" -m fast -w stop >/dev/null 2>&1 || true
 rm -rf "$d"
}
trap cleanup EXIT
DYLD_LIBRARY_PATH="$libpq_dir" "$binary" --version | grep -F '16.8'
"$pgbin/initdb" -D "$d/data" -U syntheticqa --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
"$pgbin/pg_ctl" -D "$d/data" -l "$d/pg.log" -o "-c listen_addresses='' -k $d/socket -p 18947 -c wal_level=logical" -w start >/dev/null
export PGHOST="$d/socket" PGPORT=18947 PGUSER=syntheticqa PGDATABASE=postgres
export PATH="$pgbin:$PATH"
p(){ psql -X -v ON_ERROR_STOP=1 "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -f "$root/supabase/migrations/20261228023000_secure_couple_invites_and_questions.sql" >/dev/null
awk '/^-- RETOS/{exit} {print}' "$root/supabase/migrations/20260908155930_6aad0aff-ef2b-4e6a-bd0e-ddcaccd72c79.sql" > "$d/capsules.sql"
p -f "$d/capsules.sql" >/dev/null
p -f "$suite/fixture.sql" >/dev/null
p -c "ALTER ROLE service_role BYPASSRLS; GRANT ALL ON public.notes,public.note_attachments,public.note_replies,public.note_reactions TO service_role" >/dev/null
p -f "$root/supabase/migrations/20261228205000_scope_capsule_opening.sql" >/dev/null
p -f "$root/supabase/migrations/20261228210000_scope_note_child_parent.sql" >/dev/null
p -f "$root/supabase/migrations/20261228211000_private_scheduled_notes.sql" >/dev/null
postflight=$(p -Atf "$suite/postflight-read-only.sql"); test "$(printf "%s\n" "$postflight" | grep -c "|t$")" = 5
echo "PASS exact metadata-only postflight 5/5"
# PostgREST v16 sets request.jwt.claims JSON. Emulate Supabase auth.uid in this
# synthetic fixture only, retaining direct-test compatibility. No prod DDL.
p <<'SQL' >/dev/null
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
SELECT coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),
 (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub'))::uuid
$$;
CREATE ROLE authenticator NOINHERIT LOGIN;
GRANT authenticated, anon TO authenticator;
SQL
fingerprint(){ p -Atqc "SELECT md5(string_agg(v,'|' ORDER BY v)) FROM (SELECT row_to_json(x)::text v FROM notes x UNION ALL SELECT row_to_json(x)::text FROM note_replies x UNION ALL SELECT row_to_json(x)::text FROM note_reactions x UNION ALL SELECT row_to_json(x)::text FROM note_attachments x UNION ALL SELECT row_to_json(x)::text FROM time_capsules x UNION ALL SELECT row_to_json(x)::text FROM couple_members x)s"; }
before=$(fingerprint)
p -Atqc "SELECT slot_name FROM pg_create_logical_replication_slot('qa_scheduled_delivery_wal','pgoutput')" | grep -qx qa_scheduled_delivery_wal
# Local synthetic signing key, never printed, sent outside loopback or saved in repo.
python3 - <<'PY' > "$d/jwt"
import secrets
print(secrets.token_hex(32))
PY
chmod 600 "$d/jwt"
cat > "$d/postgrest.conf" <<CONFIG
db-uri = "postgresql://authenticator@/postgres?host=$d/socket&port=18947"
db-schemas = "public"
db-anon-role = "anon"
db-pool = 2
jwt-secret = "$(cat "$d/jwt")"
server-host = "127.0.0.1"
server-port = 18946
log-level = "crit"
CONFIG
chmod 600 "$d/postgrest.conf"
DYLD_LIBRARY_PATH="$libpq_dir" "$binary" "$d/postgrest.conf" >"$d/rest.log" 2>&1 & restpid=$!
ready=0
for i in {1..60};do
 if curl -fsS --max-time 1 http://127.0.0.1:18946/ >/dev/null 2>&1;then ready=1;break;fi
 kill -0 "$restpid" 2>/dev/null || break
 sleep .1
done
test "$ready" = 1 || { echo 'FAIL local PostgREST not ready; inspect installed architecture/dependencies/config';exit 1; }
python3 "$suite/http-contract.py" "$d/jwt"
# Positive WAL control: only a disposable synthetic legacy note, never user rows.
p -c "INSERT INTO notes(id,user_id,title,content) VALUES('bbbbbbbb-bbbb-4bbb-8bbb-000000000099','a1111111-1111-4111-8111-111111111111','QA_PUBLICATION_POSITIVE','QA_PUBLICATION_POSITIVE')" >/dev/null
wal=$(p -Atqc "
 SELECT count(*) FILTER(WHERE position(convert_to('QA_PUBLICATION_POSITIVE','UTF8') IN data)>0),
        count(*) FILTER(WHERE position(convert_to('QA_PRIVATE_WAL_CANARY','UTF8') IN data)>0
                      OR position(convert_to('ne_note_private','UTF8') IN data)>0
                      OR position(convert_to('scheduled_notes_v1','UTF8') IN data)>0)
 FROM pg_logical_slot_get_binary_changes('qa_scheduled_delivery_wal',NULL,NULL,'proto_version','1','publication_names','supabase_realtime')")
positive=${wal%%|*};private=${wal##*|}
test "$positive" -ge 1
test "$private" = 0
echo "PASS actual pgoutput positive legacy canary $positive, scheduled private publication bytes $private (not WebSocket proof)"
p -c "SELECT pg_drop_replication_slot('qa_scheduled_delivery_wal'); DELETE FROM notes WHERE id='bbbbbbbb-bbbb-4bbb-8bbb-000000000099'" >/dev/null
test "$(fingerprint)" = "$before"
echo "PASS exact original synthetic legacy fingerprint $before restored"
