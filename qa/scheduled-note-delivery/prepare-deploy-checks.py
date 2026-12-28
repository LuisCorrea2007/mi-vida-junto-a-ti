#!/usr/bin/env python3
"""Local source-only generator. Does not connect to any database."""
import hashlib
import re
import sys
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
SUITE=Path(__file__).resolve().parent
MIGRATION=ROOT/'supabase/migrations/20261228211000_private_scheduled_notes.sql'
EXPECTED='c0ac4ba63071ac9f05c04b17f2e3fbd9912536beac5b6bb62033a895303753e7'
raw=MIGRATION.read_bytes()
if hashlib.sha256(raw).hexdigest()!=EXPECTED:
    raise SystemExit('BLOCKED: scheduled-note migration source SHA drift')
source=raw.decode()
guard=source.split('DO $guard$\n',1)[1].split('END $guard$;',1)[0]
conditions=re.findall(r'^ IF (.*?)\s+THEN RAISE EXCEPTION \'([^\']+)\'; END IF;',guard,flags=re.M|re.S)
if len(conditions)!=4:
    raise SystemExit(f'BLOCKED: guard syntax changed: {len(conditions)}')
header=f'''-- READ ONLY: privilege/metadata booleans and aggregate fingerprints ONLY.
-- Exact scheduled-note source SHA-256 {EXPECTED}.
-- No raw row content, IDs, function bodies or secrets returned.
-- Read-only proof; any false/missing check stops deployment. No retries on uncertainty.
'''
# Fingerprint only named historical feature tables; no membership/Auth/Storage
# or new private scheduled-note table reads. Concurrent real edits can change
# hashes; a mismatch is a stop/reconcile gate, not evidence of deletion.
targets=('notes','note_attachments','note_reactions','note_replies','surprises')
fingers='\nUNION ALL\n'.join(f"""SELECT '{t}' AS item,count(*) AS row_count,
 md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY t.id),'')) AS fingerprint FROM public.{t} t""" for t in targets)
