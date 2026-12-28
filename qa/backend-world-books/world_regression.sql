\set ON_ERROR_STOP on
-- Two users share fixture couple A; user 3 has separate space B.
INSERT INTO public.couples(id,code,created_by) VALUES
('cccccccc-cccc-4ccc-8ccc-cccccccccccc','fixture-world-other','33333333-3333-4333-8333-333333333333');
INSERT INTO public.couple_members(couple_id,user_id) VALUES
('cccccccc-cccc-4ccc-8ccc-cccccccccccc','33333333-3333-4333-8333-333333333333');
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
INSERT INTO public.couple_worlds(couple_id,world,updated_by)
VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','{"version":2,"name":"Synthetic A","garden":{},"home":{}}',auth.uid()) RETURNING updated_at AS old_version \gset
INSERT INTO public.couple_world_players(couple_id,user_id,scene,skin,hair,x,y,emote)
VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',auth.uid(),'garden','rose','short',13,14,'heart');
DO $$BEGIN
 BEGIN INSERT INTO public.couple_world_players(couple_id,user_id,scene,skin,hair,x,y)
 VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','garden','mint','long',13,14);
 RAISE EXCEPTION 'Other player spoof accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.couple_world_players SET x=28 WHERE user_id=auth.uid();
 RAISE EXCEPTION 'Invalid coordinate accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN UPDATE public.couple_world_players SET hair='unknown' WHERE user_id=auth.uid();
 RAISE EXCEPTION 'Invalid hair accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN UPDATE public.couple_worlds SET world=jsonb_build_object('oversized',repeat('x',31000)) WHERE couple_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 RAISE EXCEPTION 'Oversized world accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
END$$;
SELECT 'PASS owner own presence, spoof insert denied, coordinates/hair/world size checked' AS result;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
SELECT set_config('qa.old_version',:'old_version',false);
DO $$DECLARE n int;
BEGIN
 IF (SELECT count(*) FROM public.couple_worlds)<>1 THEN RAISE EXCEPTION 'Partner world read denied'; END IF;
 IF (SELECT count(*) FROM public.couple_world_players)<>1 THEN RAISE EXCEPTION 'Partner presence read denied'; END IF;
 UPDATE public.couple_world_players SET x=2 WHERE user_id='11111111-1111-4111-8111-111111111111';
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>0 THEN RAISE EXCEPTION 'Partner moved other avatar'; END IF;
 UPDATE public.couple_worlds SET updated_by=auth.uid(),world='{"version":2,"name":"Synthetic B edit","garden":{},"home":{}}' WHERE couple_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' AND updated_at=current_setting('qa.old_version')::timestamptz;
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Version checked partner save denied'; END IF;
 UPDATE public.couple_worlds SET updated_by=auth.uid(),world='{"version":2,"name":"Stale overwrite"}' WHERE couple_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' AND updated_at=current_setting('qa.old_version')::timestamptz;
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>0 THEN RAISE EXCEPTION 'Stale version overwrite allowed'; END IF;
END$$;
SELECT 'PASS partner reads world and own writes only, current version accepted, stale version rejected' AS result;
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
DO $$DECLARE n int;
BEGIN
 IF (SELECT count(*) FROM public.couple_worlds)<>0 THEN RAISE EXCEPTION 'Other couple world leaked'; END IF;
 IF (SELECT count(*) FROM public.couple_world_players)<>0 THEN RAISE EXCEPTION 'Other couple presence leaked'; END IF;
 UPDATE public.couple_worlds SET updated_by=auth.uid(),world='{}' WHERE couple_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>0 THEN RAISE EXCEPTION 'Other couple world update allowed'; END IF;
 BEGIN INSERT INTO public.couple_world_players(couple_id,user_id,scene,skin,x,y) VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',auth.uid(),'garden','rose',0,0);
 RAISE EXCEPTION 'Other couple presence insert allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO public.couple_worlds(couple_id,world,updated_by) VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc','{"name":"Synthetic other"}',auth.uid());
END$$;
SELECT 'PASS unrelated couple cannot read/write pair world or presence, can create own world' AS result;
RESET ROLE;
SET ROLE anon;
DO $$BEGIN
 BEGIN PERFORM count(*) FROM public.couple_worlds; RAISE EXCEPTION 'Anonymous world read allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM count(*) FROM public.couple_world_players; RAISE EXCEPTION 'Anonymous player read allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END$$;
RESET ROLE;
SELECT 'PASS anonymous world and presence reads denied' AS result;
DO $$BEGIN
 IF (SELECT world->>'name' FROM public.couple_worlds WHERE couple_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')<>'Synthetic B edit' THEN RAISE EXCEPTION 'Lost shared update'; END IF;
 IF (SELECT count(*) FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename IN ('couple_worlds','couple_world_players'))<>2 THEN RAISE EXCEPTION 'Realtime missing'; END IF;
END$$;
SELECT 'PASS expected final shared document, two RLS tables in synthetic realtime publication' AS result;
