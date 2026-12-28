\set ON_ERROR_STOP on
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
DO $$ DECLARE today date:=(clock_timestamp() AT TIME ZONE 'UTC')::date; BEGIN
 IF EXISTS(SELECT 1 FROM public.ritual_completions WHERE user_id='33333333-3333-4333-8333-333333333333') THEN RAISE EXCEPTION 'former actor exposed'; END IF;
 IF NOT public.ne_set_ritual_completion_v1('11111111-2222-4333-8444-555555555555','11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','daily',today,true) THEN RAISE EXCEPTION 'mark failed'; END IF;
 IF NOT public.ne_set_ritual_completion_v1('11111111-2222-4333-8444-555555555555','11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','daily',today,true) THEN RAISE EXCEPTION 'retry failed'; END IF;
 IF (SELECT count(*) FROM public.ritual_completions WHERE ritual_id='11111111-2222-4333-8444-555555555555' AND user_id=auth.uid() AND period=today)<>1 THEN RAISE EXCEPTION 'duplicate marks'; END IF;
 IF public.ne_set_ritual_completion_v1('11111111-2222-4333-8444-555555555555','11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','daily',today,false) THEN RAISE EXCEPTION 'unmark failed'; END IF;
 IF public.ne_set_ritual_completion_v1('11111111-2222-4333-8444-555555555555','11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','daily',today,false) THEN RAISE EXCEPTION 'unmark retry failed'; END IF;
 BEGIN PERFORM public.ne_set_ritual_completion_v1('33333333-4444-4555-8666-777777777777','33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','daily',today,true); RAISE EXCEPTION 'outsider ritual accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.ne_set_ritual_completion_v1('11111111-2222-4333-8444-555555555555','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','daily',today,true); RAISE EXCEPTION 'forged actor accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.ne_set_ritual_completion_v1('11111111-2222-4333-8444-555555555555','11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','daily',today-30,true); RAISE EXCEPTION 'old period accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO public.ritual_completions(ritual_id,user_id,period) VALUES ('11111111-2222-4333-8444-555555555555',auth.uid(),today); RAISE EXCEPTION 'direct mutation accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
DO $$ DECLARE today date:=(clock_timestamp() AT TIME ZONE 'UTC')::date; BEGIN
 IF NOT public.ne_set_ritual_completion_v1('11111111-2222-4333-8444-555555555555','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','daily',today,true) THEN RAISE EXCEPTION 'partner completion failed'; END IF;
 IF NOT public.ne_set_ritual_completion_v1('22222222-3333-4444-8555-666666666666','22222222-2222-4222-8222-222222222222','22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','weekly',date_trunc('week',today::timestamp)::date,true) THEN RAISE EXCEPTION 'weekly mark failed'; END IF;
 BEGIN PERFORM public.ne_set_ritual_completion_v1('22222222-3333-4444-8555-666666666666','22222222-2222-4222-8222-222222222222','22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','daily',today,true); RAISE EXCEPTION 'stale cadence accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
DELETE FROM public.couple_members WHERE user_id='22222222-2222-4222-8222-222222222222';
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
DO $$ DECLARE today date:=(clock_timestamp() AT TIME ZONE 'UTC')::date; BEGIN
 IF EXISTS(SELECT 1 FROM public.ritual_completions WHERE user_id='22222222-2222-4222-8222-222222222222') THEN RAISE EXCEPTION 'revoked actor exposed'; END IF;
 BEGIN PERFORM public.ne_set_ritual_completion_v1('11111111-2222-4333-8444-555555555555','11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','daily',today,true); RAISE EXCEPTION 'stale pair accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF NOT public.ne_set_ritual_completion_v1('11111111-2222-4333-8444-555555555555','11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',NULL,'daily',today,true) THEN RAISE EXCEPTION 'solo ritual failed'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.ritual_completions WHERE user_id='33333333-3333-4333-8333-333333333333' AND period='2026-01-01') THEN RAISE EXCEPTION 'historical row deleted'; END IF;
 IF NOT has_table_privilege('service_role','public.ritual_completions','INSERT') THEN RAISE EXCEPTION 'service privilege altered'; END IF;
 IF has_function_privilege('anon','public.ne_set_ritual_completion_v1(uuid,uuid,uuid,uuid,uuid,text,date,boolean)','EXECUTE') THEN RAISE EXCEPTION 'anon RPC allowed';END IF;
END $$;
SELECT 'PASS actor-only set, retry, history privacy, periods, revocation, preserved rows';
