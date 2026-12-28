\set ON_ERROR_STOP on
SET ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM public.ne_duel_start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222');RAISE EXCEPTION 'anon start allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM count(*) FROM public.aurora_duels;RAISE EXCEPTION 'anon read allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
SELECT (public.ne_duel_start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222')).id AS duel \gset
SELECT (public.ne_duel_start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222')).id = :'duel'::uuid AS idempotent \gset
\if :idempotent
\else
\quit 1
\endif
DO $$ BEGIN
 IF (SELECT count(*) FROM public.aurora_duels)<>1 THEN RAISE EXCEPTION 'read';END IF;
 BEGIN UPDATE public.aurora_duels SET revision=100;RAISE EXCEPTION 'direct update allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.aurora_duels;RAISE EXCEPTION 'direct delete allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.aurora_duels(couple_id,player_x,player_o) VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222');RAISE EXCEPTION 'direct insert allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.ne_duel_lock_pair('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222');RAISE EXCEPTION 'internal lock exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.ne_duel_move((SELECT id FROM public.aurora_duels),1,0);RAISE EXCEPTION 'stale accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
SELECT (public.ne_duel_move(:'duel',0,0)).revision=1 AS first \gset
\if :first
\else
\quit 1
\endif
DO $$ BEGIN
 BEGIN PERFORM public.ne_duel_move((SELECT id FROM public.aurora_duels),1,2);RAISE EXCEPTION 'wrong turn accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
DO $$ BEGIN
 IF (SELECT count(*) FROM public.aurora_duels)<>0 THEN RAISE EXCEPTION 'outsider read';END IF;
 BEGIN PERFORM public.ne_duel_start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111');RAISE EXCEPTION 'outsider created';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
SELECT (public.ne_duel_move(:'duel',1,3)).revision=2 AS p2 \gset
\if :p2
\else
\quit 1
\endif
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
SELECT public.ne_duel_move(:'duel',2,1);
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
SELECT public.ne_duel_move(:'duel',3,4);
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
SELECT (public.ne_duel_move(:'duel',4,2)).winner='X' AS win \gset
\if :win
\else
\quit 1
\endif
DO $$ BEGIN IF (SELECT score_x FROM public.aurora_duels)<>1 THEN RAISE EXCEPTION 'score';END IF;
BEGIN PERFORM public.ne_duel_move((SELECT id FROM public.aurora_duels),5,5);RAISE EXCEPTION 'terminal allowed';EXCEPTION WHEN check_violation THEN NULL;END; END $$;
SELECT (public.ne_duel_reset(:'duel',5)).round=2 AS reset \gset
\if :reset
\else
\quit 1
\endif
RESET ROLE;
DELETE FROM public.couple_members WHERE user_id='22222222-2222-4222-8222-222222222222';
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
DO $$ BEGIN IF (SELECT count(*) FROM public.aurora_duels)<>0 THEN RAISE EXCEPTION 'revoked pair visible';END IF; END $$;
RESET ROLE;
\echo PASS duel auth turn revision win score reset revocation
