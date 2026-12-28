-- Coordinated with app: direct book metadata SELECT must omit dedication;
-- call ne_read_book_dedication_v1(p_book_id uuid) on opening.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.dedicated_books') AND relrowsecurity)
    OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.dedicated_book_chapters') AND relrowsecurity)
    OR to_regprocedure('public.same_space(uuid)') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN
      RAISE EXCEPTION 'book preflight: expected RLS tables and helpers';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication p JOIN pg_publication_rel r ON p.oid=r.prpubid WHERE p.pubname='supabase_realtime' AND NOT p.puballtables AND r.prrelid='public.dedicated_books'::regclass) THEN
    RAISE EXCEPTION 'book preflight: explicit publication entry absent';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_publication_tables WHERE schemaname='public' AND tablename='dedicated_books' AND pubname<>'supabase_realtime') THEN
    RAISE EXCEPTION 'book preflight: additional publication requires review';
  END IF;
END $$;
LOCK TABLE public.dedicated_books IN SHARE ROW EXCLUSIVE MODE;
REVOKE ALL ON public.dedicated_books FROM PUBLIC,anon;
REVOKE SELECT ON public.dedicated_books FROM authenticated;
REVOKE SELECT(dedication) ON public.dedicated_books FROM PUBLIC,anon,authenticated;
REVOKE TRUNCATE,TRIGGER,REFERENCES ON public.dedicated_books FROM authenticated;
GRANT SELECT(id,user_id,title,subtitle,author,cover_color,unlock_at,is_test,created_at,updated_at) ON public.dedicated_books TO authenticated;

CREATE FUNCTION public.ne_read_book_dedication_v1(p_book_id uuid) RETURNS text
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path='' AS $$
  SELECT b.dedication FROM public.dedicated_books b
  WHERE b.id=p_book_id AND auth.uid() IS NOT NULL
    AND (b.user_id=auth.uid() OR (public.same_space(b.user_id) AND b.unlock_at<=clock_timestamp()))
$$;
REVOKE ALL ON FUNCTION public.ne_read_book_dedication_v1(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ne_read_book_dedication_v1(uuid) TO authenticated;
-- Never stream book rows containing private dedication to clients. App uses
-- visible polling and focus refetch for metadata; no publication column-list assumptions.
ALTER PUBLICATION supabase_realtime DROP TABLE public.dedicated_books;

DO $$
BEGIN
  IF has_column_privilege('authenticated','public.dedicated_books','dedication','SELECT')
    OR has_column_privilege('anon','public.dedicated_books','dedication','SELECT')
    OR has_function_privilege('anon','public.ne_read_book_dedication_v1(uuid)','EXECUTE')
    OR EXISTS(SELECT 1 FROM pg_publication_tables WHERE schemaname='public' AND tablename='dedicated_books') THEN
    RAISE EXCEPTION 'book postflight: unmasked access still present';
  END IF;
END $$;
COMMIT;
