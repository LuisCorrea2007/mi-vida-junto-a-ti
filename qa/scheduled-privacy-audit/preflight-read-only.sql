-- Read-only, metadata and server-side aggregates ONLY. No raw app rows.
-- Same query before/after deployment; post-state intentionally fails legacy
-- preconditions but row counts and fingerprints should be identical.
WITH role_ids AS (
 SELECT 'authenticated'::regrole::oid AS authrole,'anon'::regrole::oid AS anonrole
), objects AS (
 SELECT n.nspname,c.relname,c.oid,c.relkind,c.relrowsecurity,c.relowner,c.relacl
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN ('time_capsules','notes','note_replies','note_reactions','note_attachments')
), policies AS (
 SELECT o.relname,p.polname,p.polcmd,p.polpermissive,p.polroles,
 regexp_replace(replace(lower(pg_get_expr(p.polqual,o.oid)),'public.',''),'\s','','g') AS qual,
 regexp_replace(replace(lower(pg_get_expr(p.polwithcheck,o.oid)),'public.',''),'\s','','g') AS chk
 FROM objects o JOIN pg_policy p ON p.polrelid=o.oid
), policy_sets AS (
 SELECT relname,count(*) AS total,bool_and(polpermissive AND polroles=ARRAY[(SELECT authrole FROM role_ids)]::oid[]) AS auth_only,
 jsonb_object_agg(polname,jsonb_build_object('cmd',polcmd,'qual',qual,'check',chk)) AS p
 FROM policies GROUP BY relname
), helper_checks AS (
 SELECT
 EXISTS(SELECT FROM pg_proc p WHERE p.oid=to_regprocedure('public.same_space(uuid)') AND p.prosecdef AND p.provolatile='s' AND p.prorettype='boolean'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog'] AND regexp_replace(lower(p.prosrc),'\s','','g')='select_user=auth.uid()orexists(select1frompublic.couple_membersotherwhereother.user_id=_userandother.couple_id=public.my_couple_id());') AS same_space_body_ok,
 EXISTS(SELECT FROM pg_proc p WHERE p.oid=to_regprocedure('public.my_couple_id()') AND p.prosecdef AND p.provolatile='s' AND p.prorettype='uuid'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog'] AND regexp_replace(lower(p.prosrc),'\s','','g')='selectm.couple_idfrompublic.couple_membersmwherem.user_id=auth.uid()and(selectcount(*)frompublic.couple_membersxwherex.couple_id=m.couple_id)<=2limit1;') AS my_couple_body_ok,
 has_function_privilege('authenticated',to_regprocedure('public.same_space(uuid)'),'EXECUTE') AND NOT has_function_privilege('anon',to_regprocedure('public.same_space(uuid)'),'EXECUTE')
 AND has_function_privilege('authenticated',to_regprocedure('public.my_couple_id()'),'EXECUTE') AND NOT has_function_privilege('anon',to_regprocedure('public.my_couple_id()'),'EXECUTE') AS helper_grants_ok
), capsule AS (
 SELECT
 o.relkind='r' AND o.relrowsecurity AND (SELECT array_agg(attname::text ORDER BY attname) FROM pg_attribute WHERE attrelid=o.oid AND attnum>0 AND NOT attisdropped)=ARRAY['content','created_at','file_path','file_type','id','open_at','opened_at','title','updated_at','user_id']
 AND EXISTS(SELECT FROM pg_attribute WHERE attrelid=o.oid AND attname='open_at' AND atttypid='timestamptz'::regtype AND attnotnull)
 AND EXISTS(SELECT FROM pg_attribute WHERE attrelid=o.oid AND attname='opened_at' AND atttypid='timestamptz'::regtype AND NOT attnotnull) AS schema_ok,
 s.total=4 AND s.auth_only AND s.p=jsonb_build_object(
 'capsules_select',jsonb_build_object('cmd','r','qual','((user_id=auth.uid())or(same_space(user_id)and(open_at<=now())))','check',NULL),
 'capsules_delete',jsonb_build_object('cmd','d','qual','(user_id=auth.uid())','check',NULL),
 'capsules_insert',jsonb_build_object('cmd','a','qual',NULL,'check','(user_id=auth.uid())'),
 'capsules_update',jsonb_build_object('cmd','w','qual','((user_id=auth.uid())orsame_space(user_id))','check','((user_id=auth.uid())orsame_space(user_id))')) AS legacy_policies_ok,
 (SELECT count(*) FROM pg_trigger WHERE tgrelid=o.oid AND NOT tgisinternal)=1
 AND EXISTS(SELECT FROM pg_trigger WHERE tgrelid=o.oid AND tgname='time_capsules_updated' AND NOT tgisinternal AND tgenabled='O' AND tgtype=19 AND tgfoid=to_regprocedure('public.update_updated_at_column()'))
 AND to_regprocedure('public.ne_capsule_open_guard_v1()') IS NULL AS legacy_triggers_ok,
 has_table_privilege('service_role',o.oid,'UPDATE') AND has_table_privilege('authenticated',o.oid,'SELECT') AND has_table_privilege('authenticated',o.oid,'INSERT') AND has_table_privilege('authenticated',o.oid,'DELETE') AND has_table_privilege('authenticated',o.oid,'UPDATE')
 AND NOT EXISTS(SELECT FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) acl WHERE a.attrelid=o.oid AND a.attnum>0 AND NOT a.attisdropped AND acl.privilege_type='UPDATE'
   AND CASE WHEN acl.grantee=0 THEN true ELSE pg_has_role('authenticated',acl.grantee,'USAGE') OR pg_has_role('anon',acl.grantee,'USAGE') END)
 AND NOT EXISTS(SELECT FROM aclexplode(coalesce(o.relacl,acldefault('r',o.relowner))) acl WHERE acl.privilege_type='UPDATE'
   AND acl.grantee NOT IN (0,(SELECT authrole FROM role_ids),(SELECT anonrole FROM role_ids))
   AND (pg_has_role('authenticated',acl.grantee,'USAGE') OR pg_has_role('anon',acl.grantee,'USAGE'))) AS legacy_grants_ok,
 s.p AS normalized_policies
 FROM objects o JOIN policy_sets s USING(relname) WHERE o.relname='time_capsules'
), note_parent AS (
 SELECT o.relkind='r' AND o.relrowsecurity AND has_table_privilege('authenticated',o.oid,'SELECT') AS schema_ok,
 s.total=4 AND s.auth_only AND s.p=jsonb_build_object(
 'notes_select',jsonb_build_object('cmd','r','qual','same_space(user_id)','check',NULL),
 'notes_insert',jsonb_build_object('cmd','a','qual',NULL,'check','(auth.uid()=user_id)'),
 'notes_update',jsonb_build_object('cmd','w','qual','(auth.uid()=user_id)','check','(auth.uid()=user_id)'),
 'notes_delete',jsonb_build_object('cmd','d','qual','(auth.uid()=user_id)','check',NULL)) AS legacy_policies_ok,
 s.p AS normalized_policies
 FROM objects o JOIN policy_sets s USING(relname) WHERE o.relname='notes'
), children AS (
 SELECT o.relname,
 o.relkind='r' AND o.relrowsecurity
 AND (SELECT count(*) FROM pg_attribute WHERE attrelid=o.oid AND attname IN ('note_id','user_id') AND atttypid='uuid'::regtype AND attnotnull)=2
 AND EXISTS(SELECT FROM pg_constraint c WHERE c.conrelid=o.oid AND c.confrelid='public.notes'::regclass AND c.contype='f' AND c.convalidated AND c.confdeltype='c'
 AND c.conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=o.oid AND attname='note_id')]::smallint[]
 AND c.confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.notes'::regclass AND attname='id')]::smallint[]) AS schema_ok,
 s.total=3 AND s.auth_only AND s.p=jsonb_build_object(
 replace(o.relname,'note_','')||'_select',jsonb_build_object('cmd','r','qual','same_space(user_id)','check',NULL),
 replace(o.relname,'note_','')||'_insert',jsonb_build_object('cmd','a','qual',NULL,'check','(auth.uid()=user_id)'),
 replace(o.relname,'note_','')||'_delete',jsonb_build_object('cmd','d','qual','(auth.uid()=user_id)','check',NULL)) AS legacy_policies_ok,
 has_table_privilege('authenticated',o.oid,'SELECT') AND has_table_privilege('authenticated',o.oid,'INSERT') AND has_table_privilege('authenticated',o.oid,'DELETE') AS legacy_grants_ok,s.p AS normalized_policies
 FROM objects o JOIN policy_sets s USING(relname) WHERE o.relname IN ('note_attachments','note_replies','note_reactions')
), fingerprints AS (
 SELECT 'time_capsules' AS relname,count(*) AS row_count,md5(coalesce(string_agg(md5(row_to_json(t)::text),'|' ORDER BY id),'')) AS fingerprint FROM public.time_capsules t
 UNION ALL SELECT 'note_attachments',count(*),md5(coalesce(string_agg(md5(row_to_json(t)::text),'|' ORDER BY id),'')) FROM public.note_attachments t
 UNION ALL SELECT 'note_reactions',count(*),md5(coalesce(string_agg(md5(row_to_json(t)::text),'|' ORDER BY id),'')) FROM public.note_reactions t
 UNION ALL SELECT 'note_replies',count(*),md5(coalesce(string_agg(md5(row_to_json(t)::text),'|' ORDER BY id),'')) FROM public.note_replies t
), results AS (
 SELECT 'helpers' AS target,same_space_body_ok AND my_couple_body_ok AND helper_grants_ok AS legacy_preflight_ok,
 NULL::bigint AS row_count,NULL::text AS fingerprint,
 jsonb_build_object('same_space_body_ok',same_space_body_ok,'my_couple_body_ok',my_couple_body_ok,'helper_grants_ok',helper_grants_ok,'service_role_bypassrls',(SELECT rolbypassrls FROM pg_roles WHERE rolname='service_role')) AS metadata FROM helper_checks
 UNION ALL SELECT 'notes_parent',schema_ok AND legacy_policies_ok,NULL,NULL,jsonb_build_object('schema_ok',schema_ok,'legacy_policies_ok',legacy_policies_ok,'policies',normalized_policies) FROM note_parent
 UNION ALL SELECT 'time_capsules',schema_ok AND legacy_policies_ok AND legacy_triggers_ok AND legacy_grants_ok,f.row_count,f.fingerprint,
 jsonb_build_object('schema_ok',schema_ok,'legacy_policies_ok',legacy_policies_ok,'legacy_triggers_ok',legacy_triggers_ok,'legacy_grants_ok',legacy_grants_ok,'policies',normalized_policies) FROM capsule CROSS JOIN (SELECT * FROM fingerprints WHERE relname='time_capsules') f
 UNION ALL SELECT c.relname,c.schema_ok AND c.legacy_policies_ok AND c.legacy_grants_ok,f.row_count,f.fingerprint,
 jsonb_build_object('schema_ok',c.schema_ok,'legacy_policies_ok',c.legacy_policies_ok,'legacy_grants_ok',c.legacy_grants_ok,'policies',c.normalized_policies) FROM children c JOIN fingerprints f USING(relname)
)
SELECT target,legacy_preflight_ok,row_count,fingerprint,metadata FROM results ORDER BY target;
