-- Install exactly four previously absent tables for Nuestro Mundo and Libros.
-- This script is atomic, fail-closed and creates no user/content rows.
-- It never drops, replaces, rewrites or alters existing tables/functions.
-- Only the existing supabase_realtime publication receives new table entries.
BEGIN;

DO $preflight$
DECLARE
  relation_name text;
  helper_name text;
BEGIN
  IF to_regclass('auth.users') IS NULL OR to_regclass('public.couples') IS NULL
     OR to_regclass('public.couple_members') IS NULL THEN
    RAISE EXCEPTION 'ne_install_preflight: required auth/couple tables absent';
  END IF;
  FOREACH relation_name IN ARRAY ARRAY[
    'public.couple_worlds','public.couple_world_players',
    'public.dedicated_books','public.dedicated_book_chapters'
  ] LOOP
    IF to_regclass(relation_name) IS NOT NULL THEN
      RAISE EXCEPTION 'ne_install_preflight: target already exists: %', relation_name;
    END IF;
  END LOOP;
  IF to_regrole('authenticated') IS NULL OR to_regrole('anon') IS NULL
     OR to_regrole('service_role') IS NULL THEN
    RAISE EXCEPTION 'ne_install_preflight: required Supabase roles absent';
  END IF;
  FOREACH helper_name IN ARRAY ARRAY[
    'auth.uid()','public.my_couple_id()','public.same_space(uuid)',
    'public.update_updated_at_column()'
  ] LOOP
    IF to_regprocedure(helper_name) IS NULL THEN
      RAISE EXCEPTION 'ne_install_preflight: required helper absent: %', helper_name;
    END IF;
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('auth.uid()')
      AND prorettype='uuid'::regtype
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.my_couple_id()')
      AND prorettype='uuid'::regtype AND prosecdef
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.same_space(uuid)')
      AND prorettype='boolean'::regtype AND prosecdef
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.update_updated_at_column()')
      AND prorettype='trigger'::regtype
  ) THEN
    RAISE EXCEPTION 'ne_install_preflight: helper return type/security differs from expected';
  END IF;
  IF NOT has_function_privilege('authenticated','auth.uid()','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.my_couple_id()','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.same_space(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'ne_install_preflight: authenticated role cannot use required policy helpers';
  END IF;
  IF to_regprocedure('public.ne_game_touch_updated_at_v1()') IS NOT NULL THEN
    RAISE EXCEPTION 'ne_install_preflight: new timestamp helper name already exists';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime' AND NOT puballtables
  ) OR EXISTS (
    SELECT 1 FROM pg_publication_namespace pn
    JOIN pg_publication p ON p.oid=pn.pnpubid
    JOIN pg_namespace n ON n.oid=pn.pnnspid
    WHERE p.pubname='supabase_realtime' AND n.nspname='public'
  ) THEN
    RAISE EXCEPTION 'ne_install_preflight: expected explicit-table supabase_realtime publication absent';
  END IF;
END
$preflight$;

CREATE TABLE public.couple_worlds (
  couple_id uuid PRIMARY KEY REFERENCES public.couples(id) ON DELETE CASCADE,
  world jsonb NOT NULL DEFAULT '{"name":"Nuestro jardín","furniture":{}}'::jsonb,
  updated_by uuid NOT NULL REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT world_document_size CHECK (octet_length(world::text) <= 30000),
  CONSTRAINT world_document_object CHECK (jsonb_typeof(world) = 'object')
);

CREATE TABLE public.couple_world_players (
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scene text NOT NULL CHECK(scene IN ('garden','home')),
  skin text NOT NULL CHECK(skin IN ('rose','mint','lavender','gold')),
  name text NOT NULL DEFAULT 'Mi amor' CHECK(char_length(name) BETWEEN 1 AND 32),
  x smallint NOT NULL CHECK(x BETWEEN 0 AND 27),
  y smallint NOT NULL CHECK(y BETWEEN 0 AND 19),
  updated_at timestamptz NOT NULL DEFAULT now(),
  hair text NOT NULL DEFAULT 'short',
  emote text,
  emote_at timestamptz,
  PRIMARY KEY(couple_id,user_id),
  CONSTRAINT couple_world_players_hair_check CHECK (hair IN ('short','long','curly','cap')),
  CONSTRAINT couple_world_players_emote_check CHECK (emote IS NULL OR emote IN ('heart','wave','dance'))
);
CREATE INDEX couple_world_players_updated_idx
  ON public.couple_world_players(couple_id,updated_at DESC);

CREATE TABLE public.dedicated_books (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  subtitle text NOT NULL DEFAULT '',
  dedication text NOT NULL DEFAULT '',
  author text NOT NULL DEFAULT '',
  cover_color text NOT NULL DEFAULT 'rose',
  unlock_at timestamptz NOT NULL,
  is_test boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dedicated_books_title_check CHECK (char_length(title) BETWEEN 1 AND 120)
);

CREATE TABLE public.dedicated_book_chapters (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  book_id uuid NOT NULL REFERENCES public.dedicated_books(id) ON DELETE CASCADE,
  position integer NOT NULL,
  title text NOT NULL,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dedicated_book_chapters_position_check CHECK (position >= 0),
  CONSTRAINT dedicated_book_chapters_unique UNIQUE (book_id, position)
);

-- Enable row-level security for every new table before granting client access.
ALTER TABLE public.couple_worlds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.couple_world_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dedicated_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dedicated_book_chapters ENABLE ROW LEVEL SECURITY;

