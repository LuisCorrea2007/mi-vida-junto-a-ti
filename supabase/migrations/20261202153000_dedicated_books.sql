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

GRANT SELECT, INSERT, UPDATE, DELETE ON public.dedicated_books TO authenticated;
GRANT ALL ON public.dedicated_books TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dedicated_book_chapters TO authenticated;
GRANT ALL ON public.dedicated_book_chapters TO service_role;

ALTER TABLE public.dedicated_books ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Pareja puede ver libros dedicados"
ON public.dedicated_books FOR SELECT TO authenticated
USING (public.same_space(user_id));

CREATE POLICY "Cada quien crea sus libros dedicados"
ON public.dedicated_books FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Cada quien edita sus libros dedicados"
ON public.dedicated_books FOR UPDATE TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Cada quien borra sus libros dedicados"
ON public.dedicated_books FOR DELETE TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Dueno crea los capitulos"
ON public.dedicated_book_chapters FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.dedicated_books b
    WHERE b.id = book_id AND b.user_id = auth.uid()
  )
);

CREATE POLICY "Dueno edita los capitulos"
ON public.dedicated_book_chapters FOR UPDATE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.dedicated_books b
    WHERE b.id = book_id AND b.user_id = auth.uid()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.dedicated_books b
    WHERE b.id = book_id AND b.user_id = auth.uid()
  )
);

CREATE POLICY "Dueno borra los capitulos"
ON public.dedicated_book_chapters FOR DELETE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.dedicated_books b
    WHERE b.id = book_id AND b.user_id = auth.uid()
  )
);

CREATE POLICY "Pareja lee capitulos desbloqueados"
ON public.dedicated_book_chapters FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.dedicated_books b
    WHERE b.id = book_id
      AND (b.user_id = auth.uid() OR (public.same_space(b.user_id) AND b.unlock_at <= now()))
  )
);

CREATE TRIGGER dedicated_books_updated
BEFORE UPDATE ON public.dedicated_books
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER PUBLICATION supabase_realtime ADD TABLE public.dedicated_books;
ALTER PUBLICATION supabase_realtime ADD TABLE public.dedicated_book_chapters;
