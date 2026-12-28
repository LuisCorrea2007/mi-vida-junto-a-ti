-- Capsule capability hardening v1. Compatible with existing direct
-- PATCH {opened_at: ...} WHERE id AND opened_at IS NULL RETURNING id.
-- Leave read/seal semantics and every historical row unchanged.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
LOCK TABLE public.time_capsules IN ACCESS EXCLUSIVE MODE;
DO $guard$
DECLARE
 target oid := 'public.time_capsules'::regclass;
 actor oid := 'authenticated'::regrole;
 helper oid := 'public.same_space(uuid)'::regprocedure;
 space_helper oid := 'public.my_couple_id()'::regprocedure;
 ins text; uq text; uc text; legacy boolean; hardened boolean;
BEGIN
 IF NOT EXISTS(SELECT FROM pg_class WHERE oid=target AND relkind='r' AND relrowsecurity)
 OR (SELECT array_agg(attname::text ORDER BY attname) FROM pg_attribute WHERE attrelid=target AND attnum>0 AND NOT attisdropped)
 <> ARRAY['content','created_at','file_path','file_type','id','open_at','opened_at','title','updated_at','user_id']
 THEN RAISE EXCEPTION 'capsule table/columns drift'; END IF;
 IF NOT EXISTS(SELECT FROM pg_attribute WHERE attrelid=target AND attname='open_at' AND atttypid='timestamptz'::regtype AND attnotnull)
 OR NOT EXISTS(SELECT FROM pg_attribute WHERE attrelid=target AND attname='opened_at' AND atttypid='timestamptz'::regtype AND NOT attnotnull)
 THEN RAISE EXCEPTION 'capsule timestamp shape drift'; END IF;
 -- Same exact hardened helpers pinned in reviewed milestone/notification patches.
 IF NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=helper AND p.prosecdef AND p.provolatile='s'
 AND p.prorettype='boolean'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog']
 AND regexp_replace(lower(p.prosrc),'\s','','g')='select_user=auth.uid()orexists(select1frompublic.couple_membersotherwhereother.user_id=_userandother.couple_id=public.my_couple_id());')
 OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=space_helper AND p.prosecdef AND p.provolatile='s'
 AND p.prorettype='uuid'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog']
 AND regexp_replace(lower(p.prosrc),'\s','','g')='selectm.couple_idfrompublic.couple_membersmwherem.user_id=auth.uid()and(selectcount(*)frompublic.couple_membersxwherex.couple_id=m.couple_id)<=2limit1;')
 OR NOT has_function_privilege('authenticated',helper,'EXECUTE') OR has_function_privilege('anon',helper,'EXECUTE')
 OR NOT has_function_privilege('authenticated',space_helper,'EXECUTE') OR has_function_privilege('anon',space_helper,'EXECUTE')
 THEN RAISE EXCEPTION 'review membership helpers before migration'; END IF;
 IF (SELECT count(*) FROM pg_policy WHERE polrelid=target)<>4 OR EXISTS(
 SELECT FROM pg_policy WHERE polrelid=target AND (polroles<>ARRAY[actor]::oid[] OR NOT polpermissive))
 THEN RAISE EXCEPTION 'unexpected capsule policies or roles'; END IF;
 IF NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=target AND polname='capsules_select' AND polcmd='r' AND polwithcheck IS NULL
 AND regexp_replace(replace(lower(pg_get_expr(polqual,target)),'public.',''),'\s','','g')='((user_id=auth.uid())or(same_space(user_id)and(open_at<=now())))')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=target AND polname='capsules_delete' AND polcmd='d' AND polwithcheck IS NULL
 AND regexp_replace(lower(pg_get_expr(polqual,target)),'\s','','g')='(user_id=auth.uid())')
 THEN RAISE EXCEPTION 'capsule retained read/delete policy drift'; END IF;
 SELECT regexp_replace(replace(lower(pg_get_expr(polwithcheck,target)),'public.',''),'\s','','g') INTO ins
 FROM pg_policy WHERE polrelid=target AND polname='capsules_insert' AND polcmd='a' AND polqual IS NULL;
 SELECT regexp_replace(replace(lower(pg_get_expr(polqual,target)),'public.',''),'\s','','g'),
 regexp_replace(replace(lower(pg_get_expr(polwithcheck,target)),'public.',''),'\s','','g') INTO uq,uc
 FROM pg_policy WHERE polrelid=target AND polname='capsules_update' AND polcmd='w';
 legacy := ins='(user_id=auth.uid())' AND uq='((user_id=auth.uid())orsame_space(user_id))' AND uc=uq;
 hardened := ins='((user_id=auth.uid())and(open_at>statement_timestamp())and(opened_atisnull))'
 AND uq='(((user_id=auth.uid())orsame_space(user_id))and(open_at<=statement_timestamp())and(opened_atisnull))'
 AND uc='(((user_id=auth.uid())orsame_space(user_id))and(open_at<=statement_timestamp())and(opened_atisnotnull))';
 IF NOT (coalesce(legacy,false) OR coalesce(hardened,false)) THEN RAISE EXCEPTION 'capsule insert/update policy drift'; END IF;
 IF NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid=target AND tgname='time_capsules_updated'
 AND NOT tgisinternal AND tgenabled='O' AND tgtype=19 AND tgfoid='public.update_updated_at_column()'::regprocedure)
 THEN RAISE EXCEPTION 'capsule existing timestamp trigger drift'; END IF;
 IF legacy AND ((SELECT count(*) FROM pg_trigger WHERE tgrelid=target AND NOT tgisinternal)<>1
 OR to_regprocedure('public.ne_capsule_open_guard_v1()') IS NOT NULL)
 THEN RAISE EXCEPTION 'unexpected capsule trigger/function'; END IF;
 IF hardened AND ((SELECT count(*) FROM pg_trigger WHERE tgrelid=target AND NOT tgisinternal)<>2
 OR NOT EXISTS(SELECT FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
 WHERE t.tgrelid=target AND t.tgname='zz_ne_capsule_open_guard_v1' AND t.tgenabled='O' AND t.tgtype=19
 AND p.oid=to_regprocedure('public.ne_capsule_open_guard_v1()') AND NOT p.prosecdef
 AND p.proconfig=ARRAY['search_path=pg_catalog'] AND md5(p.prosrc)='cb2b10dbbf5a07925ebde59f10a06743'))
 THEN RAISE EXCEPTION 'hardened capsule guard drift'; END IF;
 IF NOT has_table_privilege('service_role',target,'UPDATE') OR NOT has_table_privilege('authenticated',target,'SELECT')
 OR NOT has_table_privilege('authenticated',target,'INSERT') OR NOT has_table_privilege('authenticated',target,'DELETE')
 THEN RAISE EXCEPTION 'capsule retained grants drift'; END IF;
 IF legacy AND NOT has_table_privilege('authenticated',target,'UPDATE') THEN RAISE EXCEPTION 'legacy capsule grant drift'; END IF;
 IF hardened AND (has_table_privilege('authenticated',target,'UPDATE') OR NOT has_column_privilege('authenticated',target,'opened_at','UPDATE')
 OR EXISTS(SELECT FROM pg_attribute WHERE attrelid=target AND attnum>0 AND NOT attisdropped AND attname<>'opened_at'
 AND has_column_privilege('authenticated',target,attname::text,'UPDATE'))
 OR EXISTS(SELECT FROM pg_attribute WHERE attrelid=target AND attnum>0 AND NOT attisdropped AND has_column_privilege('anon',target,attname::text,'UPDATE')))
 THEN RAISE EXCEPTION 'hardened capsule column grant drift'; END IF;
