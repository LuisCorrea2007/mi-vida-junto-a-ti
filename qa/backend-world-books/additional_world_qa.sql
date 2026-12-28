\set ON_ERROR_STOP on
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
DO $$DECLARE before timestamptz; after timestamptz;
BEGIN
 SELECT updated_at INTO before FROM public.couple_world_players WHERE user_id=auth.uid();
 UPDATE public.couple_world_players SET updated_at='2099-01-01T00:00:00Z' WHERE user_id=auth.uid();
 SELECT updated_at INTO after FROM public.couple_world_players WHERE user_id=auth.uid();
 IF after<=before OR after>clock_timestamp() THEN RAISE EXCEPTION 'client forged presence timestamp'; END IF;
 BEGIN UPDATE public.couple_worlds SET updated_by=auth.uid(),world='"invalid"'::jsonb WHERE couple_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 RAISE EXCEPTION 'nonobject JSON accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
END$$;
RESET ROLE;
SELECT 'PASS server authoritative timestamp and world object constraint' AS result;
