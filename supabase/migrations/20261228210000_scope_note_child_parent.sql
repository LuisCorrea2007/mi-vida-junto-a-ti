-- Note-child access v1. Preserve self-owned contribution read/delete and
-- legacy note visibility; prevent writes and shared reads through an inaccessible
-- parent. Parent RLS remains authority, including any future reviewed schedule gate.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
LOCK TABLE public.notes IN ACCESS SHARE MODE;
LOCK TABLE public.note_attachments,public.note_reactions,public.note_replies IN ACCESS EXCLUSIVE MODE;
DO $guard$
DECLARE
 parent oid := 'public.notes'::regclass;
 actor oid := 'authenticated'::regrole;
 helper oid := 'public.same_space(uuid)'::regprocedure;
 space_helper oid := 'public.my_couple_id()'::regprocedure;
 rec record; target oid; sq text; ic text; expected_select text; expected_insert text;
BEGIN
 IF NOT EXISTS(SELECT FROM pg_class WHERE oid=parent AND relkind='r' AND relrowsecurity)
 OR NOT has_table_privilege('authenticated',parent,'SELECT')
 THEN RAISE EXCEPTION 'notes parent RLS or grant drift'; END IF;
 IF NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=helper AND p.prosecdef AND p.provolatile='s'
 AND p.prorettype='boolean'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog']
 AND regexp_replace(lower(p.prosrc),'\s','','g')='select_user=auth.uid()orexists(select1frompublic.couple_membersotherwhereother.user_id=_userandother.couple_id=public.my_couple_id());')
 OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=space_helper AND p.prosecdef AND p.provolatile='s'
 AND p.prorettype='uuid'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog']
 AND regexp_replace(lower(p.prosrc),'\s','','g')='selectm.couple_idfrompublic.couple_membersmwherem.user_id=auth.uid()and(selectcount(*)frompublic.couple_membersxwherex.couple_id=m.couple_id)<=2limit1;')
 OR NOT has_function_privilege('authenticated',helper,'EXECUTE') OR has_function_privilege('anon',helper,'EXECUTE')
 OR NOT has_function_privilege('authenticated',space_helper,'EXECUTE') OR has_function_privilege('anon',space_helper,'EXECUTE')
 THEN RAISE EXCEPTION 'review membership helpers before child ACL migration'; END IF;
 -- Do not accidentally build child access on a newly widened/unrelated parent.
 -- A future separately reviewed schedule policy will be inherited by children.
 IF (SELECT count(*) FROM pg_policy WHERE polrelid=parent)<>4
 OR EXISTS(SELECT FROM pg_policy WHERE polrelid=parent AND (polroles<>ARRAY[actor]::oid[] OR NOT polpermissive))
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=parent AND polname='notes_select' AND polcmd='r' AND polwithcheck IS NULL
 AND pg_get_expr(polqual,parent) IN ('same_space(user_id)','public.same_space(user_id)'))
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=parent AND polname='notes_insert' AND polcmd='a' AND polqual IS NULL AND pg_get_expr(polwithcheck,parent)='(auth.uid() = user_id)')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=parent AND polname='notes_update' AND polcmd='w' AND pg_get_expr(polqual,parent)='(auth.uid() = user_id)' AND pg_get_expr(polwithcheck,parent)='(auth.uid() = user_id)')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=parent AND polname='notes_delete' AND polcmd='d' AND polwithcheck IS NULL AND pg_get_expr(polqual,parent)='(auth.uid() = user_id)')
 THEN RAISE EXCEPTION 'notes parent policy drift: review before child ACL migration'; END IF;
 FOR rec IN SELECT * FROM (VALUES ('note_attachments','attachments'),('note_reactions','reactions'),('note_replies','replies')) AS v(table_name,prefix)
 LOOP
   target := format('public.%I',rec.table_name)::regclass;
   IF NOT EXISTS(SELECT FROM pg_class WHERE oid=target AND relkind='r' AND relrowsecurity)
   OR (SELECT count(*) FROM pg_attribute WHERE attrelid=target AND attname IN ('note_id','user_id') AND atttypid='uuid'::regtype AND attnotnull)<>2
   OR NOT EXISTS(SELECT FROM pg_constraint c
     WHERE c.conrelid=target AND c.confrelid=parent AND c.contype='f' AND c.convalidated AND c.confdeltype='c'
       AND c.conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=target AND attname='note_id')]::smallint[]
       AND c.confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=parent AND attname='id')]::smallint[])
   THEN RAISE EXCEPTION 'child schema/FK drift: %',rec.table_name; END IF;
   IF (SELECT count(*) FROM pg_policy WHERE polrelid=target)<>3
   OR EXISTS(SELECT FROM pg_policy WHERE polrelid=target AND (polroles<>ARRAY[actor]::oid[] OR NOT polpermissive))
   OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=target AND polname=rec.prefix||'_delete' AND polcmd='d' AND polwithcheck IS NULL
     AND pg_get_expr(polqual,target)='(auth.uid() = user_id)')
   OR NOT has_table_privilege('authenticated',target,'SELECT') OR NOT has_table_privilege('authenticated',target,'INSERT')
   OR NOT has_table_privilege('authenticated',target,'DELETE')
   THEN RAISE EXCEPTION 'child policy or grant drift: %',rec.table_name; END IF;
   expected_select:=format('((auth.uid()=user_id)or(same_space(user_id)and(exists(select1fromnotesnwhere(n.id=%s.note_id)))))',rec.table_name);
   expected_insert:=format('((auth.uid()=user_id)and(exists(select1fromnotesnwhere(n.id=%s.note_id))))',rec.table_name);
   SELECT regexp_replace(replace(lower(pg_get_expr(polqual,target)),'public.',''),'\s','','g') INTO sq
   FROM pg_policy WHERE polrelid=target AND polname=rec.prefix||'_select' AND polcmd='r' AND polwithcheck IS NULL;
   SELECT regexp_replace(replace(lower(pg_get_expr(polwithcheck,target)),'public.',''),'\s','','g') INTO ic
   FROM pg_policy WHERE polrelid=target AND polname=rec.prefix||'_insert' AND polcmd='a' AND polqual IS NULL;
   IF sq IS NULL OR ic IS NULL OR NOT ((sq='same_space(user_id)' AND ic='(auth.uid()=user_id)') OR (sq=expected_select AND ic=expected_insert))
   THEN RAISE EXCEPTION 'unexpected child SELECT/INSERT policy: %, %, %',rec.table_name,sq,ic; END IF;
 END LOOP;