-- Strip inherited/default API privileges on these NEW tables; then grant only needed CRUD.
REVOKE ALL ON TABLE public.couple_worlds, public.couple_world_players,
  public.dedicated_books, public.dedicated_book_chapters
  FROM PUBLIC, anon, authenticated, service_role;

-- Worlds: membership scoped; updates must identify the authenticated editor.
CREATE POLICY couple_world_select ON public.couple_worlds
  FOR SELECT TO authenticated USING (couple_id = public.my_couple_id());
CREATE POLICY couple_world_insert ON public.couple_worlds
  FOR INSERT TO authenticated
  WITH CHECK (couple_id = public.my_couple_id() AND updated_by = auth.uid());
CREATE POLICY couple_world_update ON public.couple_worlds
  FOR UPDATE TO authenticated
  USING (couple_id = public.my_couple_id())
  WITH CHECK (couple_id = public.my_couple_id() AND updated_by = auth.uid());

-- Avatars: member reads only within their space, writes only their own player row.
CREATE POLICY couple_world_players_select ON public.couple_world_players
  FOR SELECT TO authenticated USING (couple_id = public.my_couple_id());
CREATE POLICY couple_world_players_insert ON public.couple_world_players
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND couple_id = public.my_couple_id());
CREATE POLICY couple_world_players_update ON public.couple_world_players
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND couple_id = public.my_couple_id())
  WITH CHECK (user_id = auth.uid() AND couple_id = public.my_couple_id());
CREATE POLICY couple_world_players_delete ON public.couple_world_players
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() AND couple_id = public.my_couple_id());

-- Books: original app exposes cover metadata to the current partner while locked.
-- Only the owner can change the book. Chapter content is inaccessible to the
-- partner until the server-side unlock time, even via direct REST requests.
CREATE POLICY "Pareja puede ver libros dedicados" ON public.dedicated_books
  FOR SELECT TO authenticated USING (public.same_space(user_id));
CREATE POLICY "Cada quien crea sus libros dedicados" ON public.dedicated_books
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Cada quien edita sus libros dedicados" ON public.dedicated_books
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Cada quien borra sus libros dedicados" ON public.dedicated_books
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "Dueno crea los capitulos" ON public.dedicated_book_chapters
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM public.dedicated_books b
      WHERE b.id = book_id AND b.user_id = auth.uid())
  );
CREATE POLICY "Dueno edita los capitulos" ON public.dedicated_book_chapters
  FOR UPDATE TO authenticated USING (
    EXISTS (SELECT 1 FROM public.dedicated_books b
      WHERE b.id = book_id AND b.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.dedicated_books b
      WHERE b.id = book_id AND b.user_id = auth.uid())
  );
CREATE POLICY "Dueno borra los capitulos" ON public.dedicated_book_chapters
  FOR DELETE TO authenticated USING (
    EXISTS (SELECT 1 FROM public.dedicated_books b
      WHERE b.id = book_id AND b.user_id = auth.uid())
  );
CREATE POLICY "Pareja lee capitulos desbloqueados" ON public.dedicated_book_chapters
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.dedicated_books b
      WHERE b.id = book_id
      AND (b.user_id = auth.uid() OR (public.same_space(b.user_id) AND b.unlock_at <= now())))
  );

-- Timestamp is server-side, including inserts, not trustable client input.
CREATE FUNCTION public.ne_game_touch_updated_at_v1()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $body$
BEGIN
  NEW.updated_at = clock_timestamp();
  RETURN NEW;
END
$body$;
REVOKE ALL ON FUNCTION public.ne_game_touch_updated_at_v1() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER couple_world_touch BEFORE INSERT OR UPDATE ON public.couple_worlds
  FOR EACH ROW EXECUTE FUNCTION public.ne_game_touch_updated_at_v1();
CREATE TRIGGER world_presence_touch BEFORE INSERT OR UPDATE ON public.couple_world_players
  FOR EACH ROW EXECUTE FUNCTION public.ne_game_touch_updated_at_v1();
CREATE TRIGGER dedicated_books_updated BEFORE UPDATE ON public.dedicated_books
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

GRANT SELECT, INSERT, UPDATE ON public.couple_worlds TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.couple_world_players,
  public.dedicated_books, public.dedicated_book_chapters TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.couple_worlds, public.couple_world_players,
  public.dedicated_books, public.dedicated_book_chapters TO service_role;

-- The existing frontend subscribes to both world tables and dedicated_books.
-- No chapter subscription exists; omit private chapter content from publication.
ALTER PUBLICATION supabase_realtime ADD TABLE
  public.couple_worlds, public.couple_world_players, public.dedicated_books;

-- Postconditions within the same transaction.
DO $postflight$
BEGIN
  IF (
    SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity
      AND c.relname IN ('couple_worlds','couple_world_players','dedicated_books','dedicated_book_chapters')
  ) <> 4 THEN RAISE EXCEPTION 'ne_install_postflight: RLS missing'; END IF;
  IF (
    SELECT count(*) FROM pg_policies WHERE schemaname='public'
      AND tablename IN ('couple_worlds','couple_world_players','dedicated_books','dedicated_book_chapters')
  ) <> 15 THEN RAISE EXCEPTION 'ne_install_postflight: policy count unexpected'; END IF;
  IF (
    SELECT count(*) FROM pg_publication_tables WHERE pubname='supabase_realtime'
      AND schemaname='public' AND tablename IN ('couple_worlds','couple_world_players','dedicated_books')
  ) <> 3 OR EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime'
      AND schemaname='public' AND tablename='dedicated_book_chapters'
  ) THEN RAISE EXCEPTION 'ne_install_postflight: publication differs'; END IF;
END
$postflight$;

COMMIT;