END;
$guard$;

-- Existing browser INSERT and open button syntax remains compatible. Server
-- never trusts client-supplied dates for actual opening; legacy records are untouched.
ALTER POLICY capsules_insert ON public.time_capsules TO authenticated
 WITH CHECK (user_id=auth.uid() AND open_at>statement_timestamp() AND opened_at IS NULL);
ALTER POLICY capsules_update ON public.time_capsules TO authenticated
 USING ((user_id=auth.uid() OR public.same_space(user_id)) AND open_at<=statement_timestamp() AND opened_at IS NULL)
 WITH CHECK ((user_id=auth.uid() OR public.same_space(user_id)) AND open_at<=statement_timestamp() AND opened_at IS NOT NULL);

CREATE OR REPLACE FUNCTION public.ne_capsule_open_guard_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $body$
BEGIN
 -- Preserve the existing trusted service-role/table-owner administration path.
 IF current_user='service_role' OR current_user=pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid=TG_RELID)) THEN
   RETURN NEW;
 END IF;
 IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
 OR NEW.title IS DISTINCT FROM OLD.title OR NEW.content IS DISTINCT FROM OLD.content
 OR NEW.file_path IS DISTINCT FROM OLD.file_path OR NEW.file_type IS DISTINCT FROM OLD.file_type
 OR NEW.open_at IS DISTINCT FROM OLD.open_at OR NEW.created_at IS DISTINCT FROM OLD.created_at
 THEN RAISE EXCEPTION 'capsule_fields_immutable' USING ERRCODE='42501'; END IF;
 IF OLD.opened_at IS NOT NULL OR NEW.opened_at IS NULL OR OLD.open_at>statement_timestamp()
 THEN RAISE EXCEPTION 'capsule_not_openable' USING ERRCODE='42501'; END IF;
 NEW.opened_at:=statement_timestamp();
 RETURN NEW;
