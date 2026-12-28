-- Candidate: validate, approve, then apply through the production SQL editor.
-- No rows modified by migration. Existing shared CRUD remains, author/history protected.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

DO $$
DECLARE t text; required text[];
BEGIN
 FOR t,required IN SELECT * FROM (VALUES
 ('couple_tasks',ARRAY['id','user_id','created_at','assigned_to','is_done','done_by','done_at']),
 ('trivia_questions',ARRAY['id','user_id','created_at','question','answer','guess','guessed_at','correct']),
 ('watchlist',ARRAY['id','user_id','created_at','title','kind','platform','watched','rating'])
 ) AS x(t,required)
 LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=t AND c.relkind='r' AND c.relrowsecurity)
    OR EXISTS(SELECT 1 FROM unnest(required) AS f(col) WHERE NOT EXISTS(
     SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=t AND c.column_name=f.col))
  THEN RAISE EXCEPTION 'Shared integrity: incompatible table %',t; END IF;
 END LOOP;
 IF to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('public.same_space(uuid)') IS NULL OR to_regprocedure('public.ne_guard_owner_v1()') IS NULL
 THEN RAISE EXCEPTION 'Shared integrity: prerequisite missing'; END IF;
END $$;
LOCK TABLE public.couple_tasks,public.trivia_questions,public.watchlist IN SHARE ROW EXCLUSIVE MODE;

-- Attribution and immutable IDs: mirror the existing Lumen owner guard.
REVOKE UPDATE ON public.trivia_questions,public.watchlist FROM PUBLIC,anon,authenticated;
REVOKE UPDATE(id,user_id,created_at) ON public.trivia_questions,public.watchlist FROM PUBLIC,anon,authenticated;
GRANT UPDATE(question,answer,guess,guessed_at,correct) ON public.trivia_questions TO authenticated;
GRANT UPDATE(title,kind,platform,watched,rating) ON public.watchlist TO authenticated;
DROP TRIGGER IF EXISTS ne_guard_owner_v1 ON public.trivia_questions;
CREATE TRIGGER ne_guard_owner_v1 BEFORE UPDATE ON public.trivia_questions FOR EACH ROW EXECUTE FUNCTION public.ne_guard_owner_v1();
DROP TRIGGER IF EXISTS ne_guard_owner_v1 ON public.watchlist;
CREATE TRIGGER ne_guard_owner_v1 BEFORE UPDATE ON public.watchlist FOR EACH ROW EXECUTE FUNCTION public.ne_guard_owner_v1();

-- Normal collaborative completion/reopen; only the actual actor and server clock
-- are recorded. A repeated update cannot rewrite existing completion history.
CREATE OR REPLACE FUNCTION public.ne_guard_task_completion_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE actor uuid := auth.uid();
BEGIN
 IF current_user <> 'authenticated' THEN RETURN NEW; END IF;
 IF actor IS NULL THEN RAISE EXCEPTION 'Identidad requerida' USING ERRCODE='42501'; END IF;
 IF (TG_OP='INSERT' OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to)
  AND NEW.assigned_to IS NOT NULL AND NOT coalesce(public.same_space(NEW.assigned_to),false) THEN
    RAISE EXCEPTION 'Asignación fuera de su espacio' USING ERRCODE='42501';
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.is_done THEN
   IF NEW.done_by IS NOT NULL AND NEW.done_by<>actor THEN RAISE EXCEPTION 'Autor de finalización inválido' USING ERRCODE='42501'; END IF;
   NEW.done_by:=actor; NEW.done_at:=clock_timestamp();
  ELSIF NEW.done_by IS NOT NULL OR NEW.done_at IS NOT NULL THEN
   RAISE EXCEPTION 'Tarea pendiente sin finalización' USING ERRCODE='42501';
  END IF;
 ELSIF NOT OLD.is_done AND NEW.is_done THEN
  IF NEW.done_by IS NOT NULL AND NEW.done_by<>actor THEN RAISE EXCEPTION 'Autor de finalización inválido' USING ERRCODE='42501'; END IF;
  NEW.done_by:=actor; NEW.done_at:=clock_timestamp();
 ELSIF OLD.is_done AND NOT NEW.is_done THEN
  NEW.done_by:=NULL; NEW.done_at:=NULL;
 ELSIF NEW.done_by IS DISTINCT FROM OLD.done_by OR NEW.done_at IS DISTINCT FROM OLD.done_at THEN
  RAISE EXCEPTION 'Historial de finalización inmutable' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ne_guard_task_completion_v1() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS ne_guard_task_completion_v1 ON public.couple_tasks;
