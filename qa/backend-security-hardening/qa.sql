SET ROLE authenticated;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
DO $$ DECLARE t text; n int; BEGIN
FOREACH t IN ARRAY ARRAY['couple_agreements','couple_plans','couple_goals','couple_tasks'] LOOP
 EXECUTE format('UPDATE public.%I SET title=''collaborative''',t); GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'collaborative update broken %',t; END IF;
 BEGIN EXECUTE format('UPDATE public.%I SET user_id=auth.uid()',t); RAISE EXCEPTION 'owner mutation passed %',t; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN EXECUTE format('UPDATE public.%I SET id=gen_random_uuid()',t); RAISE EXCEPTION 'id mutation passed %',t; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END LOOP;
END $$;
\echo PASS shared legitimate updates + four owner/id guards
DO $$ DECLARE n int; r timestamptz; BEGIN
 BEGIN UPDATE public.compliments SET text='spoof'; RAISE EXCEPTION 'text spoof passed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.compliments SET read_at='2000-01-01'; GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'receipt failed'; END IF;
 SELECT read_at INTO r FROM public.compliments; IF r < current_timestamp-interval '1 minute' THEN RAISE EXCEPTION 'receipt client timestamp'; END IF;
 UPDATE public.compliments SET read_at=now()+interval '1 year'; IF (SELECT read_at FROM public.compliments)<>r THEN RAISE EXCEPTION 'receipt overwritten'; END IF;
 BEGIN UPDATE public.compliments SET read_at=NULL; RAISE EXCEPTION 'receipt cleared'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
\echo PASS recipient receipt server time first-write once, text immutable
DO $$ BEGIN
 BEGIN UPDATE public.couple_games SET opponent_id='33333333-3333-4333-8333-333333333333'; RAISE EXCEPTION 'opponent mutation passed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.couple_games SET user_id=auth.uid(); RAISE EXCEPTION 'owner mutation passed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.couple_games SET turn='33333333-3333-4333-8333-333333333333'; RAISE EXCEPTION 'outside turn accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE public.couple_games SET board='{"test":true}';
 IF (SELECT board->>'test' FROM public.couple_games)<>'true' THEN RAISE EXCEPTION 'valid board update not saved'; END IF;
END $$;
\echo PASS game participant immutable / existing board update
DO $$ BEGIN
 INSERT INTO public.coupon_redemptions(coupon_id,user_id,created_at) VALUES ('40000000-0000-4000-8000-000000000001',auth.uid(),'2000-01-01');
 IF (SELECT created_at FROM public.coupon_redemptions WHERE coupon_id='40000000-0000-4000-8000-000000000001')<now()-interval '1 minute' THEN RAISE EXCEPTION 'client timestamp'; END IF;
 BEGIN INSERT INTO public.coupon_redemptions(coupon_id,user_id) VALUES ('40000000-0000-4000-8000-000000000001',auth.uid()); RAISE EXCEPTION 'over-capacity accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO public.coupon_redemptions(coupon_id,user_id) VALUES ('40000000-0000-4000-8000-000000000002',auth.uid()); RAISE EXCEPTION 'expired accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO public.coupon_redemptions(coupon_id,user_id) VALUES ('40000000-0000-4000-8000-000000000006',auth.uid()); RAISE EXCEPTION 'legacy over-capacity accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO public.coupon_redemptions(coupon_id,user_id) VALUES ('40000000-0000-4000-8000-000000000005','11111111-1111-4111-8111-111111111111'); RAISE EXCEPTION 'spoof accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.coupon_redemptions SET note='spoof'; RAISE EXCEPTION 'edit accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.coupon_redemptions; RAISE EXCEPTION 'delete accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO public.coupon_redemptions(coupon_id,user_id) VALUES ('40000000-0000-4000-8000-000000000005',auth.uid()),('40000000-0000-4000-8000-000000000005',auth.uid());
 IF (SELECT count(*) FROM public.coupon_redemptions WHERE coupon_id='40000000-0000-4000-8000-000000000005')<>2 THEN RAISE EXCEPTION 'multirow valid failed'; END IF;
END $$;
\echo PASS valid/multirow redemption; expired, exhausted, spoof, edit/delete blocked; legacy count preserved
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
DO $$ DECLARE n integer; BEGIN
 UPDATE public.compliments SET read_at=now()+interval '1 year'; GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'author receipt spoof'; END IF;
 BEGIN INSERT INTO public.coupon_redemptions(coupon_id,user_id) VALUES ('40000000-0000-4000-8000-000000000003',auth.uid()); RAISE EXCEPTION 'self redemption'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.coupons SET uses_total=1 WHERE id='40000000-0000-4000-8000-000000000005'; RAISE EXCEPTION 'capacity below history'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO public.coupons(user_id,title,uses_total) VALUES(auth.uid(),'invalid',100); RAISE EXCEPTION 'oversized capacity'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO public.compliments(user_id,text,read_at) VALUES(auth.uid(),'invalid',now()); RAISE EXCEPTION 'pre-read accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
\echo PASS own coupon/receipt spoof + invalid capacity/pre-read blocked
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
DO $$ BEGIN
 IF (SELECT count(*) FROM public.couple_games)<>0 THEN RAISE EXCEPTION 'outsider game visible'; END IF;
 BEGIN INSERT INTO public.coupon_redemptions(coupon_id,user_id) VALUES ('40000000-0000-4000-8000-000000000003',auth.uid()); RAISE EXCEPTION 'outside coupon redemption'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.couple_games(user_id,opponent_id,kind,board,turn) VALUES(auth.uid(),'11111111-1111-4111-8111-111111111111','unknown','{}','33333333-3333-4333-8333-333333333333'); RAISE EXCEPTION 'outside game creation'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
\echo PASS unrelated actor game/coupon denied
RESET ROLE;
