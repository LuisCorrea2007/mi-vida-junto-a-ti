-- READ ONLY: privilege/metadata booleans and aggregate fingerprints ONLY.
-- Exact scheduled-note source SHA-256 c0ac4ba63071ac9f05c04b17f2e3fbd9912536beac5b6bb62033a895303753e7.
-- No raw row content, IDs, function bodies or secrets returned.
-- Read-only proof; any false/missing check stops deployment. No retries on uncertainty.
WITH expected(schema_name,fn_name,body_hash,should_definer) AS (VALUES
 ('ne_note_private','require_actor','f9988f255dc7cf4e8905740d9c8a2b33',false),
 ('ne_note_private','binding','71321a89655ed92899d77dc8c25ea9f8',false),
 ('ne_note_private','exact_link','05839262e1b82f8bb031efcf86ef4609',false),
 ('ne_note_private','assert_locked_link','04f4139389a3eba26c269a79f57289ec',false),
 ('ne_note_private','validate_zone_civil','47d05bbb79fa931a51f407603c61fa15',false),
 ('ne_note_private','validate_instant','518435481f522b8d53892e281f8309be',false),
 ('ne_note_private','validate_text','192199a8b8e83de445283f63c6d464a5',false),
 ('ne_note_private','note_json','9023b22793c1851705695cbc5c81a5cd',false),
 ('public','scheduled_note_binding_v1','0f6dcc22febc6403f9321fd448dcc2f6',true),
 ('public','scheduled_note_time_v1','9dcedc09ca9e08f59015c7a1967aa74f',true),
 ('public','scheduled_note_create_v1','375b83c4b08387a321742970d438838c',true),
 ('public','scheduled_note_list_v1','9800b61991222e7a12444a93b307f55a',true),
 ('public','scheduled_note_get_v1','3836fe8887bf9e10d2d73105c06cbfa0',true),
 ('public','scheduled_note_edit_v1','d7d20522c7cc97bacd529f80d1806408',true),
 ('public','scheduled_note_transition_v1','6ed508531504e74ecfb394550fa1dab9',true)
), checks AS (
 SELECT 'exact_functions_and_acl' AS item,
  (SELECT count(*)=15 FROM expected e
   JOIN pg_namespace n ON n.nspname=e.schema_name
   JOIN pg_proc p ON p.pronamespace=n.oid AND p.proname=e.fn_name
   WHERE md5(p.prosrc)=e.body_hash AND p.prosecdef=e.should_definer AND p.proconfig=ARRAY['search_path=pg_catalog']
    AND has_function_privilege('authenticated',p.oid,'EXECUTE')=e.should_definer
    AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
    AND NOT has_function_privilege('service_role',p.oid,'EXECUTE'))
  AND (SELECT count(*)=15 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
       WHERE n.nspname='ne_note_private' OR (n.nspname='public' AND p.proname LIKE 'scheduled_note_%_v1')) AS ok
 UNION ALL
 SELECT 'private_rls_no_policies', EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('ne_note_private.scheduled_notes_v1') AND relrowsecurity)
  AND NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='ne_note_private')
 UNION ALL
 SELECT 'private_schema_table_no_browser_or_service_grants', NOT EXISTS (
  SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) r(role_name)
  WHERE has_schema_privilege(r.role_name,'ne_note_private','USAGE,CREATE')
    OR has_table_privilege(r.role_name,'ne_note_private.scheduled_notes_v1','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege(r.role_name,'ne_note_private.scheduled_notes_v1','SELECT,INSERT,UPDATE,REFERENCES'))
 UNION ALL
 SELECT 'no_private_publication', NOT EXISTS(SELECT 1 FROM pg_publication_tables WHERE schemaname='ne_note_private')
    AND NOT EXISTS (SELECT 1 FROM pg_publication WHERE puballtables)
 UNION ALL
 SELECT 'scoped_request_identity', EXISTS(SELECT 1 FROM pg_constraint c
   WHERE c.conrelid=to_regclass('ne_note_private.scheduled_notes_v1') AND c.contype='u'
   AND pg_get_constraintdef(c.oid)='UNIQUE (owner_id, request_id)')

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
