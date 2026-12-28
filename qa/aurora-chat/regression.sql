SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
DO $$ DECLARE r boolean; BEGIN
 r:=public.ne_chat_send_v1('cccccccc-cccc-4ccc-8ccc-cccccccccccc','22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','literal % old',NULL,NULL,NULL,NULL,NULL);
 IF NOT r THEN RAISE EXCEPTION 'first insert';END IF;
 r:=public.ne_chat_send_v1('cccccccc-cccc-4ccc-8ccc-cccccccccccc','22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','literal % old',NULL,NULL,NULL,NULL,NULL);
 IF r THEN RAISE EXCEPTION 'duplicate insert';END IF;
 BEGIN PERFORM public.ne_chat_send_v1('cccccccc-cccc-4ccc-8ccc-cccccccccccc','22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','changed',NULL,NULL,NULL,NULL,NULL);RAISE EXCEPTION 'duplicate accepted';EXCEPTION WHEN unique_violation THEN NULL;END;
 BEGIN UPDATE public.private_messages SET read_at=now() WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';RAISE EXCEPTION 'author receipt';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN UPDATE public.private_messages SET user_id='22222222-2222-4222-8222-222222222222' WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';RAISE EXCEPTION 'owner edit';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 UPDATE public.private_messages SET content='literal % OLD' WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 IF NOT EXISTS(SELECT 1 FROM public.private_messages WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc' AND edited_at IS NOT NULL) THEN RAISE EXCEPTION 'edit stamp';END IF;
 BEGIN PERFORM public.ne_chat_send_v1('ffffffff-ffff-4fff-8fff-ffffffffffff','22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','reply', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',NULL,NULL,NULL,NULL);RAISE EXCEPTION 'foreign reply';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.ne_chat_send_v1('ffffffff-ffff-4fff-8fff-ffffffffffff','33333333-3333-4333-8333-333333333333','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','wrong recipient',NULL,NULL,NULL,NULL,NULL);RAISE EXCEPTION 'wrong recipient';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 RAISE NOTICE 'PASS send idempotency / ownership / author edit / wrong recipient + foreign reply';
END $$;
INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('aurora-chat-private','11111111-1111-4111-8111-111111111111/dddddddd-dddd-4ddd-8ddd-dddddddddddd','{"mimetype":"image/png","size":100}');
DO $$ BEGIN
 BEGIN PERFORM public.ne_chat_send_v1('dddddddd-dddd-4ddd-8ddd-dddddddddddd','22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','',NULL,'image','image/png',99,'11111111-1111-4111-8111-111111111111/dddddddd-dddd-4ddd-8ddd-dddddddddddd');RAISE EXCEPTION 'bad metadata';EXCEPTION WHEN check_violation THEN NULL;END;
 END $$;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM storage.objects) THEN RAISE EXCEPTION 'orphan visible';END IF;
 BEGIN UPDATE public.private_messages SET content='tamper' WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';RAISE EXCEPTION 'partner edit';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 UPDATE public.private_messages SET read_at='2000-01-01' WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 IF NOT EXISTS(SELECT 1 FROM public.private_messages WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc' AND read_at>'2025-01-01') THEN RAISE EXCEPTION 'receipt server stamp';END IF;
 RAISE NOTICE 'PASS partner cannot edit / first receipt / orphan private';
END $$;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
SELECT public.ne_chat_send_v1('dddddddd-dddd-4ddd-8ddd-dddddddddddd','22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','',NULL,'image','image/png',100,'11111111-1111-4111-8111-111111111111/dddddddd-dddd-4ddd-8ddd-dddddddddddd');
DO $$ DECLARE n integer; BEGIN DELETE FROM storage.objects; GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'attached deleted';END IF;END $$;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
DO $$ BEGIN
 IF (SELECT count(*) FROM storage.objects)<>1 THEN RAISE EXCEPTION 'partner cannot read media';END IF;
 IF (SELECT count(*) FROM public.ne_chat_history_v1(NULL,NULL,'%'))<>1 THEN RAISE EXCEPTION 'literal search';END IF;
 RAISE NOTICE 'PASS attachment scoped + literal search';
END $$;
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.private_messages) OR EXISTS(SELECT 1 FROM storage.objects) THEN RAISE EXCEPTION 'cross space visible';END IF;
 BEGIN INSERT INTO public.private_message_reactions(message_id,user_id,emoji) VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc',auth.uid(),'heart');RAISE EXCEPTION 'foreign reaction';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('aurora-chat-private','11111111-1111-4111-8111-111111111111/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','{}');RAISE EXCEPTION 'foreign upload';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 UPDATE storage.buckets SET public=true WHERE id='aurora-chat-private';
 IF EXISTS(SELECT 1 FROM storage.buckets WHERE id='aurora-chat-private' AND public) THEN RAISE EXCEPTION 'bucket public changed';END IF;
 RAISE NOTICE 'PASS outsider denied + bucket settings protected';
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM storage.objects) THEN RAISE EXCEPTION 'anon media';END IF; BEGIN PERFORM public.ne_chat_history_v1(NULL,NULL,'');RAISE EXCEPTION 'anon RPC';EXCEPTION WHEN insufficient_privilege THEN NULL;END;RAISE NOTICE 'PASS anonymous denied media and RPC';END $$;
RESET ROLE;
-- Seed > one page as a real actor using the old compatible insert contract.
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
INSERT INTO public.private_messages(user_id,content) SELECT auth.uid(),'filler '||i FROM generate_series(1,60) i;
DO $$ DECLARE oldest public.private_messages; BEGIN
 SELECT * INTO oldest FROM public.ne_chat_history_v1(NULL,NULL,'') ORDER BY created_at,id LIMIT 1;
 IF (SELECT count(*) FROM public.ne_chat_history_v1(NULL,NULL,''))<>50 OR (SELECT count(*) FROM public.ne_chat_history_v1(oldest.created_at,oldest.id,''))<>13 THEN RAISE EXCEPTION 'pagination';END IF;
 IF (SELECT count(*) FROM public.ne_chat_history_v1(NULL,NULL,'literal % old'))<>1 THEN RAISE EXCEPTION 'full history search';END IF;
 RAISE NOTICE 'PASS full history search + keyset pagination';
END $$;
RESET ROLE;
-- Simulate partner changes; new recipient bound history remains invisible to replacement.
DELETE FROM public.couple_members WHERE user_id='22222222-2222-4222-8222-222222222222';
INSERT INTO public.couple_members(couple_id,user_id) VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333');
SET ROLE authenticated;
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.private_messages ) OR EXISTS(SELECT 1 FROM storage.objects) THEN RAISE EXCEPTION 'replacement partner exposed';END IF;
 RAISE NOTICE 'PASS legacy visibility snapshot + new messages not disclosed to replacement partner';
END $$;
RESET ROLE;
