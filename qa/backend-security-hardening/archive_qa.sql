INSERT INTO public.naval_fleets(game_id,user_id,cells) VALUES ('30000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111',array[0,1,2]);
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
DO $$ BEGIN
 IF (SELECT count(*) FROM public.couple_games)<>1 OR (SELECT count(*) FROM public.naval_fleets)<>1 THEN RAISE EXCEPTION 'history gone'; END IF;
 BEGIN UPDATE public.couple_games SET winner=auth.uid()::text; RAISE EXCEPTION 'winner forged'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.naval_place('30000000-0000-4000-8000-000000000001',ARRAY[0]); RAISE EXCEPTION 'legacy RPC enabled'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.naval_fire('30000000-0000-4000-8000-000000000001',0); RAISE EXCEPTION 'legacy RPC enabled'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.couple_games; RAISE EXCEPTION 'legacy history erased'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
\echo PASS deprecated game history retained, winner mutation/delete and both RPCs denied
