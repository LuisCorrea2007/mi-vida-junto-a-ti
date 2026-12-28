-- Additive ritual completion scope. All historical rows retained exactly.
-- Preflight against known legacy table/constraints/policies; no destructive
-- repair on unexpected state. Activate with new client after synthetic QA.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.couples,public.couple_members,public.couple_rituals,public.ritual_completions IN SHARE ROW EXCLUSIVE MODE;
DO $guard$
DECLARE
 ritual oid:='public.couple_rituals'::regclass;
 mark oid:='public.ritual_completions'::regclass;
 authrole oid:='authenticated'::regrole;
 helper oid:='public.same_space(uuid)'::regprocedure;
 cid_helper oid:='public.my_couple_id()'::regprocedure;
 members oid:='public.couple_members'::regclass;
 spaces oid:='public.couples'::regclass;
 capacity oid:='public.enforce_couple_capacity()'::regprocedure;
BEGIN
 IF (SELECT count(*) FROM pg_class WHERE oid IN(ritual,mark) AND relkind='r' AND relrowsecurity)<>2 THEN RAISE EXCEPTION 'Ritual RLS mismatch'; END IF;
 IF (SELECT count(*) FROM pg_attribute WHERE attrelid=ritual AND attnum>0 AND NOT attisdropped
  AND ((attname IN('id','user_id') AND atttypid='uuid'::regtype AND attnotnull)
   OR (attname='cadence' AND atttypid='text'::regtype AND attnotnull)))<>3
 OR (SELECT count(*) FROM pg_attribute WHERE attrelid=mark AND attnum>0 AND NOT attisdropped
  AND ((attname IN('id','ritual_id','user_id') AND atttypid='uuid'::regtype AND attnotnull)
   OR (attname='period' AND atttypid='date'::regtype AND attnotnull)))<>4
 THEN RAISE EXCEPTION 'Ritual identity/period columns mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=ritual AND contype='p' AND convalidated AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=ritual AND attname='id')]::smallint[])
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=mark AND contype='p' AND convalidated AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=mark AND attname='id')]::smallint[])
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=mark AND contype='u' AND convalidated AND NOT condeferrable
  AND conname='ritual_completions_ritual_id_user_id_period_key'
  AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=mark AND attname='ritual_id'),
                   (SELECT attnum FROM pg_attribute WHERE attrelid=mark AND attname='user_id'),
                   (SELECT attnum FROM pg_attribute WHERE attrelid=mark AND attname='period')]::smallint[])
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=mark AND contype='f' AND convalidated AND confrelid=ritual AND confdeltype='c'
  AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=mark AND attname='ritual_id')]::smallint[]
  AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=ritual AND attname='id')]::smallint[])
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=ritual AND contype='c' AND convalidated AND conname='couple_rituals_cadence_check'
  AND regexp_replace(replace(lower(pg_get_constraintdef(oid)),'::text',''),'\s','','g')='check((cadence=any(array[''daily'',''weekly''])))')
 THEN RAISE EXCEPTION 'Ritual constraints mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM public.ritual_completions GROUP BY ritual_id,user_id,period HAVING count(*)>1) THEN
  RAISE EXCEPTION 'Duplicate ritual marks; review, no automatic cleanup'; END IF;
 -- Existing RLS shape (roles, commands, policy slots and expected helpers).
 IF (SELECT count(*) FROM pg_policy WHERE polrelid=mark)<>3
 OR EXISTS(SELECT FROM pg_policy WHERE polrelid=mark AND (polroles<>ARRAY[authrole]::oid[] OR NOT polpermissive))
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=mark AND polname='ritual_checks_read' AND polcmd='r' AND polwithcheck IS NULL
  AND regexp_replace(replace(lower(pg_get_expr(polqual,mark)),'public.',''),'\s','','g')=
   '(exists(select1fromcouple_ritualsrwhere((r.id=ritual_completions.ritual_id)and((r.user_id=auth.uid())orsame_space(r.user_id)))))')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=mark AND polname='ritual_checks_insert' AND polcmd='a' AND polqual IS NULL
  AND regexp_replace(replace(lower(pg_get_expr(polwithcheck,mark)),'public.',''),'\s','','g')=
   '((user_id=auth.uid())and(exists(select1fromcouple_ritualsrwhere((r.id=ritual_completions.ritual_id)and((r.user_id=auth.uid())orsame_space(r.user_id))))))')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=mark AND polname='ritual_checks_delete' AND polcmd='d' AND polwithcheck IS NULL AND pg_get_expr(polqual,mark)='(user_id = auth.uid())')
 THEN RAISE EXCEPTION 'Existing ritual completion policy changed; review'; END IF;
 IF (SELECT count(*) FROM pg_policy WHERE polrelid=ritual)<>4
 OR EXISTS(SELECT FROM pg_policy WHERE polrelid=ritual AND (polroles<>ARRAY[authrole]::oid[] OR NOT polpermissive))
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=ritual AND polname='rituals_read' AND polcmd='r' AND polwithcheck IS NULL
  AND replace(pg_get_expr(polqual,ritual),'public.','')='((auth.uid() = user_id) OR same_space(user_id))')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=ritual AND polname='rituals_insert' AND polcmd='a' AND polqual IS NULL AND pg_get_expr(polwithcheck,ritual)='(auth.uid() = user_id)')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=ritual AND polname='rituals_update' AND polcmd='w' AND pg_get_expr(polqual,ritual)='(auth.uid() = user_id)' AND pg_get_expr(polwithcheck,ritual)='(auth.uid() = user_id)')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=ritual AND polname='rituals_delete' AND polcmd='d' AND polwithcheck IS NULL AND pg_get_expr(polqual,ritual)='(auth.uid() = user_id)')
 THEN RAISE EXCEPTION 'Existing ritual ownership policy changed; review';END IF;
 -- Pin verified membership helpers to authorized hardened definitions.
 IF NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=helper AND p.prosecdef AND p.provolatile='s' AND p.prorettype='boolean'::regtype
  AND p.proconfig=ARRAY['search_path=pg_catalog'] AND regexp_replace(lower(p.prosrc),'\s','','g')=
    'select_user=auth.uid()orexists(select1frompublic.couple_membersotherwhereother.user_id=_userandother.couple_id=public.my_couple_id());')
 OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=cid_helper AND p.prosecdef AND p.provolatile='s' AND p.prorettype='uuid'::regtype
  AND p.proconfig=ARRAY['search_path=pg_catalog'] AND regexp_replace(lower(p.prosrc),'\s','','g')=
    'selectm.couple_idfrompublic.couple_membersmwherem.user_id=auth.uid()and(selectcount(*)frompublic.couple_membersxwherex.couple_id=m.couple_id)<=2limit1;')
 OR NOT has_function_privilege('authenticated',helper,'EXECUTE') OR has_function_privilege('anon',helper,'EXECUTE')
 OR NOT has_function_privilege('authenticated',cid_helper,'EXECUTE') OR has_function_privilege('anon',cid_helper,'EXECUTE')
 THEN RAISE EXCEPTION 'Membership helper mismatch';END IF;
 -- Membership row locks require one physical membership per user, an
 -- enabled capacity trigger taking the parent lock, and no browser path
 -- that bypasses these locks (UPDATE is granted in legacy prod but denied
 -- by exact RLS). Do not mutate these shared infrastructure tables.
 IF (SELECT count(*) FROM pg_class WHERE oid IN(members,spaces) AND relkind='r' AND relrowsecurity)<>2
 OR (SELECT count(*) FROM pg_attribute WHERE attrelid=members AND attname IN('user_id','couple_id')
  AND attnum>0 AND NOT attisdropped AND atttypid='uuid'::regtype AND attnotnull)<>2
 OR NOT EXISTS(SELECT 1 FROM pg_constraint c JOIN pg_index i ON i.indexrelid=c.conindid
  WHERE c.conrelid=members AND c.contype='u' AND c.convalidated AND NOT c.condeferrable
   AND c.conname='couple_members_user_id_key' AND i.indisunique AND i.indisvalid AND i.indisready
   AND c.conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=members AND attname='user_id')]::smallint[])
 OR NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid=members AND tgname='couple_members_capacity'
  AND tgfoid=capacity AND tgtype=7 AND tgenabled='O' AND NOT tgisinternal AND tgnargs=0 AND tgqual IS NULL)
 OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=capacity AND p.prosecdef AND p.provolatile='v'
  AND p.prorettype='trigger'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog']
  AND regexp_replace(lower(p.prosrc),'\s','','g')=
    'beginperform1frompublic.coupleswhereid=new.couple_idforupdate;ifnotfoundor(selectcount(*)frompublic.couple_memberswherecouple_id=new.couple_id)>=2thenraiseexception''space_unavailable''usingerrcode=''23514'';endif;returnnew;end')
 OR has_function_privilege('authenticated',capacity,'EXECUTE') OR has_function_privilege('anon',capacity,'EXECUTE')
 THEN RAISE EXCEPTION 'Membership uniqueness/capacity mismatch'; END IF;
 IF (SELECT count(*) FROM pg_policy WHERE polrelid=members)<>2
 OR (SELECT count(*) FROM pg_policy WHERE polrelid=spaces)<>1
 OR EXISTS(SELECT FROM pg_policy WHERE polrelid IN(members,spaces) AND (polroles<>ARRAY[authrole]::oid[] OR NOT polpermissive))
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=members AND polname='couple_members_select' AND polcmd='r'
   AND polwithcheck IS NULL AND replace(pg_get_expr(polqual,members),'public.','')='((user_id = auth.uid()) OR (couple_id = my_couple_id()))')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=members AND polname='couple_members_delete' AND polcmd='d'
   AND polwithcheck IS NULL AND pg_get_expr(polqual,members)='(user_id = auth.uid())')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=spaces AND polname='couples_select' AND polcmd='r'
   AND polwithcheck IS NULL AND replace(pg_get_expr(polqual,spaces),'public.','')='(id = my_couple_id())')
 OR EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated']) role_name
   WHERE has_any_column_privilege(role_name,members,'INSERT')
    OR has_table_privilege(role_name,members,'TRUNCATE') OR has_table_privilege(role_name,members,'TRIGGER')
    OR has_any_column_privilege(role_name,spaces,'INSERT') OR has_any_column_privilege(role_name,spaces,'UPDATE')
    OR has_table_privilege(role_name,spaces,'DELETE') OR has_table_privilege(role_name,spaces,'TRUNCATE')
    OR has_table_privilege(role_name,spaces,'TRIGGER'))
 OR NOT has_table_privilege('authenticated',members,'SELECT')
 OR NOT has_table_privilege('authenticated',members,'DELETE')
 OR NOT has_table_privilege('service_role',members,'INSERT')
 THEN RAISE EXCEPTION 'Membership browser ACL/policy mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) g
  WHERE a.attrelid=mark AND a.attnum>0 AND NOT a.attisdropped
   AND g.grantee IN(0::oid,'anon'::regrole::oid,authrole)) THEN
  RAISE EXCEPTION 'Unexpected browser column privileges; review';END IF;
 IF NOT has_table_privilege('service_role',mark,'SELECT') OR NOT has_table_privilege('service_role',mark,'INSERT') OR NOT has_table_privilege('service_role',mark,'DELETE') THEN
  RAISE EXCEPTION 'Service role ACL mismatch'; END IF;