END;
$body$;
-- PostgreSQL same-kind triggers run by name. This final guard runs AFTER
-- time_capsules_updated, whose existing body is not pinned in the catalog
-- evidence. Permit only updated_at as a generated column; reject all other
-- immutable changes and set opened_at from server here. Exact trigger count
-- and identities are checked above; no later trigger is permitted.
REVOKE ALL ON FUNCTION public.ne_capsule_open_guard_v1() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS zz_ne_capsule_open_guard_v1 ON public.time_capsules;
CREATE TRIGGER zz_ne_capsule_open_guard_v1 BEFORE UPDATE ON public.time_capsules
 FOR EACH ROW EXECUTE FUNCTION public.ne_capsule_open_guard_v1();
REVOKE UPDATE ON TABLE public.time_capsules FROM PUBLIC,anon,authenticated;
GRANT UPDATE (opened_at) ON TABLE public.time_capsules TO authenticated;

DO $verify$
DECLARE target oid:='public.time_capsules'::regclass; actor oid:='authenticated'::regrole;
BEGIN
 IF has_table_privilege('authenticated',target,'UPDATE') OR NOT has_column_privilege('authenticated',target,'opened_at','UPDATE')
 OR EXISTS(SELECT FROM pg_attribute WHERE attrelid=target AND attnum>0 AND NOT attisdropped AND attname<>'opened_at'
 AND has_column_privilege('authenticated',target,attname::text,'UPDATE'))
 OR EXISTS(SELECT FROM pg_attribute WHERE attrelid=target AND attnum>0 AND NOT attisdropped
 AND has_column_privilege('anon',target,attname::text,'UPDATE'))
 OR NOT has_table_privilege('service_role',target,'UPDATE')
 THEN RAISE EXCEPTION 'capsule column permission postcondition failed'; END IF;
 IF NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=target AND polname='capsules_update' AND polcmd='w'
 AND polroles=ARRAY[actor]::oid[]
 AND regexp_replace(replace(lower(pg_get_expr(polqual,target)),'public.',''),'\s','','g')='(((user_id=auth.uid())orsame_space(user_id))and(open_at<=statement_timestamp())and(opened_atisnull))'
 AND regexp_replace(replace(lower(pg_get_expr(polwithcheck,target)),'public.',''),'\s','','g')='(((user_id=auth.uid())orsame_space(user_id))and(open_at<=statement_timestamp())and(opened_atisnotnull))')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=target AND polname='capsules_insert' AND polcmd='a'
 AND polroles=ARRAY[actor]::oid[] AND polqual IS NULL
 AND regexp_replace(lower(pg_get_expr(polwithcheck,target)),'\s','','g')='((user_id=auth.uid())and(open_at>statement_timestamp())and(opened_atisnull))')
 OR NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid=target AND tgname='zz_ne_capsule_open_guard_v1' AND tgenabled='O' AND tgtype=19)
 THEN RAISE EXCEPTION 'capsule policy/trigger postcondition failed'; END IF;
END;
$verify$;
COMMIT;
