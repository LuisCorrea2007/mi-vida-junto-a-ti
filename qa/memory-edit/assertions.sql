CREATE TABLE public.milestones (
  id uuid PRIMARY KEY, user_id uuid NOT NULL, title text NOT NULL, date date NOT NULL,
  description text, updated_at timestamptz NOT NULL
);
CREATE TABLE public.notes (
  id uuid PRIMARY KEY, user_id uuid NOT NULL, title text NOT NULL, is_favorite boolean NOT NULL,
  is_archived boolean NOT NULL
);
ALTER TABLE public.milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.milestones, public.notes TO authenticated;
CREATE POLICY milestones_select ON public.milestones FOR SELECT TO authenticated USING(true);
CREATE POLICY milestones_insert ON public.milestones FOR INSERT TO authenticated WITH CHECK(auth.uid()=user_id);
CREATE POLICY milestones_delete ON public.milestones FOR DELETE TO authenticated USING(auth.uid()=user_id);
-- Owner update/notes selects from repo appended by runner. Explicit anon grants mirror catalog; no anon policy.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.milestones TO anon;