CREATE TRIGGER ne_guard_task_completion_v1 BEFORE INSERT OR UPDATE ON public.couple_tasks FOR EACH ROW EXECUTE FUNCTION public.ne_guard_task_completion_v1();

-- A question starts ungraded; only the partner submits a first answer, only the
-- author judges it once. Question/answer remain unchanged after the first guess.
CREATE OR REPLACE FUNCTION public.ne_guard_trivia_integrity_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE actor uuid := auth.uid();
BEGIN
 IF current_user <> 'authenticated' THEN RETURN NEW; END IF;
 IF actor IS NULL THEN RAISE EXCEPTION 'Identidad requerida' USING ERRCODE='42501'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.guess IS NOT NULL OR NEW.guessed_at IS NOT NULL OR NEW.correct IS NOT NULL THEN
   RAISE EXCEPTION 'Pregunta nueva sin respuesta ni calificación' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
 END IF;
 IF NEW.question IS DISTINCT FROM OLD.question OR NEW.answer IS DISTINCT FROM OLD.answer THEN
  IF actor<>OLD.user_id OR OLD.guess IS NOT NULL OR OLD.correct IS NOT NULL THEN
   RAISE EXCEPTION 'La pregunta respondida no se altera' USING ERRCODE='42501';
  END IF;
 END IF;
 IF NEW.guess IS DISTINCT FROM OLD.guess THEN
  IF actor=OLD.user_id OR OLD.guess IS NOT NULL OR OLD.correct IS NOT NULL OR NEW.guess IS NULL OR btrim(NEW.guess)='' THEN
   RAISE EXCEPTION 'Solo la pareja puede responder una vez' USING ERRCODE='42501';
  END IF;
  NEW.guessed_at:=clock_timestamp();
 ELSIF NEW.guessed_at IS DISTINCT FROM OLD.guessed_at THEN
  RAISE EXCEPTION 'Fecha de respuesta inmutable' USING ERRCODE='42501';
 END IF;
 IF NEW.correct IS DISTINCT FROM OLD.correct THEN
  IF actor<>OLD.user_id OR OLD.guess IS NULL OR OLD.correct IS NOT NULL OR NEW.correct IS NULL THEN
   RAISE EXCEPTION 'Solo el autor califica una respuesta una vez' USING ERRCODE='42501';
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ne_guard_trivia_integrity_v1() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS ne_guard_trivia_integrity_v1 ON public.trivia_questions;
CREATE TRIGGER ne_guard_trivia_integrity_v1 BEFORE INSERT OR UPDATE ON public.trivia_questions FOR EACH ROW EXECUTE FUNCTION public.ne_guard_trivia_integrity_v1();

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['couple_tasks','trivia_questions','watchlist'] LOOP
  IF has_column_privilege('authenticated',format('public.%I',t),'id','UPDATE')
   OR has_column_privilege('authenticated',format('public.%I',t),'user_id','UPDATE')
   OR has_column_privilege('authenticated',format('public.%I',t),'created_at','UPDATE')
  THEN RAISE EXCEPTION 'Shared integrity privilege remains broad: %',t; END IF;
 END LOOP;
END $$;
COMMIT;
