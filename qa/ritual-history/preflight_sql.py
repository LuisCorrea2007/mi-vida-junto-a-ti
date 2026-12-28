#!/usr/bin/env python3
"""Regenerate read-only Lovable checks from the exact guarded migration.

Never executes SQL, reads real rows, or transmits files. The generated SQL
returns only guard booleans, counts and opaque whole-table fingerprints for
the two ritual tables. The SQL editor role must be the intended migration role.
"""
from pathlib import Path
import hashlib
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
MIGRATION = ROOT / 'supabase/migrations/20261228220000_ritual_history_scope.sql'
HERE = Path(__file__).resolve().parent
source = MIGRATION.read_text()
guard = source.split('DO $guard$', 1)[1].split('$guard$;', 1)[0]
decl, payload = guard.split('BEGIN\n', 1)
refs = re.findall(r"^\s*(\w+) oid:=(.+?);$", decl, flags=re.M)
conds = re.findall(r"^ IF (.*?)\s+THEN\s+RAISE EXCEPTION '([^']+)';\s*END IF;", payload, flags=re.M | re.S)
if len(refs) != 8 or len(conds) != 11:
    raise SystemExit(f'Guard format changed; review manually: {len(refs)=}, {len(conds)=}')
if len(re.findall(r'^ IF ', payload, flags=re.M)) != len(conds):
    raise SystemExit('A guarded clause was not translated')
sha = hashlib.sha256(MIGRATION.read_bytes()).hexdigest()
header = f"""-- READ ONLY: no DO/DDL/DML, no row-level output, no auth/storage reads.
-- Derived from migration SHA-256 {sha}.
-- Run as intended schema migration role, review all booleans before upgrade.
-- Counts and aggregate fingerprints only for the two ritual tables.
-- If data changes concurrently fingerprints may differ; do not infer deletion.
"""
# Same algorithm pre/post, compact fixed-width row digest aggregate; no
# individual record hash or raw data returned. jsonb canonicalizes key order.
fingerprint = """SELECT 'couple_rituals' AS table_name, count(*) AS row_count,
       md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' ORDER BY t.id), '')) AS fingerprint
FROM public.couple_rituals t
UNION ALL
SELECT 'ritual_completions', count(*),
       md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' ORDER BY t.id), ''))
FROM public.ritual_completions t"""
cteref = "WITH refs AS (\n SELECT " + ",\n        ".join(f"{expr}::oid AS {name}" for name,expr in refs) + "\n), "
rows = []
for condition, problem in conds:
    rows.append(f"""SELECT '{problem}'::text AS check_name,
       coalesce(NOT ({condition}), false) AS pass
FROM refs""")
rows.append("""SELECT 'RPC and restrictive policy not already installed',
 to_regprocedure('public.ne_set_ritual_completion_v1(uuid,uuid,uuid,uuid,uuid,text,date,boolean)') IS NULL
 AND NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=mark AND polname='ne_ritual_marks_current_actor')
FROM refs""")
aggregation = """SELECT 'guard' AS result_type, check_name AS item, pass, NULL::bigint AS row_count, NULL::text AS fingerprint
FROM checks
UNION ALL
SELECT 'table', table_name, true, row_count, fingerprint FROM fingerprints
ORDER BY result_type,item;\n"""
pre = header + cteref + "checks AS (\n" + "\nUNION ALL\n".join(rows) + "\n), fingerprints AS (\n" + fingerprint + "\n)\n" + aggregation

body = source.split('AS $body$\n', 1)[1].split('$body$;', 1)[0]
# Compare source digest internally; do not emit raw body, function config,
# stored function hash, individual grants or row-level content.
bodymd5 = hashlib.md5(body.encode()).hexdigest()
post = header + cteref + """fn AS (
 SELECT to_regprocedure('public.ne_set_ritual_completion_v1(uuid,uuid,uuid,uuid,uuid,text,date,boolean)') AS fn
), checks AS (
 SELECT 'Restrictive current actor policy' AS check_name,
   (SELECT count(*)=4 FROM pg_policy WHERE polrelid=mark)
   AND EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=mark AND polname='ne_ritual_marks_current_actor'
     AND polcmd='r' AND NOT polpermissive AND polroles=ARRAY[authrole]::oid[]
     AND polwithcheck IS NULL AND replace(pg_get_expr(polqual,mark),'public.','')='same_space(user_id)') AS pass
 FROM refs
 UNION ALL
 SELECT 'Exact RPC source and security metadata',
   EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=fn.fn AND p.prosecdef AND p.provolatile='v'
     AND p.prorettype='boolean'::regtype AND p.proconfig=ARRAY['search_path=""']
     AND md5(p.prosrc)='BODY_MD5') FROM fn
 UNION ALL
 SELECT 'Browser mark reads only, RPC authenticated only',
   has_table_privilege('authenticated',mark,'SELECT')
   AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated']) role_name
      WHERE has_any_column_privilege(role_name,mark,'INSERT')
        OR has_any_column_privilege(role_name,mark,'UPDATE')
        OR has_table_privilege(role_name,mark,'DELETE')
        OR has_table_privilege(role_name,mark,'TRUNCATE')
        OR has_table_privilege(role_name,mark,'TRIGGER'))
   AND NOT has_any_column_privilege('anon',mark,'SELECT')
   AND coalesce(has_function_privilege('authenticated',fn.fn,'EXECUTE'),false)
   AND NOT coalesce(has_function_privilege('anon',fn.fn,'EXECUTE'),true)
 FROM refs CROSS JOIN fn
 UNION ALL
 SELECT 'Service ACL still permitted', has_table_privilege('service_role',mark,'SELECT')
   AND has_table_privilege('service_role',mark,'INSERT') AND has_table_privilege('service_role',mark,'DELETE')
 FROM refs
 UNION ALL
 SELECT 'Both ritual tables RLS enabled',
   (SELECT count(*)=2 FROM pg_class WHERE oid IN(ritual,mark) AND relkind='r' AND relrowsecurity)
 FROM refs
), fingerprints AS (
""" + fingerprint + "\n)\n" + aggregation
post = post.replace('BODY_MD5', bodymd5)
# PostgreSQL stores the full AS $$ body, including the initial newline.
post = post.replace(bodymd5, hashlib.md5(('\n'+body).encode()).hexdigest())

for path, expected in [(HERE/'preflight-readonly.sql',pre),(HERE/'postflight-readonly.sql',post)]:
    if '--check' in sys.argv:
        if not path.exists() or path.read_text()!=expected:
            raise SystemExit(f'Stale generated check: {path.name}')
    else:
        path.write_text(expected)
    print(f'{path.name} SHA256 {hashlib.sha256(expected.encode()).hexdigest()}')
