\set ON_ERROR_STOP on
INSERT INTO public.cinema_movies(id,user_id,title,source_es,source_en) VALUES
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-1111-4111-8111-111111111111','synthetic','https://films.example.com/silence.mp4','https://films.example.com/silence-en.mp4'),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','33333333-3333-4333-8333-333333333333','outsider','https://films.example.com/silence.mp4',NULL);
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
CREATE TEMP TABLE result AS SELECT (public.ne_cinema_start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')).*;
DO $$ BEGIN IF (SELECT revision FROM result)<>0 THEN RAISE EXCEPTION 'bad initial revision'; END IF; END $$;
SELECT (public.ne_cinema_change((SELECT id FROM result),0,'00000000-0000-4000-8000-000000000001','play',12,'es')).revision;
SELECT (public.ne_cinema_change((SELECT id FROM result),0,'00000000-0000-4000-8000-000000000001','play',12,'es')).revision;
DO $$ BEGIN
 IF (SELECT revision FROM public.aurora_cinema_rooms)<>1 THEN RAISE EXCEPTION 'non-idempotent'; END IF;
 BEGIN PERFORM public.ne_cinema_change((SELECT id FROM result),0,'00000000-0000-4000-8000-000000000002','pause',12,'es'); RAISE EXCEPTION 'stale accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.ne_cinema_change((SELECT id FROM result),1,'00000000-0000-4000-8000-000000000001','pause',12,'es'); RAISE EXCEPTION 'token mismatch accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.ne_cinema_start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','dddddddd-dddd-4ddd-8ddd-dddddddddddd'); RAISE EXCEPTION 'outsider movie accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.aurora_cinema_rooms SET position=777; RAISE EXCEPTION 'direct write allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
DO $$ BEGIN IF (SELECT count(*) FROM public.aurora_cinema_rooms)<>1 THEN RAISE EXCEPTION 'partner cannot read';END IF; END $$;
SELECT (public.ne_cinema_change((SELECT id FROM result),1,'00000000-0000-4000-8000-000000000002','language',20,'en')).revision;
DO $$ BEGIN IF (SELECT language FROM public.aurora_cinema_rooms)<>'en' THEN RAISE EXCEPTION 'language failed'; END IF; END $$;
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
DO $$ BEGIN IF (SELECT count(*) FROM public.aurora_cinema_rooms)<>0 THEN RAISE EXCEPTION 'outsider read';END IF;
 BEGIN PERFORM public.ne_cinema_change((SELECT id FROM result),2,'00000000-0000-4000-8000-000000000003','pause',20,'en'); RAISE EXCEPTION 'outsider command'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
RESET ROLE;
DELETE FROM public.couple_members WHERE user_id='22222222-2222-4222-8222-222222222222';
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
DO $$ BEGIN IF (SELECT count(*) FROM public.aurora_cinema_rooms)<>0 THEN RAISE EXCEPTION 'revoked old room visible';END IF;
 BEGIN PERFORM public.ne_cinema_change((SELECT id FROM result),2,'00000000-0000-4000-8000-000000000003','pause',20,'en'); RAISE EXCEPTION 'revoked command'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
RESET ROLE;
SELECT 'PASS: private rooms, sync, sequence, idempotence, outsider/revocation';
-- Direct storage policy and movie author checks, no media bytes are used.
INSERT INTO public.couple_members(couple_id,user_id) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222');
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
INSERT INTO storage.objects(bucket_id,name) VALUES('cinema','11111111-1111-4111-8111-111111111111/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.webm');
INSERT INTO public.cinema_movies(user_id,title,file_path) VALUES('11111111-1111-4111-8111-111111111111','silent test','11111111-1111-4111-8111-111111111111/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.webm');
DO $$ BEGIN
 BEGIN INSERT INTO public.cinema_movies(user_id,title,file_path) VALUES('11111111-1111-4111-8111-111111111111','forged','33333333-3333-4333-8333-333333333333/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.webm'); RAISE EXCEPTION 'accepted forged path'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO public.cinema_movies(user_id,title,source_es) VALUES('11111111-1111-4111-8111-111111111111','bad link','http://media.example.com/a.mp4'); RAISE EXCEPTION 'accepted HTTP'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO storage.objects(bucket_id,name) VALUES('cinema','33333333-3333-4333-8333-333333333333/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.webm'); RAISE EXCEPTION 'accepted forged object'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
DO $$ DECLARE n integer; BEGIN
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id='cinema')<>1 THEN RAISE EXCEPTION 'partner storage unreadable'; END IF;
 UPDATE public.cinema_movies SET title='tampered' WHERE id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'; GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'partner changed owner movie'; END IF;
 DELETE FROM storage.objects WHERE bucket_id='cinema'; GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'partner deleted file'; END IF;
END $$;
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
DO $$ BEGIN IF (SELECT count(*) FROM storage.objects WHERE bucket_id='cinema')<>0 THEN RAISE EXCEPTION 'outsider cinema storage'; END IF; END $$;
RESET ROLE;
-- Legacy data remains, but replacement partner cannot recover the previous room.
DELETE FROM public.couple_members WHERE user_id='22222222-2222-4222-8222-222222222222';
INSERT INTO public.couple_members(couple_id,user_id) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333');
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
DO $$ BEGIN IF (SELECT count(*) FROM public.aurora_cinema_rooms)<>0 THEN RAISE EXCEPTION 'replacement partner sees old room'; END IF; END $$;
SELECT (public.ne_cinema_start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')).revision;
DO $$ BEGIN IF (SELECT revision FROM public.aurora_cinema_rooms)<>0 THEN RAISE EXCEPTION 'replacement reused state'; END IF; END $$;
RESET ROLE;
SELECT 'PASS: owner storage, authorized partner read-only, outsiders denied, invalid inputs, replacement gets fresh room';
