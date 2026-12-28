-- Nuestro Espacio: shared diary reads must follow current pair membership.
-- Metadata-only audit observed milestones_select USING (true). This migration
-- changes only that policy, never modifies or exports any milestone row.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
LOCK TABLE public.milestones IN ACCESS EXCLUSIVE MODE;
DO $guard$
DECLARE
  target oid := 'public.milestones'::regclass;
  authrole oid := 'authenticated'::regrole;
  helper oid := 'public.same_space(uuid)'::regprocedure;
  space_helper oid := 'public.my_couple_id()'::regprocedure;
  existing_select text;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_class c WHERE c.oid=target AND c.relkind='r' AND c.relrowsecurity) THEN
    RAISE EXCEPTION 'milestones RLS catalog mismatch';
  END IF;
  -- Pin the independently hardened, fully-qualified membership helpers to the
  -- reviewed repo definitions. Any drift requires a separate human review.
  IF NOT EXISTS (
    SELECT FROM pg_proc p WHERE p.oid=helper AND p.prosecdef AND p.provolatile='s'
      AND p.prorettype='boolean'::regtype
      AND p.proconfig=ARRAY['search_path=pg_catalog']
      AND regexp_replace(lower(p.prosrc),'\s','','g') =
        'select_user=auth.uid()orexists(select1frompublic.couple_membersotherwhereother.user_id=_userandother.couple_id=public.my_couple_id());'
  ) OR NOT EXISTS (
    SELECT FROM pg_proc p WHERE p.oid=space_helper AND p.prosecdef AND p.provolatile='s'
      AND p.prorettype='uuid'::regtype
      AND p.proconfig=ARRAY['search_path=pg_catalog']
      AND regexp_replace(lower(p.prosrc),'\s','','g') =
        'selectm.couple_idfrompublic.couple_membersmwherem.user_id=auth.uid()and(selectcount(*)frompublic.couple_membersxwherex.couple_id=m.couple_id)<=2limit1;'
  ) OR NOT has_function_privilege('authenticated',helper,'EXECUTE')
    OR has_function_privilege('anon',helper,'EXECUTE')
    OR NOT has_function_privilege('authenticated',space_helper,'EXECUTE')
    OR has_function_privilege('anon',space_helper,'EXECUTE')
  THEN RAISE EXCEPTION 'review same_space/my_couple_id before migration'; END IF;

  IF (SELECT count(*) FROM pg_policy WHERE polrelid=target) <> 4 OR EXISTS (
    SELECT FROM pg_policy WHERE polrelid=target
      AND (polroles<>ARRAY[authrole]::oid[] OR NOT polpermissive)
  ) THEN RAISE EXCEPTION 'unexpected milestone policy or role; review before change'; END IF;

  IF NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=target AND polname='milestones_delete'
    AND polcmd='d' AND pg_get_expr(polqual, target)='(auth.uid() = user_id)' AND polwithcheck IS NULL)
    OR NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=target AND polname='milestones_insert'
    AND polcmd='a' AND pg_get_expr(polwithcheck,target)='(auth.uid() = user_id)' AND polqual IS NULL)
    OR NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=target AND polname='milestones_update'
    AND polcmd='w' AND pg_get_expr(polqual,target)='(auth.uid() = user_id)'
    AND pg_get_expr(polwithcheck,target)='(auth.uid() = user_id)')
  THEN RAISE EXCEPTION 'milestone owner CRUD policy changed; review before migration'; END IF;

  SELECT pg_get_expr(polqual,target) INTO existing_select FROM pg_policy
  WHERE polrelid=target AND polname='milestones_select' AND polcmd='r' AND polwithcheck IS NULL;
  IF existing_select IS NULL OR existing_select NOT IN ('true','same_space(user_id)','public.same_space(user_id)') THEN
    RAISE EXCEPTION 'unexpected milestones_select policy; review before migration';
  END IF;
END;
$guard$;
ALTER POLICY milestones_select ON public.milestones TO authenticated
  USING (public.same_space(user_id));

DO $verify$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_policy p WHERE p.polrelid='public.milestones'::regclass
      AND p.polname='milestones_select' AND p.polcmd='r'
      AND p.polroles=ARRAY['authenticated'::regrole::oid]::oid[]
      AND pg_get_expr(p.polqual,p.polrelid) IN ('same_space(user_id)','public.same_space(user_id)')
  ) THEN RAISE EXCEPTION 'milestones scope postcondition failed'; END IF;
END;
$verify$;
COMMIT;