tail=f'''
), fingerprints AS (
{fingers}
)
SELECT 'guard' AS result_type,item,ok IS TRUE AS ok,NULL::bigint AS row_count,NULL::text AS fingerprint FROM checks
UNION ALL SELECT 'table',item,true,row_count,fingerprint FROM fingerprints
ORDER BY result_type,item;
'''
exact=['namespace_version_unused','no_all_tables_publication','membership_identity_authorization','membership_generation_and_rpc_contracts']
checks=[f"SELECT 'migration:{name}'::text AS item,coalesce(NOT ({cond}),false) AS ok" for name,(cond,_) in zip(exact,conditions)]
# Unbundle effective privileges independently so one failed group has precise
# evidence, without returning actual grant lists or reading membership rows.
checks.append('''SELECT 'member_table:'||role_name||':'||privilege,
 NOT has_table_privilege(role_name,'public.couple_members',privilege)
FROM (VALUES ('anon'),('authenticated')) r(role_name)
CROSS JOIN (VALUES ('INSERT'),('UPDATE'),('TRUNCATE'),('TRIGGER')) p(privilege)''')
checks.append('''SELECT 'member_column:'||role_name||':'||privilege,
 NOT has_any_column_privilege(role_name,'public.couple_members',privilege)
FROM (VALUES ('anon'),('authenticated')) r(role_name)
CROSS JOIN (VALUES ('INSERT'),('UPDATE')) p(privilege)''')
# Also pin existing independently reviewed deployment preflight diagnostics
# (including trusted service role), without changing original proof file.
prior=(SUITE/'preflight-read-only.sql').read_text().split('WITH checks AS (\n',1)[1].rsplit(')\nSELECT item,ok IS TRUE AS ok FROM checks ORDER BY item;',1)[0]
if 'service_role_trusted_bypass' not in prior:raise SystemExit('BLOCKED: preflight source drift')
checks.append(prior)
pre=header+'WITH checks AS (\n'+'\nUNION ALL\n'.join(checks)+tail
# Exact previously verified 5-check postflight, plus the same historical
# aggregate counts+hashes. Private scheduled-note table is never queried.
postsrc=(SUITE/'postflight-read-only.sql').read_text()
prefix=postsrc[postsrc.index('WITH expected('):].rsplit(')\nSELECT item,ok IS TRUE AS ok FROM checks ORDER BY item;',1)[0]
post=header+prefix+tail
# Separate minimum ACL repair candidate. Not an automatic migration or
# alteration of scheduled-note source. Preserve all original guard clauses
# except allowing precisely UPDATE drift in this precondition; after revoke
# reassert the exact original 4 guards (the real migration reasserts also).
identity=conditions[2][0]
identity_except_update=identity.replace("'INSERT,UPDATE,TRUNCATE,TRIGGER'","'INSERT,TRUNCATE,TRIGGER'").replace("'INSERT,UPDATE'","'INSERT'")
if identity_except_update==identity:raise SystemExit('BLOCKED: expected UPDATE guard not present')
# ACL provenance is verified both in the read-only query and under the
# repair lock. Inspect explicit/default ACLs only, never membership rows.
acl_cte='''WITH target AS (
 SELECT oid,relowner,relacl FROM pg_class WHERE oid='public.couple_members'::regclass
), browser AS (
 SELECT oid,rolname,rolsuper,rolbypassrls FROM pg_roles WHERE rolname IN ('anon','authenticated')
), grants AS (
 SELECT 0::smallint AS column_no,a.grantor,a.grantee,a.privilege_type,a.is_grantable
 FROM target t CROSS JOIN LATERAL aclexplode(coalesce(t.relacl,acldefault('r',t.relowner))) a
 UNION ALL
 SELECT col.attnum,a.grantor,a.grantee,a.privilege_type,a.is_grantable
 FROM target t JOIN pg_attribute col ON col.attrelid=t.oid
 CROSS JOIN LATERAL aclexplode(col.attacl) a WHERE col.attnum>0 AND NOT col.attisdropped
)'''
shape_cte=acl_cte+''', checks AS (
 SELECT 'browser_roles_not_privileged' AS item,
 (SELECT count(*)=2 FROM browser WHERE NOT rolsuper AND NOT rolbypassrls) AS ok
 UNION ALL SELECT 'public_no_update_table_or_column',
 NOT EXISTS(SELECT 1 FROM grants WHERE grantee=0 AND privilege_type='UPDATE')
 UNION ALL SELECT 'direct_anon_update_table',
 EXISTS(SELECT 1 FROM grants g JOIN browser b ON b.oid=g.grantee WHERE b.rolname='anon' AND g.column_no=0 AND g.privilege_type='UPDATE')
 UNION ALL SELECT 'direct_authenticated_update_table',
 EXISTS(SELECT 1 FROM grants g JOIN browser b ON b.oid=g.grantee WHERE b.rolname='authenticated' AND g.column_no=0 AND g.privilege_type='UPDATE')
 UNION ALL SELECT 'direct_update_owner_grantor_no_grant_option',
 NOT EXISTS(SELECT 1 FROM grants g CROSS JOIN target t
 WHERE g.grantee IN(SELECT oid FROM browser) AND g.privilege_type='UPDATE'
 AND (g.grantor<>t.relowner OR g.is_grantable))
 UNION ALL SELECT 'no_browser_delegated_update',
 NOT EXISTS(SELECT 1 FROM grants WHERE privilege_type='UPDATE' AND grantor IN(SELECT oid FROM browser))
 UNION ALL SELECT 'no_browser_owner_or_cross_role_membership',
 NOT EXISTS(SELECT 1 FROM browser b CROSS JOIN target t WHERE pg_has_role(b.oid,t.relowner,'MEMBER'))
 AND NOT EXISTS(SELECT 1 FROM browser a CROSS JOIN browser b WHERE a.oid<>b.oid AND pg_has_role(a.oid,b.oid,'MEMBER'))
 UNION ALL SELECT 'no_inherited_update_role_path',
 NOT EXISTS(SELECT 1 FROM grants g CROSS JOIN browser b WHERE g.privilege_type='UPDATE'
 AND g.grantee NOT IN(SELECT oid FROM browser)
 AND CASE WHEN g.grantee=0 THEN false ELSE pg_has_role(b.oid,g.grantee,'MEMBER') END)
)'''
shape=header+shape_cte+"\nSELECT item,ok IS TRUE AS ok FROM checks ORDER BY item;\n"
# Internal fingerprint of every unrelated ACL row including grantor, grant
# option and column number. Never expose it to the browser or user.
acl_fingerprint=acl_cte+'''
SELECT md5(coalesce(string_agg(format('%s:%s:%s:%s:%s',column_no,grantor,grantee,privilege_type,is_grantable),'|' ORDER BY column_no,grantor,grantee,privilege_type,is_grantable),'')) INTO acl_value
FROM grants WHERE NOT(privilege_type='UPDATE' AND grantee IN(SELECT oid FROM browser));'''
repair_head='''-- CANDIDATE ONLY: separate privilege reduction before scheduled notes.
-- Not approved for production. No row DML, no membership mutation.
-- Requires fresh metadata-only preflight proving UPDATE is the only drift.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='20s';
LOCK TABLE public.couple_members IN SHARE ROW EXCLUSIVE MODE;
DO $guard$
DECLARE shape_ok boolean;
BEGIN
'''
def as_guard(clauses):
    return '\n'.join(" IF "+cond+" THEN RAISE EXCEPTION '"+err+"'; END IF;" for cond,err in clauses)
