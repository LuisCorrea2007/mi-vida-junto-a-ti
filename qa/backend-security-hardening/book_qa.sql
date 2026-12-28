SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
INSERT INTO public.dedicated_books(id,user_id,title,dedication,unlock_at) VALUES
 ('51000000-0000-4000-8000-000000000001',auth.uid(),'synthetic cover','locked private synthetic',now()+interval '1 day'),
 ('51000000-0000-4000-8000-000000000002',auth.uid(),'synthetic open','unlocked private synthetic',now()-interval '1 day') RETURNING id;
INSERT INTO public.dedicated_book_chapters(book_id,position,title,text) VALUES
 ('51000000-0000-4000-8000-000000000001',0,'locked title','locked chapter'),
 ('51000000-0000-4000-8000-000000000002',0,'open title','open chapter');
DO $$ BEGIN
 IF public.ne_read_book_dedication_v1('51000000-0000-4000-8000-000000000001') IS DISTINCT FROM 'locked private synthetic' THEN RAISE EXCEPTION 'owner dedication failed'; END IF;
 IF (SELECT count(*) FROM public.dedicated_book_chapters)<>2 THEN RAISE EXCEPTION 'owner chapters failed'; END IF;
END $$;
\echo PASS owner create returning id, owner locked dedication + chapters
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
DO $$ BEGIN
 IF (SELECT count(id) FROM public.dedicated_books WHERE title LIKE 'synthetic%')<>2 THEN RAISE EXCEPTION 'metadata inaccessible'; END IF;
 BEGIN PERFORM dedication FROM public.dedicated_books; RAISE EXCEPTION 'direct secret select allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM id FROM public.dedicated_books WHERE dedication LIKE 'locked%'; RAISE EXCEPTION 'secret filter allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF public.ne_read_book_dedication_v1('51000000-0000-4000-8000-000000000001') IS NOT NULL THEN RAISE EXCEPTION 'lock leaked'; END IF;
 IF public.ne_read_book_dedication_v1('51000000-0000-4000-8000-000000000002') IS DISTINCT FROM 'unlocked private synthetic' THEN RAISE EXCEPTION 'unlocked failed'; END IF;
 IF (SELECT count(*) FROM public.dedicated_book_chapters)<>1 THEN RAISE EXCEPTION 'chapter lock failed'; END IF;
END $$;
\echo PASS partner safe metadata, secret direct/filter denied, locked RPC masked, unlocked RPC and chapter available
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
DO $$ BEGIN
 IF (SELECT count(id) FROM public.dedicated_books)<>0 THEN RAISE EXCEPTION 'outsider metadata leaked'; END IF;
 IF public.ne_read_book_dedication_v1('51000000-0000-4000-8000-000000000002') IS NOT NULL THEN RAISE EXCEPTION 'outsider deduction leaked'; END IF;
END $$;
\echo PASS outsider metadata/dedication hidden
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM public.ne_read_book_dedication_v1('51000000-0000-4000-8000-000000000002'); RAISE EXCEPTION 'anon RPC allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_publication_tables WHERE tablename='dedicated_books' AND schemaname='public') THEN RAISE EXCEPTION 'publication still leaking'; END IF;
 IF (SELECT dedication FROM public.dedicated_books WHERE id='51000000-0000-4000-8000-000000000001') IS DISTINCT FROM 'locked private synthetic' THEN RAISE EXCEPTION 'data changed'; END IF;
END $$;
\echo PASS anon RPC denied, publication excluded, physical content preserved
