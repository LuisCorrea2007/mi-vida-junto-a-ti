#!/bin/bash
# Synthetic-only, run only with isolated PostgreSQL resource slot.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd); suite="$root/qa/scheduled-note-delivery"
d=$(mktemp -d /tmp/ne-note-preflight-lab.XXXXXX); chmod 700 "$d"; mkdir -m700 "$d/socket"
pgbin=/usr/local/opt/postgresql@15/bin
cleanup(){ "$pgbin/pg_ctl" -D "$d/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$d"; }
trap cleanup EXIT
python3 "$suite/prepare-deploy-checks.py" --check
"$pgbin/initdb" -D "$d/data" -U syntheticqa --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
"$pgbin/pg_ctl" -D "$d/data" -l "$d/pg.log" -o "-c listen_addresses='' -k $d/socket -p 18941 -c wal_level=logical" -w start >/dev/null
p(){ "$pgbin/psql" -X -v ON_ERROR_STOP=1 -h "$d/socket" -p 18941 -U syntheticqa -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -f "$root/supabase/migrations/20261228023000_secure_couple_invites_and_questions.sql" >/dev/null
awk '/^-- RETOS/{exit} {print}' "$root/supabase/migrations/20260908155930_6aad0aff-ef2b-4e6a-bd0e-ddcaccd72c79.sql" >"$d/capsules.sql"
p -f "$d/capsules.sql" >/dev/null
p -f "$suite/fixture.sql" >/dev/null
p -c "ALTER ROLE service_role BYPASSRLS; GRANT ALL ON public.notes,public.note_attachments,public.note_replies,public.note_reactions TO service_role" >/dev/null
p -f "$root/supabase/migrations/20261228205000_scope_capsule_opening.sql" >/dev/null
p -f "$root/supabase/migrations/20261228210000_scope_note_child_parent.sql" >/dev/null
# Only for hash-preservation test; not a reconstruction of live surprises.
p -c "CREATE TABLE public.surprises(id uuid PRIMARY KEY, canary text); INSERT INTO public.surprises VALUES(gen_random_uuid(),'SYNTHETIC_SURPRISE_CANARY'); GRANT UPDATE ON public.couple_members TO authenticated,anon; GRANT UPDATE(user_id) ON public.couple_members TO authenticated;" >/dev/null
p -Atf "$suite/deploy-preflight-readonly.sql" >"$d/pre-red.tsv"
test "$(grep -c '^guard|.*|f||$' "$d/pre-red.tsv")" = 6
for role in anon authenticated;do
 grep -q "^guard|member_table:$role:UPDATE|f||$" "$d/pre-red.tsv"
 grep -q "^guard|member_column:$role:UPDATE|f||$" "$d/pre-red.tsv"
done
grep -q '^guard|migration:membership_identity_authorization|f||$' "$d/pre-red.tsv"
grep -q '^guard|members_browser_no_forge|f||$' "$d/pre-red.tsv"
migration="$root/supabase/migrations/20261228211000_private_scheduled_notes.sql"
if p -f "$migration" >"$d/red.log" 2>&1;then echo 'FAIL exact migration accepts UPDATE drift';exit 1;fi
grep -q 'unexpected membership identity or authorization metadata' "$d/red.log"
test "$(p -Atqc "SELECT to_regnamespace('ne_note_private') IS NULL")" = t
echo 'RED exact migration rejects browser UPDATE drift; diagnostic preflight identifies only six expected red checks'
member_fingerprint(){ p -Atqc "SELECT md5(coalesce(string_agg(md5(to_jsonb(m)::text),'' ORDER BY id),'')) FROM public.couple_members m"; }
before_members=$(member_fingerprint)
repair="$suite/candidate-membership-update-acl.sql"
shape="$suite/deploy-acl-shape-readonly.sql"
p -c "CREATE ROLE qa_unrelated; CREATE ROLE qa_inherited; GRANT SELECT,UPDATE ON public.couple_members TO qa_unrelated; GRANT UPDATE(created_at) ON public.couple_members TO qa_unrelated;" >/dev/null
acl_unchanged(){ p -Atqc "SELECT md5(coalesce(string_agg(v,'|' ORDER BY v),'')) FROM (SELECT format('%s:%s',oid,relacl) v FROM pg_class WHERE oid='public.couple_members'::regclass UNION ALL SELECT format('%s:%s',attnum,attacl) FROM pg_attribute WHERE attrelid='public.couple_members'::regclass AND attnum>0 AND NOT attisdropped) q"; }
expect_acl_refusal(){
 local before
 before=$(acl_unchanged)
 if p -f "$repair" >"$d/acl-drift.log" 2>&1;then echo 'FAIL unsafe ACL provenance accepted';exit 1;fi
 grep -q 'unexpected UPDATE ACL provenance or inherited role path' "$d/acl-drift.log"
 test "$(acl_unchanged)" = "$before"
 test "$(member_fingerprint)" = "$before_members"
}
# PUBLIC UPDATE would affect unrelated roles; never revoke it as side effect.
p -c 'GRANT UPDATE ON public.couple_members TO PUBLIC; CREATE ROLE qa_public_only;' >/dev/null
p -Atf "$shape" >"$d/public.tsv"
grep -q '^public_no_update_table_or_column|f$' "$d/public.tsv"
expect_acl_refusal
test "$(p -Atqc "SELECT has_table_privilege('qa_public_only','public.couple_members','UPDATE')")" = t
p -c 'REVOKE UPDATE ON public.couple_members FROM PUBLIC; GRANT UPDATE(user_id) ON public.couple_members TO PUBLIC;' >/dev/null
p -Atf "$shape" >"$d/public-column.tsv"
grep -q '^public_no_update_table_or_column|f$' "$d/public-column.tsv"
expect_acl_refusal
test "$(p -Atqc "SELECT has_column_privilege('qa_public_only','public.couple_members','user_id','UPDATE')")" = t
p -c 'REVOKE UPDATE(user_id) ON public.couple_members FROM PUBLIC; GRANT UPDATE ON public.couple_members TO qa_inherited; GRANT qa_inherited TO authenticated;' >/dev/null
p -Atf "$shape" >"$d/inherited.tsv"
grep -q '^no_inherited_update_role_path|f$' "$d/inherited.tsv"
expect_acl_refusal
test "$(p -Atqc "SELECT has_table_privilege('qa_inherited','public.couple_members','UPDATE')")" = t
p -c 'REVOKE qa_inherited FROM authenticated; GRANT UPDATE ON public.couple_members TO authenticated WITH GRANT OPTION; SET ROLE authenticated; GRANT UPDATE ON public.couple_members TO qa_public_only; RESET ROLE;' >/dev/null
p -Atf "$shape" >"$d/delegated.tsv"
grep -q '^direct_update_owner_grantor_no_grant_option|f$' "$d/delegated.tsv"
grep -q '^no_browser_delegated_update|f$' "$d/delegated.tsv"
expect_acl_refusal
p -c 'SET ROLE authenticated; REVOKE UPDATE ON public.couple_members FROM qa_public_only; RESET ROLE; REVOKE GRANT OPTION FOR UPDATE ON public.couple_members FROM authenticated;' >/dev/null
p -Atf "$shape" >"$d/shape-green.tsv"
test "$(grep -c '|t$' "$d/shape-green.tsv")" = 8
echo 'PASS 8/8 direct ACL shape; PUBLIC table/column, inherited and delegated UPDATE drift refuse atomically'
p -c 'ALTER TABLE public.couple_members DISABLE TRIGGER couple_members_capacity;' >/dev/null
if p -f "$repair" >"$d/drift.log" 2>&1;then echo 'FAIL ACL candidate ignores unrelated metadata drift';exit 1;fi
grep -q 'unexpected membership generation' "$d/drift.log"
test "$(p -Atqc "SELECT has_table_privilege('authenticated','public.couple_members','UPDATE')")" = t
p -c 'ALTER TABLE public.couple_members ENABLE TRIGGER couple_members_capacity;' >/dev/null
p -f "$repair" >/dev/null
test "$(member_fingerprint)" = "$before_members"
test "$(p -Atqc "SELECT has_table_privilege('qa_unrelated','public.couple_members','SELECT') AND has_table_privilege('qa_unrelated','public.couple_members','UPDATE') AND has_column_privilege('qa_unrelated','public.couple_members','created_at','UPDATE') AND has_table_privilege('qa_inherited','public.couple_members','UPDATE')")" = t
p -Atf "$suite/deploy-preflight-readonly.sql" >"$d/pre-green.tsv"
test "$(grep -c '^guard|.*|t||$' "$d/pre-green.tsv")" = 29
grep '^table|' "$d/pre-red.tsv" >"$d/before.tsv"
grep '^table|' "$d/pre-green.tsv" >"$d/after-acl.tsv"
cmp "$d/before.tsv" "$d/after-acl.tsv"
echo 'PASS guarded ACL-only repair preserves membership and five historical fingerprints; exact preflight 29/29'
# Existing app flows: authorized select / create / issue / join / owner unlink.
# Roll back all fixture changes. Direct UPDATE denied at table privilege layer.
p <<'SQL'
BEGIN;
SET ROLE authenticated;
SET request.jwt.claim.sub='a3333333-3333-4333-8333-333333333333';
SELECT public.create_couple_space() AS new_space \gset
SELECT public.issue_couple_invite() AS test_code \gset
SET request.jwt.claim.sub='a4444444-4444-4444-8444-444444444444';
SELECT public.join_couple_space(:'test_code');
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.couple_members WHERE user_id=auth.uid())
 THEN RAISE EXCEPTION 'client SELECT failed';END IF;
 BEGIN UPDATE public.couple_members SET user_id=user_id WHERE user_id=auth.uid(); RAISE EXCEPTION 'browser UPDATE accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 DELETE FROM public.couple_members WHERE user_id=auth.uid();
 IF EXISTS(SELECT 1 FROM public.couple_members WHERE user_id=auth.uid())
 THEN RAISE EXCEPTION 'owner unlink failed';END IF;
END $$;
ROLLBACK;
SQL
test "$(member_fingerprint)" = "$before_members"
p -f "$migration" >/dev/null
p -Atf "$suite/deploy-postflight-readonly.sql" >"$d/post.tsv"
test "$(grep -c '^guard|.*|t||$' "$d/post.tsv")" = 5
grep '^table|' "$d/post.tsv" >"$d/after-notes.tsv"
cmp "$d/before.tsv" "$d/after-notes.tsv"
test "$(member_fingerprint)" = "$before_members"
if grep -q 'SYNTHETIC_SURPRISE_CANARY\|QA_NOTE_FUTURE_BODY' "$d/pre-red.tsv" "$d/pre-green.tsv" "$d/post.tsv";then echo 'FAIL raw content exposed';exit 1;fi
echo 'PASS exact scheduled migration after ACL repair; postflight 5/5, all five historical fingerprints identical; no row content'
