-- READ ONLY: privilege/metadata booleans and aggregate fingerprints ONLY.
-- Exact scheduled-note source SHA-256 c0ac4ba63071ac9f05c04b17f2e3fbd9912536beac5b6bb62033a895303753e7.
-- No raw row content, IDs, function bodies or secrets returned.
-- Read-only proof; any false/missing check stops deployment. No retries on uncertainty.
WITH checks AS (
SELECT 'migration:namespace_version_unused'::text AS item,coalesce(NOT (to_regnamespace('ne_note_private') IS NOT NULL OR EXISTS (
   SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname IN ('scheduled_note_binding_v1','scheduled_note_time_v1',
     'scheduled_note_create_v1','scheduled_note_list_v1','scheduled_note_get_v1','scheduled_note_edit_v1','scheduled_note_transition_v1'))),false) AS ok
UNION ALL
SELECT 'migration:no_all_tables_publication'::text AS item,coalesce(NOT (EXISTS(SELECT 1 FROM pg_publication WHERE puballtables)),false) AS ok
UNION ALL
SELECT 'migration:membership_identity_authorization'::text AS item,coalesce(NOT (NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.couple_members'::regclass AND relrowsecurity)
 OR (SELECT count(*) FROM pg_attribute WHERE attrelid='public.couple_members'::regclass AND attnum>0
   AND NOT attisdropped AND attname IN ('id','user_id','couple_id') AND atttypid='uuid'::regtype AND attnotnull)<>3
 OR NOT EXISTS(SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
   WHERE c.conrelid='public.couple_members'::regclass AND c.contype='p' AND cardinality(c.conkey)=1 AND a.attname='id')
 OR NOT EXISTS(SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
   WHERE c.conrelid='public.couple_members'::regclass AND c.contype IN ('u','p') AND cardinality(c.conkey)=1 AND a.attname='user_id')
 OR EXISTS(SELECT 1 FROM (VALUES ('authenticated'),('anon')) r(role_name)
   WHERE has_table_privilege(r.role_name,'public.couple_members','INSERT,UPDATE,TRUNCATE,TRIGGER')
     OR has_any_column_privilege(r.role_name,'public.couple_members','INSERT,UPDATE'))
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='couple_members' AND cmd IN ('ALL','INSERT','UPDATE'))
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='couple_members' AND cmd IN ('ALL','DELETE'))<>1
 OR NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='couple_members'
   AND cmd='DELETE' AND roles='{authenticated}'::name[] AND qual='(user_id = auth.uid())' AND with_check IS NULL)),false) AS ok
UNION ALL
SELECT 'migration:membership_generation_and_rpc_contracts'::text AS item,coalesce(NOT (NOT EXISTS(SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum
  WHERE d.adrelid='public.couple_members'::regclass AND a.attname='id'
    AND pg_get_expr(d.adbin,d.adrelid) IN ('gen_random_uuid()','pg_catalog.gen_random_uuid()'))
 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.couple_members'::regclass AND NOT tgisinternal)<>1
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.couple_members'::regclass AND NOT tgisinternal
   AND tgname='couple_members_capacity' AND tgenabled='O' AND tgtype=7
   AND tgfoid=to_regprocedure('public.enforce_couple_capacity()'))
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.enforce_couple_capacity()')
   AND prosecdef AND provolatile='v' AND proconfig=ARRAY['search_path=pg_catalog']
   AND md5(prosrc)='1ffd420a96d7760ff4f1095d67926b04')
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.create_couple_space()')
   AND prosecdef AND provolatile='v' AND proconfig=ARRAY['search_path=pg_catalog']
   AND md5(prosrc)='188a443db3d74028819bdc874440db5e')
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.join_couple_space(text)')
   AND prosecdef AND provolatile='v' AND proconfig=ARRAY['search_path=pg_catalog']
   AND md5(prosrc)='941beee917444ac3a148b13b77050d26')
 OR has_function_privilege('authenticated','public.enforce_couple_capacity()','EXECUTE')
 OR has_function_privilege('anon','public.enforce_couple_capacity()','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.create_couple_space()','EXECUTE')
 OR has_function_privilege('anon','public.create_couple_space()','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.join_couple_space(text)','EXECUTE')
 OR has_function_privilege('anon','public.join_couple_space(text)','EXECUTE')),false) AS ok
UNION ALL
SELECT 'member_table:'||role_name||':'||privilege,
 NOT has_table_privilege(role_name,'public.couple_members',privilege)
FROM (VALUES ('anon'),('authenticated')) r(role_name)
CROSS JOIN (VALUES ('INSERT'),('UPDATE'),('TRUNCATE'),('TRIGGER')) p(privilege)
UNION ALL
SELECT 'member_column:'||role_name||':'||privilege,
 NOT has_any_column_privilege(role_name,'public.couple_members',privilege)
