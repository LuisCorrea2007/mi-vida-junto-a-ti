-- CANDIDATE ONLY: separate privilege reduction before scheduled notes.
-- Not approved for production. No row DML, no membership mutation.
-- Requires fresh metadata-only preflight proving UPDATE is the only drift.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='20s';
LOCK TABLE public.couple_members IN SHARE ROW EXCLUSIVE MODE;
DO $guard$
BEGIN
 IF to_regnamespace('ne_note_private') IS NOT NULL OR EXISTS (
   SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname IN ('scheduled_note_binding_v1','scheduled_note_time_v1',
     'scheduled_note_create_v1','scheduled_note_list_v1','scheduled_note_get_v1','scheduled_note_edit_v1','scheduled_note_transition_v1')) THEN RAISE EXCEPTION 'scheduled note version already exists; inspect metadata before applying'; END IF;
 IF EXISTS(SELECT 1 FROM pg_publication WHERE puballtables) THEN RAISE EXCEPTION 'all-tables publication incompatible with private scheduled notes'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.couple_members'::regclass AND relrowsecurity)
 OR (SELECT count(*) FROM pg_attribute WHERE attrelid='public.couple_members'::regclass AND attnum>0
   AND NOT attisdropped AND attname IN ('id','user_id','couple_id') AND atttypid='uuid'::regtype AND attnotnull)<>3
 OR NOT EXISTS(SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
   WHERE c.conrelid='public.couple_members'::regclass AND c.contype='p' AND cardinality(c.conkey)=1 AND a.attname='id')
 OR NOT EXISTS(SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
   WHERE c.conrelid='public.couple_members'::regclass AND c.contype IN ('u','p') AND cardinality(c.conkey)=1 AND a.attname='user_id')
 OR EXISTS(SELECT 1 FROM (VALUES ('authenticated'),('anon')) r(role_name)
   WHERE has_table_privilege(r.role_name,'public.couple_members','INSERT,TRUNCATE,TRIGGER')
     OR has_any_column_privilege(r.role_name,'public.couple_members','INSERT'))
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='couple_members' AND cmd IN ('ALL','INSERT','UPDATE'))
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='couple_members' AND cmd IN ('ALL','DELETE'))<>1
 OR NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='couple_members'
   AND cmd='DELETE' AND roles='{authenticated}'::name[] AND qual='(user_id = auth.uid())' AND with_check IS NULL) THEN RAISE EXCEPTION 'unexpected membership identity or authorization metadata'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum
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
 OR has_function_privilege('anon','public.join_couple_space(text)','EXECUTE') THEN RAISE EXCEPTION 'unexpected membership generation or approved RPC metadata'; END IF;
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
END $guard$;
-- Remove only UPDATE table + per-column grants; no other privilege affected.
REVOKE UPDATE ON TABLE public.couple_members FROM PUBLIC,anon,authenticated;
DO $revoke$
DECLARE columns_sql text;
BEGIN
 SELECT string_agg(format('%I',attname),',' ORDER BY attnum) INTO columns_sql
 FROM pg_attribute WHERE attrelid='public.couple_members'::regclass AND attnum>0 AND NOT attisdropped;
 IF columns_sql IS NULL THEN RAISE EXCEPTION 'membership columns absent';END IF;
 EXECUTE format('REVOKE UPDATE (%s) ON TABLE public.couple_members FROM PUBLIC,anon,authenticated',columns_sql);
END $revoke$;
DO $verify$
BEGIN
 IF to_regnamespace('ne_note_private') IS NOT NULL OR EXISTS (
   SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname IN ('scheduled_note_binding_v1','scheduled_note_time_v1',
     'scheduled_note_create_v1','scheduled_note_list_v1','scheduled_note_get_v1','scheduled_note_edit_v1','scheduled_note_transition_v1')) THEN RAISE EXCEPTION 'scheduled note version already exists; inspect metadata before applying'; END IF;
 IF EXISTS(SELECT 1 FROM pg_publication WHERE puballtables) THEN RAISE EXCEPTION 'all-tables publication incompatible with private scheduled notes'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.couple_members'::regclass AND relrowsecurity)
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
   AND cmd='DELETE' AND roles='{authenticated}'::name[] AND qual='(user_id = auth.uid())' AND with_check IS NULL) THEN RAISE EXCEPTION 'unexpected membership identity or authorization metadata'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum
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
 OR has_function_privilege('anon','public.join_couple_space(text)','EXECUTE') THEN RAISE EXCEPTION 'unexpected membership generation or approved RPC metadata'; END IF;
 IF NOT has_table_privilege('authenticated','public.couple_members','SELECT')
 OR NOT has_table_privilege('authenticated','public.couple_members','DELETE')
 OR NOT has_table_privilege('service_role','public.couple_members','SELECT')
 OR NOT has_table_privilege('service_role','public.couple_members','INSERT')
 OR NOT has_table_privilege('service_role','public.couple_members','UPDATE')
 OR NOT has_table_privilege('service_role','public.couple_members','DELETE')
 THEN RAISE EXCEPTION 'membership required grant changed';END IF;
END $verify$;
COMMIT;
