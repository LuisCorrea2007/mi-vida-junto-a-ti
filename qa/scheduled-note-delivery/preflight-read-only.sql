-- No content reads. Future deployment preflight proposal, not executed.
WITH checks AS (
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
 SELECT 'service_role_trusted_bypass', COALESCE((SELECT rolbypassrls FROM pg_roles WHERE rolname='service_role'),false)
)
SELECT item,ok IS TRUE AS ok FROM checks ORDER BY item;