FROM (VALUES ('anon'),('authenticated')) r(role_name)
CROSS JOIN (VALUES ('INSERT'),('UPDATE')) p(privilege)
UNION ALL
 SELECT 'private_namespace_unused' AS item, to_regnamespace('ne_note_private') IS NULL AS ok
 UNION ALL
 SELECT 'versioned_public_api_unused', NOT EXISTS (
   SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname IN ('scheduled_note_binding_v1','scheduled_note_time_v1','scheduled_note_create_v1','scheduled_note_list_v1','scheduled_note_get_v1','scheduled_note_edit_v1','scheduled_note_transition_v1'))
 UNION ALL
 SELECT 'no_all_tables_publication', NOT EXISTS (SELECT 1 FROM pg_publication WHERE puballtables)
 UNION ALL
 SELECT 'member_identity_uuid_columns', (
   SELECT count(*)=3 FROM pg_attribute
   WHERE attrelid='public.couple_members'::regclass AND NOT attisdropped AND attnum>0
    AND attname IN ('id','user_id','couple_id') AND atttypid='uuid'::regtype AND attnotnull)
 UNION ALL
 SELECT 'member_identity_primary_key', EXISTS (
   SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
   WHERE c.conrelid='public.couple_members'::regclass AND c.contype='p' AND cardinality(c.conkey)=1 AND a.attname='id')
 UNION ALL
 SELECT 'unique_member_per_user', EXISTS (
   SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
   WHERE c.conrelid='public.couple_members'::regclass AND c.contype IN ('u','p') AND cardinality(c.conkey)=1 AND a.attname='user_id')
 UNION ALL
 SELECT 'members_rls', (SELECT relrowsecurity FROM pg_class WHERE oid='public.couple_members'::regclass)
 UNION ALL
 SELECT 'members_browser_no_forge', NOT EXISTS (
  SELECT 1 FROM (VALUES ('authenticated'),('anon')) r(role_name)
  WHERE has_table_privilege(r.role_name,'public.couple_members','INSERT,UPDATE,TRUNCATE,TRIGGER')
   OR has_any_column_privilege(r.role_name,'public.couple_members','INSERT,UPDATE'))
 UNION ALL
 SELECT 'members_delete_policy_owner_only', (
  SELECT count(*)=1 FROM pg_policies
  WHERE schemaname='public' AND tablename='couple_members'
    AND cmd IN ('ALL','DELETE') AND roles='{authenticated}'::name[]
    AND qual='(user_id = auth.uid())' AND with_check IS NULL)
  AND NOT EXISTS(SELECT 1 FROM pg_policies
   WHERE schemaname='public' AND tablename='couple_members' AND cmd IN ('ALL','INSERT','UPDATE'))
 UNION ALL
 SELECT 'member_id_random_default', EXISTS(SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum
  WHERE d.adrelid='public.couple_members'::regclass AND a.attname='id' AND pg_get_expr(d.adbin,d.adrelid) IN ('gen_random_uuid()','pg_catalog.gen_random_uuid()'))
 UNION ALL
 SELECT 'member_capacity_trigger', (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.couple_members'::regclass AND NOT tgisinternal)=1
 AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.couple_members'::regclass AND NOT tgisinternal AND tgname='couple_members_capacity'
   AND tgtype=7 AND tgenabled='O' AND tgfoid=to_regprocedure('public.enforce_couple_capacity()'))
 UNION ALL
 SELECT 'member_generation_rpc_contracts', (
  SELECT count(*)=3 FROM (VALUES ('public.enforce_couple_capacity()','1ffd420a96d7760ff4f1095d67926b04',false),
    ('public.create_couple_space()','188a443db3d74028819bdc874440db5e',true),
    ('public.join_couple_space(text)','941beee917444ac3a148b13b77050d26',true)) e(signature,hash,auth_can_execute)
  JOIN pg_proc p ON p.oid=to_regprocedure(e.signature) WHERE p.prosecdef AND p.provolatile='v' AND p.proconfig=ARRAY['search_path=pg_catalog']
    AND md5(p.prosrc)=e.hash AND has_function_privilege('authenticated',p.oid,'EXECUTE')=e.auth_can_execute AND NOT has_function_privilege('anon',p.oid,'EXECUTE'))
 UNION ALL
 SELECT 'service_role_trusted_bypass', COALESCE((SELECT rolbypassrls FROM pg_roles WHERE rolname='service_role'),false)

), fingerprints AS (
SELECT 'notes' AS item,count(*) AS row_count,
 md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY t.id),'')) AS fingerprint FROM public.notes t
UNION ALL
SELECT 'note_attachments' AS item,count(*) AS row_count,
 md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY t.id),'')) AS fingerprint FROM public.note_attachments t
UNION ALL
SELECT 'note_reactions' AS item,count(*) AS row_count,
 md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY t.id),'')) AS fingerprint FROM public.note_reactions t
UNION ALL
SELECT 'note_replies' AS item,count(*) AS row_count,
 md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY t.id),'')) AS fingerprint FROM public.note_replies t
UNION ALL
SELECT 'surprises' AS item,count(*) AS row_count,
 md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY t.id),'')) AS fingerprint FROM public.surprises t
)
SELECT 'guard' AS result_type,item,ok IS TRUE AS ok,NULL::bigint AS row_count,NULL::text AS fingerprint FROM checks
UNION ALL SELECT 'table',item,true,row_count,fingerprint FROM fingerprints
ORDER BY result_type,item;
