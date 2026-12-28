\set ON_ERROR_STOP on
DO $$BEGIN
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity
   AND c.relname IN ('couple_worlds','couple_world_players','dedicated_books','dedicated_book_chapters'))<>4
 THEN RAISE EXCEPTION 'expected four protected tables'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('couple_worlds','couple_world_players','dedicated_books','dedicated_book_chapters'))<>15
 THEN RAISE EXCEPTION 'expected 15 exact policies'; END IF;
 IF (SELECT count(*) FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public'
 AND tablename IN ('couple_worlds','couple_world_players','dedicated_books','dedicated_book_chapters'))<>3
 OR EXISTS(SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='dedicated_book_chapters')
 THEN RAISE EXCEPTION 'publication incorrect'; END IF;
 IF has_table_privilege('anon','public.couple_worlds','SELECT')
 OR has_table_privilege('anon','public.couple_world_players','SELECT')
 OR has_table_privilege('anon','public.dedicated_books','SELECT')
 OR has_table_privilege('anon','public.dedicated_book_chapters','SELECT')
 OR has_table_privilege('authenticated','public.couple_worlds','DELETE')
 OR has_table_privilege('authenticated','public.dedicated_books','TRUNCATE')
 OR has_function_privilege('authenticated','public.ne_game_touch_updated_at_v1()','EXECUTE')
 THEN RAISE EXCEPTION 'excess privileges'; END IF;
 IF (SELECT count(*) FROM public.couple_worlds)<>0 OR (SELECT count(*) FROM public.couple_world_players)<>0
 OR (SELECT count(*) FROM public.dedicated_books)<>0 OR (SELECT count(*) FROM public.dedicated_book_chapters)<>0
 THEN RAISE EXCEPTION 'deployment unexpectedly inserted rows'; END IF;
END$$;
SELECT 'PASS exact four protected empty tables, 15 strict policies, 3 needed realtime entries, no excess privileges' AS result;