END;
$guard$;

-- Own contributions remain self-visible/deletable after unlink, but are not
-- visible to a new partner if the parent note is no longer visible. Every INSERT
-- requires the parent to be currently visible under its own RLS, not just a UUID.
ALTER POLICY attachments_select ON public.note_attachments TO authenticated
 USING (auth.uid()=user_id OR (public.same_space(user_id) AND EXISTS(SELECT 1 FROM public.notes n WHERE n.id=note_attachments.note_id)));
ALTER POLICY attachments_insert ON public.note_attachments TO authenticated
 WITH CHECK (auth.uid()=user_id AND EXISTS(SELECT 1 FROM public.notes n WHERE n.id=note_attachments.note_id));
ALTER POLICY reactions_select ON public.note_reactions TO authenticated
 USING (auth.uid()=user_id OR (public.same_space(user_id) AND EXISTS(SELECT 1 FROM public.notes n WHERE n.id=note_reactions.note_id)));
ALTER POLICY reactions_insert ON public.note_reactions TO authenticated
 WITH CHECK (auth.uid()=user_id AND EXISTS(SELECT 1 FROM public.notes n WHERE n.id=note_reactions.note_id));
ALTER POLICY replies_select ON public.note_replies TO authenticated
 USING (auth.uid()=user_id OR (public.same_space(user_id) AND EXISTS(SELECT 1 FROM public.notes n WHERE n.id=note_replies.note_id)));
ALTER POLICY replies_insert ON public.note_replies TO authenticated
 WITH CHECK (auth.uid()=user_id AND EXISTS(SELECT 1 FROM public.notes n WHERE n.id=note_replies.note_id));

DO $verify$
DECLARE rec record; target oid; sq text; ic text;
BEGIN
 FOR rec IN SELECT * FROM (VALUES ('note_attachments','attachments'),('note_reactions','reactions'),('note_replies','replies')) AS v(table_name,prefix)
 LOOP
   target:=format('public.%I',rec.table_name)::regclass;
   SELECT regexp_replace(replace(lower(pg_get_expr(polqual,target)),'public.',''),'\s','','g') INTO sq
   FROM pg_policy WHERE polrelid=target AND polname=rec.prefix||'_select' AND polcmd='r' AND polwithcheck IS NULL;
   SELECT regexp_replace(replace(lower(pg_get_expr(polwithcheck,target)),'public.',''),'\s','','g') INTO ic
   FROM pg_policy WHERE polrelid=target AND polname=rec.prefix||'_insert' AND polcmd='a' AND polqual IS NULL;
   IF sq IS DISTINCT FROM format('((auth.uid()=user_id)or(same_space(user_id)and(exists(select1fromnotesnwhere(n.id=%s.note_id)))))',rec.table_name)
   OR ic IS DISTINCT FROM format('((auth.uid()=user_id)and(exists(select1fromnotesnwhere(n.id=%s.note_id))))',rec.table_name)
   THEN RAISE EXCEPTION 'child parent postcondition failed: %, %, %',rec.table_name,sq,ic; END IF;
 END LOOP;
END;
$verify$;
COMMIT;
