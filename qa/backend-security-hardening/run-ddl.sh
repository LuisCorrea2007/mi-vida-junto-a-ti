#!/bin/bash
set -euo pipefail
out=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$out/../.." && pwd)
temp=$(mktemp -d /tmp/ne-hardening-ddl-pg.XXXXXX)
mkdir -m 700 "$temp/socket"
cleanup(){ pg_ctl -D "$temp/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$temp"; }
trap cleanup EXIT HUP INT TERM
initdb -D "$temp/data" -U syntheticqa --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$temp/data" -l "$temp/pg.log" -o "-c listen_addresses='' -k $temp/socket -p 18879" -w start >/dev/null
p(){ command psql -X -v ON_ERROR_STOP=1 -h "$temp/socket" -p 18879 -U syntheticqa -d postgres "$@"; }
p -f "$root/qa/security_fixture.sql" >/dev/null
p -f "$out/ddl_qa.sql" >/dev/null
# Inherited TRUNCATE cannot be removed by direct revoke; must fail and preserve grants.
if p -f "$root/docs/deploy/20261228_revoke_browser_ddl_privileges.sql" >"$temp/ddl-inherited.log" 2>&1; then echo 'FAIL inherited grant not detected'; exit 1; fi
grep 'effective inherited TRUNCATE' "$temp/ddl-inherited.log"
test "$(p -Atqc "SELECT has_table_privilege('authenticated','public.qa_acl','TRUNCATE')")" = t
echo 'PASS inherited grant abort rolls back earlier direct revocations'
p -c 'REVOKE TRUNCATE ON public.qa_acl_inherited FROM qa_inherited;' >/dev/null
before=$(p -Atqc "SELECT md5(jsonb_agg(to_jsonb(a) ORDER BY id)::text) FROM public.qa_acl a")
p -f "$root/docs/deploy/20261228_revoke_browser_ddl_privileges.sql"
after=$(p -Atqc "SELECT md5(jsonb_agg(to_jsonb(a) ORDER BY id)::text) FROM public.qa_acl a")
test "$before" = "$after"
echo 'PASS existing row hash unchanged'
p -c "SELECT has_table_privilege('service_role','public.qa_acl','TRUNCATE'),has_table_privilege('service_role','public.qa_acl','TRIGGER'),has_table_privilege('authenticated','public.qa_acl','REFERENCES');"
test "$(p -Atqc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN('r','p') AND (has_table_privilege('authenticated',c.oid,'TRUNCATE,TRIGGER') OR has_table_privilege('anon',c.oid,'TRUNCATE,TRIGGER'))")" = 0
echo 'PASS all public ordinary tables: no anon/authenticated TRUNCATE or TRIGGER; preserved service-role and REFERENCES'
p -c "SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; INSERT INTO public.qa_acl VALUES (3,auth.uid(),'new'); UPDATE public.qa_acl SET payload='updated' WHERE id=3; SELECT payload FROM public.qa_acl WHERE id=3; DELETE FROM public.qa_acl WHERE id=3; RESET ROLE;"
test "$(p -Atqc "SELECT count(*) FROM public.qa_acl")" = 2
test "$(p -Atqc "SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; SELECT count(*) FROM public.qa_acl")" = 1
if p -c "SET ROLE authenticated; TRUNCATE public.qa_acl;" >"$out/ddl-truncate.log" 2>&1; then echo 'FAIL synthetic truncate allowed'; exit 1; fi
grep 'permission denied' "$out/ddl-truncate.log"
test "$(p -Atqc "SELECT count(*) FROM public.qa_acl")" = 2
echo 'PASS authenticated INSERT SELECT UPDATE DELETE and RLS still work; direct synthetic truncate denied'
p -f "$root/docs/deploy/20261228_revoke_browser_ddl_privileges.sql"
echo 'PASS repeat execution safe'
