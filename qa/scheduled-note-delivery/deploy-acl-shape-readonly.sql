-- READ ONLY: privilege/metadata booleans and aggregate fingerprints ONLY.
-- Exact scheduled-note source SHA-256 c0ac4ba63071ac9f05c04b17f2e3fbd9912536beac5b6bb62033a895303753e7.
-- No raw row content, IDs, function bodies or secrets returned.
-- Read-only proof; any false/missing check stops deployment. No retries on uncertainty.
WITH target AS (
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
), checks AS (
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
)
SELECT item,ok IS TRUE AS ok FROM checks ORDER BY item;
