-- Privacy repair. Existing spaces and memories are preserved.
-- Existing legacy codes intentionally stop working until a member issues a new one.
BEGIN;
ALTER TABLE public.couples ADD COLUMN IF NOT EXISTS invite_expires_at timestamptz;
UPDATE public.couples SET invite_expires_at=NULL;

-- Prevent direct unaudited joining or orphan creation through PostgREST.
REVOKE INSERT ON public.couple_members FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.couples FROM authenticated, anon;
DROP POLICY IF EXISTS couple_members_insert ON public.couple_members;
DROP POLICY IF EXISTS couples_insert ON public.couples;
DROP POLICY IF EXISTS couples_delete ON public.couples;
DROP POLICY IF EXISTS couples_select ON public.couples;
CREATE POLICY couples_select ON public.couples FOR SELECT TO authenticated USING (id=public.my_couple_id());

-- Over-capacity legacy spaces are quarantined from shared reads; no member is deleted.
CREATE OR REPLACE FUNCTION public.my_couple_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.couple_id FROM public.couple_members m
 WHERE m.user_id=auth.uid() AND
 (SELECT count(*) FROM public.couple_members x WHERE x.couple_id=m.couple_id)<=2 LIMIT 1;
$$;
CREATE OR REPLACE FUNCTION public.same_space(_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT _user=auth.uid() OR EXISTS (
 SELECT 1 FROM public.couple_members other
 WHERE other.user_id=_user AND other.couple_id=public.my_couple_id());
$$;
REVOKE ALL ON FUNCTION public.my_couple_id(), public.same_space(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.my_couple_id(), public.same_space(uuid) TO authenticated;

-- The trigger checks physical membership, not the joining user's RLS-filtered view.
-- Lock the parent row to serialize membership checks even from trusted admin paths.
CREATE OR REPLACE FUNCTION public.enforce_couple_capacity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM 1 FROM public.couples WHERE id=NEW.couple_id FOR UPDATE;
 IF NOT FOUND OR (SELECT count(*) FROM public.couple_members WHERE couple_id=NEW.couple_id)>=2 THEN
   RAISE EXCEPTION 'space_unavailable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enforce_couple_capacity() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.create_couple_space()
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); space uuid;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.couple_members WHERE user_id=actor) THEN RAISE EXCEPTION 'already_linked' USING ERRCODE='23505'; END IF;
 INSERT INTO public.couples(code,created_by,invite_expires_at)
 VALUES(gen_random_uuid()::text,actor,NULL) RETURNING id INTO space;
 INSERT INTO public.couple_members(couple_id,user_id) VALUES(space,actor);
 RETURN space;
END $$;

CREATE OR REPLACE FUNCTION public.issue_couple_invite()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); space uuid; invite text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE='42501'; END IF;
 SELECT couple_id INTO space FROM public.couple_members WHERE user_id=actor;
 PERFORM 1 FROM public.couples WHERE id=space FOR UPDATE;
 IF NOT FOUND OR (SELECT count(*) FROM public.couple_members WHERE couple_id=space)<>1
 OR NOT EXISTS(SELECT 1 FROM public.couple_members WHERE couple_id=space AND user_id=actor)
 THEN RAISE EXCEPTION 'space_unavailable' USING ERRCODE='42501'; END IF;
 invite:=gen_random_uuid()::text;
 UPDATE public.couples SET code=invite,invite_expires_at=clock_timestamp()+interval '24 hours' WHERE id=space;
 RETURN invite;
END $$;

CREATE OR REPLACE FUNCTION public.join_couple_space(invite_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); space uuid;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE='42501'; END IF;
 IF invite_code IS NULL OR invite_code !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
   RAISE EXCEPTION 'invite_unavailable' USING ERRCODE='22023';
 END IF;
 IF EXISTS(SELECT 1 FROM public.couple_members WHERE user_id=actor) THEN RAISE EXCEPTION 'already_linked' USING ERRCODE='23505'; END IF;
 SELECT id INTO space FROM public.couples WHERE code=lower(invite_code) AND invite_expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.couples WHERE id=space AND code=lower(invite_code) AND invite_expires_at>clock_timestamp())
 OR (SELECT count(*) FROM public.couple_members WHERE couple_id=space)<>1
 THEN RAISE EXCEPTION 'invite_unavailable' USING ERRCODE='42501'; END IF;
 INSERT INTO public.couple_members(couple_id,user_id) VALUES(space,actor);
 UPDATE public.couples SET code=gen_random_uuid()::text,invite_expires_at=NULL WHERE id=space;
 RETURN space;
END $$;
REVOKE ALL ON FUNCTION public.create_couple_space(), public.issue_couple_invite(), public.join_couple_space(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_couple_space(), public.issue_couple_invite(), public.join_couple_space(text) TO authenticated;

-- No client-authored private questions should flow to a different pair.
DROP POLICY IF EXISTS questions_select ON public.deep_questions;
DROP POLICY IF EXISTS deep_questions_select ON public.deep_questions;
DROP POLICY IF EXISTS deep_questions_select_scoped ON public.deep_questions;
CREATE POLICY deep_questions_select_scoped ON public.deep_questions FOR SELECT TO authenticated
USING (user_id IS NULL OR public.same_space(user_id));
COMMIT;