END;
$guard$;
-- Old partner marks remain stored, but the current actor or current partner
-- must also be authorized. Keep old permissive ritual-owner policy intact.
CREATE POLICY ne_ritual_marks_current_actor ON public.ritual_completions AS RESTRICTIVE
 FOR SELECT TO authenticated USING (public.same_space(user_id));
-- Browser mark writes must go through exact-scope explicit-set RPC. Service
-- role is untouched; historical rows are never rewritten.
REVOKE ALL ON public.ritual_completions FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.ritual_completions TO authenticated;
CREATE FUNCTION public.ne_set_ritual_completion_v1(
 _ritual uuid,_owner uuid,_actor uuid,_couple uuid,_partner uuid,_cadence text,_period date,_done boolean
) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $body$
DECLARE
 me uuid:=auth.uid(); actual_couple uuid; member_count integer; actual_partner uuid;
 r public.couple_rituals; utc_today date:=(pg_catalog.clock_timestamp() AT TIME ZONE 'UTC')::date;
BEGIN
 -- A fresh statement snapshot is required for post-lock revalidation.
 IF current_setting('transaction_isolation') <> 'read committed' THEN
  RAISE feature_not_supported USING MESSAGE='Se requiere una transacción de lectura confirmada'; END IF;
 IF me IS NULL OR _actor IS DISTINCT FROM me OR _ritual IS NULL OR _owner IS NULL
   OR (_partner IS NOT NULL AND (_couple IS NULL OR _partner=me))
 THEN RAISE insufficient_privilege USING MESSAGE='Sesión o vínculo cambiado'; END IF;
 IF _cadence IS NULL OR _cadence NOT IN('daily','weekly') OR _period IS NULL OR _done IS NULL THEN
  RAISE check_violation USING MESSAGE='Marca no válida'; END IF;
 -- Join/create locks the couple first. Then lock the exact current member
 -- rows to serialize with partner deletion/replacement. Unpaired writes are
 -- limited to the user's own ritual.
 IF _couple IS NOT NULL THEN
  IF public.my_couple_id() IS DISTINCT FROM _couple THEN RAISE insufficient_privilege USING MESSAGE='Vínculo cambiado';END IF;
  PERFORM 1 FROM public.couples c WHERE c.id=_couple FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Vínculo cambiado';END IF;
  PERFORM m.user_id FROM public.couple_members m WHERE m.couple_id=_couple ORDER BY m.user_id FOR SHARE;
  SELECT m.couple_id INTO actual_couple FROM public.couple_members m WHERE m.user_id=me;
  SELECT count(*) INTO member_count FROM public.couple_members m WHERE m.couple_id=_couple;
  SELECT m.user_id INTO actual_partner FROM public.couple_members m WHERE m.couple_id=_couple AND m.user_id<>me LIMIT 1;
  IF actual_couple IS DISTINCT FROM _couple OR actual_partner IS DISTINCT FROM _partner
   OR member_count<>(CASE WHEN _partner IS NULL THEN 1 ELSE 2 END) THEN
   RAISE insufficient_privilege USING MESSAGE='Vínculo cambiado';END IF;
 ELSE
  SELECT m.couple_id INTO actual_couple FROM public.couple_members m WHERE m.user_id=me FOR SHARE;
  IF actual_couple IS NOT NULL THEN RAISE insufficient_privilege USING MESSAGE='Vínculo cambiado';END IF;
 END IF;
 -- Lock ritual row so cadence edits, deletion and explicit mark commands
 -- serialize. Do not let a stale UI write a replacement partner's ritual.
 SELECT * INTO r FROM public.couple_rituals WHERE id=_ritual AND user_id=_owner FOR UPDATE;
 IF NOT FOUND OR (r.user_id<>me AND (_partner IS NULL OR r.user_id<>_partner)) THEN
  RAISE insufficient_privilege USING MESSAGE='Ritual no disponible'; END IF;
 -- Missing membership cannot be row-locked. Recheck AFTER waiting on
 -- the ritual lock using a fresh READ COMMITTED snapshot. For an own
 -- unpaired mark this is the linearization point: a concurrent join
 -- committing later is ordered after the mark. No partner data is touched.
 IF _couple IS NULL AND EXISTS(SELECT 1 FROM public.couple_members m WHERE m.user_id=me) THEN
  RAISE insufficient_privilege USING MESSAGE='Vínculo cambiado'; END IF;
 IF r.cadence<>_cadence THEN RAISE check_violation USING MESSAGE='La frecuencia cambió';END IF;
 -- Preserve device-local legacy period keys. UTC +/- one day allows every
 -- real local timezone; weekly keys are Mondays of those possible days.
 -- Old date-stamped history is read-only in the new UI.
 IF (_cadence='daily' AND _period NOT BETWEEN utc_today-1 AND utc_today+1)
 OR (_cadence='weekly' AND (extract(isodow FROM _period)<>1 OR _period NOT BETWEEN
   date_trunc('week',(utc_today-1)::timestamp)::date AND date_trunc('week',(utc_today+1)::timestamp)::date)) THEN
  RAISE check_violation USING MESSAGE='Período fuera de la fecha actual';END IF;
 IF _done THEN
  INSERT INTO public.ritual_completions(ritual_id,user_id,period) VALUES(_ritual,me,_period)
   ON CONFLICT(ritual_id,user_id,period) DO NOTHING;
 ELSE
  DELETE FROM public.ritual_completions WHERE ritual_id=_ritual AND user_id=me AND period=_period;
 END IF;
 RETURN EXISTS(SELECT 1 FROM public.ritual_completions WHERE ritual_id=_ritual AND user_id=me AND period=_period);
END;
$body$;
REVOKE ALL ON FUNCTION public.ne_set_ritual_completion_v1(uuid,uuid,uuid,uuid,uuid,text,date,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ne_set_ritual_completion_v1(uuid,uuid,uuid,uuid,uuid,text,date,boolean) TO authenticated;
DO $$ BEGIN
 IF has_table_privilege('authenticated','public.ritual_completions','INSERT')
 OR has_table_privilege('authenticated','public.ritual_completions','UPDATE')
 OR has_table_privilege('authenticated','public.ritual_completions','DELETE')
 OR has_any_column_privilege('authenticated','public.ritual_completions','INSERT')
 OR has_any_column_privilege('authenticated','public.ritual_completions','UPDATE')
 OR has_any_column_privilege('anon','public.ritual_completions','SELECT')
 OR has_table_privilege('anon','public.ritual_completions','SELECT')
 OR has_function_privilege('anon','public.ne_set_ritual_completion_v1(uuid,uuid,uuid,uuid,uuid,text,date,boolean)','EXECUTE')
 OR NOT has_table_privilege('service_role','public.ritual_completions','INSERT')
 THEN RAISE EXCEPTION 'Ritual privilege postcondition failed';END IF;
END $$;
COMMIT;
