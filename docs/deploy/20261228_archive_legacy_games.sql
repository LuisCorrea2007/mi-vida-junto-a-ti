-- Optional, separate from core: legacy games/fleets were explicitly deprecated
-- in drizzle 0015. New pixel world is unrelated. Preserve all history, make it
-- read-only for client, disable dormant SECURITY DEFINER gameplay entry points.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.couple_games') AND relrowsecurity)
    OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.naval_fleets') AND relrowsecurity)
    OR to_regprocedure('public.naval_place(uuid,integer[])') IS NULL
    OR to_regprocedure('public.naval_fire(uuid,integer)') IS NULL THEN
    RAISE EXCEPTION 'legacy games preflight: expected tables/functions missing';
 END IF;
END $$;
LOCK TABLE public.couple_games,public.naval_fleets IN SHARE ROW EXCLUSIVE MODE;
REVOKE ALL ON public.couple_games,public.naval_fleets FROM PUBLIC,anon;
REVOKE INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES ON public.couple_games,public.naval_fleets FROM authenticated;
REVOKE UPDATE (id,user_id,opponent_id,kind,board,turn,winner,created_at,updated_at) ON public.couple_games FROM authenticated;
REVOKE UPDATE (id,game_id,user_id,cells,created_at) ON public.naval_fleets FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.naval_place(uuid,integer[]),public.naval_fire(uuid,integer) FROM PUBLIC,anon,authenticated;
CREATE POLICY ne_archived_games_no_insert_v1 ON public.couple_games AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(false);
CREATE POLICY ne_archived_games_no_update_v1 ON public.couple_games AS RESTRICTIVE FOR UPDATE TO authenticated USING(false) WITH CHECK(false);
CREATE POLICY ne_archived_games_no_delete_v1 ON public.couple_games AS RESTRICTIVE FOR DELETE TO authenticated USING(false);
CREATE POLICY ne_archived_fleets_no_insert_v1 ON public.naval_fleets AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(false);
CREATE POLICY ne_archived_fleets_no_update_v1 ON public.naval_fleets AS RESTRICTIVE FOR UPDATE TO authenticated USING(false) WITH CHECK(false);
CREATE POLICY ne_archived_fleets_no_delete_v1 ON public.naval_fleets AS RESTRICTIVE FOR DELETE TO authenticated USING(false);
DO $$
BEGIN
 IF has_function_privilege('authenticated','public.naval_place(uuid,integer[])','EXECUTE')
    OR has_function_privilege('authenticated','public.naval_fire(uuid,integer)','EXECUTE')
    OR has_function_privilege('anon','public.naval_place(uuid,integer[])','EXECUTE')
    OR has_function_privilege('anon','public.naval_fire(uuid,integer)','EXECUTE')
    OR has_any_column_privilege('authenticated','public.couple_games','UPDATE')
    OR has_any_column_privilege('authenticated','public.naval_fleets','UPDATE') THEN
   RAISE EXCEPTION 'legacy games postflight: unexpected mutable grants';
 END IF;
END $$;
COMMIT;
