\set ON_ERROR_STOP on
DO $$BEGIN
 IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.dedicated_book_chapters'::regclass) THEN RAISE EXCEPTION 'RLS remains disabled'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='dedicated_book_chapters')<>4 THEN RAISE EXCEPTION 'Expected four policies'; END IF;
 IF (SELECT count(*) FROM public.dedicated_book_chapters)<>3 THEN RAISE EXCEPTION 'Existing rows altered'; END IF;
END$$;
SELECT 'PASS RLS enabled, all four policies retained, three existing fixture chapters retained' AS result;
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
DO $$DECLARE n int;
BEGIN
 IF (SELECT count(*) FROM public.dedicated_book_chapters)<>2 THEN RAISE EXCEPTION 'Owner scope incorrect'; END IF;
 INSERT INTO public.dedicated_book_chapters(book_id,position,title,text)
 VALUES('01010101-0101-4101-8101-010101010101',1,'Fixture new','synthetic');
 UPDATE public.dedicated_book_chapters SET title='Fixture updated' WHERE book_id='01010101-0101-4101-8101-010101010101' AND position=1;
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Owner update denied'; END IF;
 BEGIN UPDATE public.dedicated_book_chapters SET book_id='03030303-0303-4303-8303-030303030303' WHERE book_id='01010101-0101-4101-8101-010101010101' AND position=1;
 RAISE EXCEPTION 'Owner relocated chapter outside own book';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 DELETE FROM public.dedicated_book_chapters WHERE book_id='01010101-0101-4101-8101-010101010101' AND position=1;
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Owner delete denied'; END IF;
END$$;
SELECT 'PASS owner reads sealed and open, creates, edits, deletes, cannot move chapter to unrelated book' AS result;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
DO $$DECLARE n int;
BEGIN
 IF (SELECT count(*) FROM public.dedicated_book_chapters WHERE book_id='01010101-0101-4101-8101-010101010101')<>0 THEN RAISE EXCEPTION 'Sealed content visible to partner'; END IF;
 IF (SELECT count(*) FROM public.dedicated_book_chapters WHERE book_id='02020202-0202-4202-8202-020202020202')<>1 THEN RAISE EXCEPTION 'Unlocked content not visible to partner'; END IF;
 BEGIN INSERT INTO public.dedicated_book_chapters(book_id,position,title,text) VALUES('02020202-0202-4202-8202-020202020202',1,'Fixture insert','synthetic');
 RAISE EXCEPTION 'Partner insert allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.dedicated_book_chapters SET title='Synthetic tamper' WHERE book_id='02020202-0202-4202-8202-020202020202';
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>0 THEN RAISE EXCEPTION 'Partner update allowed'; END IF;
 DELETE FROM public.dedicated_book_chapters WHERE book_id='02020202-0202-4202-8202-020202020202';
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>0 THEN RAISE EXCEPTION 'Partner delete allowed'; END IF;
END$$;
SELECT 'PASS partner cannot read sealed, can read unlocked, cannot insert/update/delete chapters' AS result;
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
DO $$DECLARE n int;
BEGIN
 IF (SELECT count(*) FROM public.dedicated_book_chapters)<>1 THEN RAISE EXCEPTION 'Unrelated account scope incorrect'; END IF;
 BEGIN INSERT INTO public.dedicated_book_chapters(book_id,position,title,text) VALUES('01010101-0101-4101-8101-010101010101',1,'Fixture insert','synthetic');
 RAISE EXCEPTION 'Unrelated insert allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.dedicated_book_chapters SET title='Synthetic tamper' WHERE book_id='01010101-0101-4101-8101-010101010101';
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>0 THEN RAISE EXCEPTION 'Unrelated update allowed'; END IF;
 DELETE FROM public.dedicated_book_chapters WHERE book_id='01010101-0101-4101-8101-010101010101';
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>0 THEN RAISE EXCEPTION 'Unrelated delete allowed'; END IF;
END$$;
SELECT 'PASS unrelated account cannot read/write chapters in other couple' AS result;
RESET ROLE;
SET ROLE anon;
DO $$BEGIN
 BEGIN PERFORM count(*) FROM public.dedicated_book_chapters;RAISE EXCEPTION 'Anonymous access allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END$$;
RESET ROLE;
SELECT 'PASS anonymous read denied' AS result;
DO $$BEGIN
 IF (SELECT count(*) FROM public.dedicated_book_chapters)<>3 THEN RAISE EXCEPTION 'Fixture chapters changed'; END IF;
 IF EXISTS(SELECT 1 FROM public.dedicated_book_chapters WHERE title='Synthetic tamper') THEN RAISE EXCEPTION 'Tampering persisted'; END IF;
END$$;
SELECT 'PASS final row counts and original data preserved' AS result;
