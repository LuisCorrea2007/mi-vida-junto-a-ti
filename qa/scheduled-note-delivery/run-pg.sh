#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd); suite="$root/qa/scheduled-note-delivery"
d=$(mktemp -d /tmp/ne-note-delivery-pg.XXXXXX); chmod 700 "$d"; mkdir -m700 "$d/socket"
pgbin=/usr/local/opt/postgresql@15/bin
cleanup(){ "$pgbin/pg_ctl" -D "$d/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$d"; }
trap cleanup EXIT
"$pgbin/initdb" -D "$d/data" -U syntheticqa --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 > /dev/null
"$pgbin/pg_ctl" -D "$d/data" -l "$d/pg.log" -o "-c listen_addresses='' -k $d/socket -p 18939 -c wal_level=logical" -w start > /dev/null
p(){ "$pgbin/psql" -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -h "$d/socket" -p 18939 -U syntheticqa -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -f "$root/supabase/migrations/20261228023000_secure_couple_invites_and_questions.sql" >/dev/null
awk '/^-- RETOS/{exit} {print}' "$root/supabase/migrations/20260908155930_6aad0aff-ef2b-4e6a-bd0e-ddcaccd72c79.sql" > "$d/capsules.sql"
p -f "$d/capsules.sql" >/dev/null
p -f "$suite/fixture.sql" >/dev/null
p -c "ALTER ROLE service_role BYPASSRLS; GRANT ALL ON public.notes,public.note_attachments,public.note_replies,public.note_reactions TO service_role" >/dev/null
p -f "$root/supabase/migrations/20261228205000_scope_capsule_opening.sql" >/dev/null
p -f "$root/supabase/migrations/20261228210000_scope_note_child_parent.sql" >/dev/null
fingerprint(){ p -Atqc "SELECT md5(string_agg(v,'|' ORDER BY v)) FROM (SELECT row_to_json(x)::text v FROM notes x UNION ALL SELECT row_to_json(x)::text FROM note_replies x UNION ALL SELECT row_to_json(x)::text FROM note_reactions x UNION ALL SELECT row_to_json(x)::text FROM note_attachments x UNION ALL SELECT row_to_json(x)::text FROM time_capsules x UNION ALL SELECT row_to_json(x)::text FROM couple_members x)s"; }
before=$(fingerprint)
if [ "${1:-}" = "--red" ]; then
 if p -f "$suite/cases.sql" > "$d/red.log" 2>&1; then echo "FAIL pre-feature checks unexpectedly pass"; exit 1; fi
 if ! grep -q 'MISSING_FEATURE: scheduled_note_binding_v1' "$d/red.log"; then cat "$d/red.log"; echo "FAIL unexpected RED reason"; exit 1; fi
 test "$(fingerprint)" = "$before"
 echo "EXPECTED RED: missing scheduled_note_binding_v1; fixture initialized, original fingerprints intact"
 exit 1
fi
migration="$root/supabase/migrations/20261228211000_private_scheduled_notes.sql"
# D18 test ALL TABLES denial before ordinary installation. Transaction rejects, no partial data/schema.
p -c 'CREATE PUBLICATION qa_all FOR ALL TABLES' >/dev/null
if p -f "$migration" >"$d/all.log" 2>&1; then echo "FAIL all-tables publication accepted";exit 1;fi
grep -q 'publication' "$d/all.log"
test "$(p -Atqc "SELECT to_regnamespace('ne_note_private') IS NULL")" = t
p -c 'DROP PUBLICATION qa_all' >/dev/null
# D34 guard must pin the automatic generation of membership IDs.
p -c 'ALTER TABLE public.couple_members ALTER COLUMN id DROP DEFAULT' >/dev/null
if p -f "$migration" >"$d/member-default.log" 2>&1; then echo 'FAIL missing member UUID generation accepted';exit 1;fi
grep -q 'membership generation' "$d/member-default.log"
test "$(p -Atqc "SELECT to_regnamespace('ne_note_private') IS NULL")" = t
p -c 'ALTER TABLE public.couple_members ALTER COLUMN id SET DEFAULT gen_random_uuid()' >/dev/null
p -c 'ALTER TABLE public.couple_members DISABLE TRIGGER couple_members_capacity' >/dev/null
if p -f "$migration" >"$d/member-capacity.log" 2>&1; then echo 'FAIL disabled capacity trigger accepted';exit 1;fi
grep -q 'membership generation' "$d/member-capacity.log"
test "$(p -Atqc "SELECT to_regnamespace('ne_note_private') IS NULL")" = t
p -c 'ALTER TABLE public.couple_members ENABLE TRIGGER couple_members_capacity' >/dev/null
# Simulate altered join RPC body in a disposable child database is unnecessary:
# save original source exact as runnable CREATE OR REPLACE via catalog query,
# replace with a harmless fixture definition, and restore exact.
p -Atqc "SELECT pg_get_functiondef('public.join_couple_space(text)'::regprocedure)" > "$d/join-restore.sql"
p -c "CREATE OR REPLACE FUNCTION public.join_couple_space(invite_code text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS \$\$ BEGIN RETURN NULL; END \$\$;" >/dev/null
if p -f "$migration" >"$d/member-join.log" 2>&1; then echo 'FAIL changed join definition accepted';exit 1;fi
grep -q 'membership generation' "$d/member-join.log"
test "$(p -Atqc "SELECT to_regnamespace('ne_note_private') IS NULL")" = t
p -f "$d/join-restore.sql" >/dev/null
echo 'PASS generation guard rejects default, capacity, join-body drift'
p -f "$migration" >/dev/null
if p -f "$migration" >"$d/rerun.log" 2>&1; then echo 'FAIL version collision did not refuse';exit 1;fi
grep -q 'version already exists' "$d/rerun.log"
test "$(fingerprint)" = "$before"
echo "PASS migration preserves legacy fingerprint $before"
p -f "$suite/cases.sql"
test "$(fingerprint)" = "$before"
echo "PASS suite rolls back all fixture changes; legacy exact fingerprint $before"
# No concurrent sessions in RED. GREEN only, bounded 2x3s waits.
source "$suite/concurrency.sh"
# Small measured preview: 15 isolated calls, no UI traffic or actual profiles.
p -c "SET ROLE authenticated; SET request.jwt.claim.sub='a1111111-1111-4111-8111-111111111111'; EXPLAIN (ANALYZE, COSTS OFF) SELECT public.scheduled_note_time_v1(date_trunc('minute',now() AT TIME ZONE 'UTC')+interval '1 day',zones.zone) FROM (SELECT zone FROM unnest(ARRAY['America/Guayaquil','America/New_York','Pacific/Kiritimati']) zone CROSS JOIN generate_series(1,5)) zones;"
