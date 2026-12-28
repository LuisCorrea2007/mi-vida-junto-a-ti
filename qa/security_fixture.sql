CREATE ROLE authenticated;
CREATE ROLE anon;
CREATE ROLE service_role;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at=now(); RETURN NEW; END $$;
-- 1. Couple spaces
CREATE TABLE public.couples (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.couple_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.couples TO authenticated;
GRANT ALL ON public.couples TO service_role;
GRANT SELECT, INSERT, DELETE ON public.couple_members TO authenticated;
GRANT ALL ON public.couple_members TO service_role;

ALTER TABLE public.couples ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.couple_members ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER couples_updated BEFORE UPDATE ON public.couples
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2. Membership helpers (SECURITY DEFINER to avoid RLS recursion)
CREATE OR REPLACE FUNCTION public.my_couple_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT couple_id FROM public.couple_members WHERE user_id = auth.uid() LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.same_space(_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _user = auth.uid() OR EXISTS (
    SELECT 1
    FROM public.couple_members me
    JOIN public.couple_members other ON other.couple_id = me.couple_id
    WHERE me.user_id = auth.uid() AND other.user_id = _user
  )
$$;

REVOKE ALL ON FUNCTION public.my_couple_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.same_space(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_couple_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.same_space(uuid) TO authenticated;

-- couples / couple_members policies
CREATE POLICY couples_select ON public.couples FOR SELECT TO authenticated
  USING (id = public.my_couple_id() OR created_by = auth.uid());
CREATE POLICY couples_insert ON public.couples FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid());
CREATE POLICY couples_delete ON public.couples FOR DELETE TO authenticated
  USING (created_by = auth.uid());

CREATE POLICY couple_members_select ON public.couple_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR couple_id = public.my_couple_id());
CREATE POLICY couple_members_insert ON public.couple_members FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
CREATE POLICY couple_members_delete ON public.couple_members FOR DELETE TO authenticated
  USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.enforce_couple_capacity()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM public.couple_members WHERE couple_id = NEW.couple_id) >= 2 THEN
    RAISE EXCEPTION 'Este espacio ya tiene dos personas';
  END IF;
  RETURN NEW;
END; $$;

REVOKE ALL ON FUNCTION public.enforce_couple_capacity() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER couple_members_capacity BEFORE INSERT ON public.couple_members
  FOR EACH ROW EXECUTE FUNCTION public.enforce_couple_capacity();
CREATE TABLE public.deep_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL,
  question text NOT NULL,
  is_daily boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.deep_questions TO authenticated;
GRANT ALL ON public.deep_questions TO service_role;
ALTER TABLE public.deep_questions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deep_questions_select" ON public.deep_questions FOR SELECT TO authenticated USING (true);

CREATE POLICY "questions_select" ON public.deep_questions FOR SELECT TO authenticated USING (true);
ALTER TABLE public.deep_questions ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;

DROP POLICY IF EXISTS "deep_questions_insert_own" ON public.deep_questions;
CREATE POLICY "deep_questions_insert_own" ON public.deep_questions
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "deep_questions_delete_own" ON public.deep_questions;
CREATE POLICY "deep_questions_delete_own" ON public.deep_questions
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "deep_questions_update_own" ON public.deep_questions;
CREATE POLICY "deep_questions_update_own" ON public.deep_questions
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.deep_questions TO authenticated;
GRANT ALL ON public.deep_questions TO service_role;


INSERT INTO auth.users VALUES ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222'),('33333333-3333-4333-8333-333333333333'),('44444444-4444-4444-8444-444444444444'),('55555555-5555-4555-8555-555555555555'),('66666666-6666-4666-8666-666666666666'),('77777777-7777-4777-8777-777777777777'),('88888888-8888-4888-8888-888888888888');
INSERT INTO public.couples(id,code,created_by) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','legacy-pair','11111111-1111-4111-8111-111111111111');
INSERT INTO public.couple_members(couple_id,user_id) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111'),('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222');
INSERT INTO public.deep_questions(category,question,user_id) VALUES ('qa','private synthetic','11111111-1111-4111-8111-111111111111'),('qa','public synthetic',NULL);
-- A legacy inconsistent space is intentionally preserved, not silently repaired.
INSERT INTO auth.users VALUES ('99999999-9999-4999-8999-999999999999'),('99999999-9999-4999-8999-999999999998'),('99999999-9999-4999-8999-999999999997');
INSERT INTO public.couples(id,code,created_by) VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','legacy-overfull','99999999-9999-4999-8999-999999999999');
ALTER TABLE public.couple_members DISABLE TRIGGER couple_members_capacity;
INSERT INTO public.couple_members(couple_id,user_id) VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','99999999-9999-4999-8999-999999999999'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','99999999-9999-4999-8999-999999999998'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','99999999-9999-4999-8999-999999999997');
ALTER TABLE public.couple_members ENABLE TRIGGER couple_members_capacity;
