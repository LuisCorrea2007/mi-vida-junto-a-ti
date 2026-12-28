-- Nuestro Espacio: authenticated notification writes must follow current membership.
-- Metadata-only audit observed notifications_insert WITH CHECK (true).
-- Change only that policy; never modify or export any notification row.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
LOCK TABLE public.notifications IN ACCESS EXCLUSIVE MODE;
DO $guard$
DECLARE
  target oid := 'public.notifications'::regclass;
  authrole oid := 'authenticated'::regrole;
  helper oid := 'public.same_space(uuid)'::regprocedure;
  space_helper oid := 'public.my_couple_id()'::regprocedure;
  existing_insert text;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_class c WHERE c.oid=target AND c.relkind='r' AND c.relrowsecurity) THEN
    RAISE EXCEPTION 'notifications RLS catalog mismatch';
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
  ) THEN RAISE EXCEPTION 'unexpected notification policy or role; review before change'; END IF;

  IF NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=target AND polname='notifications_delete'
    AND polcmd='d' AND pg_get_expr(polqual,target)='(auth.uid() = user_id)' AND polwithcheck IS NULL)
    OR NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=target AND polname='notifications_select'
    AND polcmd='r' AND pg_get_expr(polqual,target)='(auth.uid() = user_id)' AND polwithcheck IS NULL)
    OR NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=target AND polname='notifications_update'
    AND polcmd='w' AND pg_get_expr(polqual,target)='(auth.uid() = user_id)' AND polwithcheck IS NULL)
  THEN RAISE EXCEPTION 'notification receiver policies changed; review before migration'; END IF;

  SELECT pg_get_expr(polwithcheck,target) INTO existing_insert FROM pg_policy
  WHERE polrelid=target AND polname='notifications_insert' AND polcmd='a' AND polqual IS NULL;
  IF existing_insert IS NULL OR existing_insert NOT IN ('true','same_space(user_id)','public.same_space(user_id)')
  THEN RAISE EXCEPTION 'unexpected notifications_insert policy; review before migration'; END IF;
END;
$guard$;
ALTER POLICY notifications_insert ON public.notifications TO authenticated
  WITH CHECK (public.same_space(user_id));

DO $verify$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_policy p WHERE p.polrelid='public.notifications'::regclass
      AND p.polname='notifications_insert' AND p.polcmd='a'
      AND p.polroles=ARRAY['authenticated'::regrole::oid]::oid[]
      AND p.polqual IS NULL
      AND pg_get_expr(p.polwithcheck,p.polrelid) IN ('same_space(user_id)','public.same_space(user_id)')
  ) THEN RAISE EXCEPTION 'notifications scope postcondition failed'; END IF;
END;
$verify$;
COMMIT;