repair=repair_head+as_guard([conditions[0],conditions[1],(identity_except_update,conditions[2][1]),conditions[3]])+'''
 IF (SELECT count(*) FROM pg_policy WHERE polrelid='public.couple_members'::regclass)<>2
 OR NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.couple_members'::regclass
   AND polname='couple_members_select' AND polcmd='r' AND polpermissive
   AND polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='authenticated')]::oid[]
   AND polwithcheck IS NULL AND replace(pg_get_expr(polqual,polrelid),'public.','')='((user_id = auth.uid()) OR (couple_id = my_couple_id()))')
 OR NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.couple_members'::regclass
   AND polname='couple_members_delete' AND polcmd='d' AND polpermissive
   AND polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='authenticated')]::oid[]
   AND polwithcheck IS NULL AND pg_get_expr(polqual,polrelid)='(user_id = auth.uid())')
 OR NOT has_table_privilege('authenticated','public.couple_members','SELECT')
 OR NOT has_table_privilege('authenticated','public.couple_members','DELETE')
 OR NOT has_table_privilege('service_role','public.couple_members','SELECT')
 OR NOT has_table_privilege('service_role','public.couple_members','INSERT')
 OR NOT has_table_privilege('service_role','public.couple_members','UPDATE')
 OR NOT has_table_privilege('service_role','public.couple_members','DELETE')
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated') AND (rolbypassrls OR rolsuper))
 OR NOT EXISTS(SELECT 1 FROM (VALUES ('anon'),('authenticated')) r(role_name)
   WHERE has_table_privilege(r.role_name,'public.couple_members','UPDATE')
      OR has_any_column_privilege(r.role_name,'public.couple_members','UPDATE'))
 THEN RAISE EXCEPTION 'membership update ACL repair unexpected shape or no drift';END IF;
 '''+shape_cte+'''
 SELECT count(*)=8 AND bool_and(ok IS TRUE) INTO shape_ok FROM checks;
 IF NOT coalesce(shape_ok,false) THEN RAISE EXCEPTION 'unexpected UPDATE ACL provenance or inherited role path';END IF;
END $guard$;
-- Remove only explicit browser UPDATE. PUBLIC is proven absent, not revoked.
DO $revoke$
DECLARE columns_sql text; acl_value text; before_acl text;
BEGIN
 '''+acl_fingerprint+'''
 before_acl:=acl_value;
 REVOKE UPDATE ON TABLE public.couple_members FROM anon,authenticated;
 SELECT string_agg(format('%I',attname),',' ORDER BY attnum) INTO columns_sql
 FROM pg_attribute WHERE attrelid='public.couple_members'::regclass AND attnum>0 AND NOT attisdropped;
 IF columns_sql IS NULL THEN RAISE EXCEPTION 'membership columns absent';END IF;
 EXECUTE format('REVOKE UPDATE (%s) ON TABLE public.couple_members FROM anon,authenticated',columns_sql);
 '''+acl_fingerprint+'''
 IF acl_value IS DISTINCT FROM before_acl THEN RAISE EXCEPTION 'unrelated membership ACL changed';END IF;
END $revoke$;
DO $verify$
BEGIN
'''+as_guard(conditions)+'''
 IF NOT has_table_privilege('authenticated','public.couple_members','SELECT')
 OR NOT has_table_privilege('authenticated','public.couple_members','DELETE')
 OR NOT has_table_privilege('service_role','public.couple_members','SELECT')
 OR NOT has_table_privilege('service_role','public.couple_members','INSERT')
 OR NOT has_table_privilege('service_role','public.couple_members','UPDATE')
 OR NOT has_table_privilege('service_role','public.couple_members','DELETE')
 THEN RAISE EXCEPTION 'membership required grant changed';END IF;
END $verify$;
COMMIT;
'''
for name,out in [('deploy-preflight-readonly.sql',pre),('deploy-postflight-readonly.sql',post),('deploy-acl-shape-readonly.sql',shape),('candidate-membership-update-acl.sql',repair)]:
    file=SUITE/name
    if '--check' in sys.argv:
        if not file.exists() or file.read_text()!=out:raise SystemExit('BLOCKED: generated artifact drift '+name)
    else:file.write_text(out)
    print(name,len(out.encode()),hashlib.sha256(out.encode()).hexdigest())
