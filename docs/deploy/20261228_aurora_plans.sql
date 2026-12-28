-- Aurora shared plans: no rows backfilled, deleted, reassigned, or transformed.
-- Existing table/column names must match generated source types. Run before
-- frontend release, after backup and synthetic QA. Can rerun; all DDL atomic.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $$
DECLARE t text; cols text[];
BEGIN
  FOR t,cols IN SELECT * FROM (VALUES
    ('events',ARRAY['id','user_id','created_at','updated_at','title','is_recurring','recurrence_rule','reminder_minutes','time','date','location','description','category','countdown_enabled']),
    ('event_responses',ARRAY['id','user_id','created_at','event_id','response_status']),
    ('couple_tasks',ARRAY['id','user_id','created_at','updated_at','assigned_to','is_done','done_by','done_at','title','category','due_date','repeat_rule']),
    ('couple_goals',ARRAY['id','user_id','created_at','updated_at','title','target_amount','currency','description','emoji','deadline','is_completed']),
    ('goal_contributions',ARRAY['id','user_id','created_at','goal_id','amount','note'])
  ) x(t,cols)
  LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=t AND c.relkind='r' AND c.relrowsecurity)
       OR EXISTS(SELECT 1 FROM unnest(cols) f(col) WHERE NOT EXISTS(SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=t AND c.column_name=f.col))
    THEN RAISE EXCEPTION 'Aurora schema incompatible: %',t; END IF;
  END LOOP;
  IF to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('public.same_space(uuid)') IS NULL THEN RAISE EXCEPTION 'Identity helper missing'; END IF;
END $$;
LOCK TABLE public.events,public.event_responses,public.couple_tasks,public.couple_goals,public.goal_contributions IN SHARE ROW EXCLUSIVE MODE;

-- Preserve historical response rows. Ambiguous duplicate legacy data is an explicit
-- migration blocker, not a reason to erase an old plan response.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.event_responses GROUP BY event_id,user_id HAVING count(*)>1) THEN
   RAISE EXCEPTION 'Aurora: duplicate historical responses; review without deleting history';
 END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS ne_aurora_event_responses_pair ON public.event_responses(event_id,user_id);

-- Restrictive policies intersect existing permissive ones; they prevent even
-- a permissive legacy policy from admitting outsider reads/writes.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['events','couple_tasks','couple_goals'] LOOP
   EXECUTE format('DROP POLICY IF EXISTS ne_aurora_scope ON public.%I',t);
   EXECUTE format('CREATE POLICY ne_aurora_scope ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.same_space(user_id)) WITH CHECK (public.same_space(user_id))',t);
   EXECUTE format('DROP POLICY IF EXISTS ne_aurora_delete_owner ON public.%I',t);
   EXECUTE format('CREATE POLICY ne_aurora_delete_owner ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (auth.uid()=user_id)',t);
   EXECUTE format('DROP POLICY IF EXISTS ne_aurora_insert_owner ON public.%I',t);
   EXECUTE format('CREATE POLICY ne_aurora_insert_owner ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (auth.uid()=user_id)',t);
 END LOOP;
END $$;

-- Explicit collaborative editing policies for task and goal; owner-only event
-- editing remains, to avoid invalidating someone else's proposed event unilaterally.
DROP POLICY IF EXISTS ne_aurora_task_edit ON public.couple_tasks;
CREATE POLICY ne_aurora_task_edit ON public.couple_tasks FOR UPDATE TO authenticated USING(public.same_space(user_id)) WITH CHECK(public.same_space(user_id));
DROP POLICY IF EXISTS ne_aurora_goal_edit ON public.couple_goals;
CREATE POLICY ne_aurora_goal_edit ON public.couple_goals FOR UPDATE TO authenticated USING(public.same_space(user_id)) WITH CHECK(public.same_space(user_id));
DROP POLICY IF EXISTS ne_aurora_event_owner_update ON public.events;
CREATE POLICY ne_aurora_event_owner_update ON public.events AS RESTRICTIVE FOR UPDATE TO authenticated USING(auth.uid()=user_id) WITH CHECK(auth.uid()=user_id);

DROP POLICY IF EXISTS ne_aurora_response_scope ON public.event_responses;
CREATE POLICY ne_aurora_response_scope ON public.event_responses AS RESTRICTIVE FOR ALL TO authenticated
 USING (public.same_space(user_id) AND EXISTS(SELECT 1 FROM public.events e WHERE e.id=event_id AND public.same_space(e.user_id)))
 WITH CHECK (public.same_space(user_id) AND EXISTS(SELECT 1 FROM public.events e WHERE e.id=event_id AND public.same_space(e.user_id)));
DROP POLICY IF EXISTS ne_aurora_contribution_scope ON public.goal_contributions;
CREATE POLICY ne_aurora_contribution_scope ON public.goal_contributions AS RESTRICTIVE FOR ALL TO authenticated
 USING (public.same_space(user_id) AND EXISTS(SELECT 1 FROM public.couple_goals g WHERE g.id=goal_id AND public.same_space(g.user_id)))
 WITH CHECK (public.same_space(user_id) AND EXISTS(SELECT 1 FROM public.couple_goals g WHERE g.id=goal_id AND public.same_space(g.user_id)));
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['event_responses','goal_contributions'] LOOP
  EXECUTE format('DROP POLICY IF EXISTS ne_aurora_actor_insert ON public.%I',t);
  EXECUTE format('CREATE POLICY ne_aurora_actor_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(auth.uid()=user_id)',t);
  EXECUTE format('DROP POLICY IF EXISTS ne_aurora_actor_update ON public.%I',t);
  EXECUTE format('CREATE POLICY ne_aurora_actor_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING(auth.uid()=user_id) WITH CHECK(auth.uid()=user_id)',t);
  EXECUTE format('DROP POLICY IF EXISTS ne_aurora_actor_delete ON public.%I',t);
  EXECUTE format('CREATE POLICY ne_aurora_actor_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING(auth.uid()=user_id)',t);
 END LOOP;
END $$;

-- Column grants stop broad UPDATE/DDL. Keep client completion fields writable
-- during compatibility with the currently deployed UI; trigger below overwrites
-- timestamps and allows only the actual authenticated actor.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['events','event_responses','couple_tasks','couple_goals','goal_contributions'] LOOP
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon',t);
  EXECUTE format('REVOKE UPDATE,TRUNCATE,TRIGGER,REFERENCES ON public.%I FROM authenticated',t);
  EXECUTE format('REVOKE UPDATE(id,user_id,created_at) ON public.%I FROM authenticated',t);
 END LOOP;
END $$;
REVOKE UPDATE(updated_at) ON public.events,public.couple_tasks,public.couple_goals FROM authenticated;
REVOKE UPDATE(goal_id,amount,note) ON public.goal_contributions FROM authenticated;
GRANT UPDATE(title,description,date,time,location,category,countdown_enabled,is_recurring,recurrence_rule,reminder_minutes) ON public.events TO authenticated;
GRANT UPDATE(title,category,assigned_to,due_date,repeat_rule,is_done,done_by,done_at) ON public.couple_tasks TO authenticated;
GRANT UPDATE(title,description,emoji,target_amount,currency,deadline,is_completed) ON public.couple_goals TO authenticated;
-- The UPSERT conflict target includes event_id/user_id; allow no-op column
-- assignments only (immutable key checked in trigger), required by PostgREST.
GRANT UPDATE(event_id,user_id,response_status) ON public.event_responses TO authenticated;

CREATE OR REPLACE FUNCTION public.ne_aurora_plan_stamp_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
  RAISE EXCEPTION 'Immutable identity' USING ERRCODE='42501';
 END IF;
 NEW.updated_at:=clock_timestamp();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ne_aurora_plan_stamp_v1() FROM PUBLIC,anon,authenticated;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['events','couple_goals','couple_tasks'] LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS zz_ne_aurora_stamp ON public.%I',t);
  EXECUTE format('CREATE TRIGGER zz_ne_aurora_stamp BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.ne_aurora_plan_stamp_v1()',t);
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.ne_guard_task_completion_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();
BEGIN
 IF current_user<>'authenticated' THEN RETURN NEW; END IF;
 IF actor IS NULL THEN RAISE EXCEPTION 'Identity required' USING ERRCODE='42501'; END IF;
 IF (TG_OP='INSERT' OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to)
   AND NEW.assigned_to IS NOT NULL AND NOT coalesce(public.same_space(NEW.assigned_to),false) THEN
   RAISE EXCEPTION 'Assignment outside space' USING ERRCODE='42501';
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.is_done THEN
   IF NEW.done_by IS NOT NULL AND NEW.done_by<>actor THEN RAISE EXCEPTION 'Invalid actor' USING ERRCODE='42501'; END IF;
   NEW.done_by:=actor;NEW.done_at:=clock_timestamp();
  ELSIF NEW.done_by IS NOT NULL OR NEW.done_at IS NOT NULL THEN RAISE EXCEPTION 'Pending task has completion' USING ERRCODE='42501';
  END IF;
 ELSIF NOT OLD.is_done AND NEW.is_done THEN
  IF NEW.done_by IS NOT NULL AND NEW.done_by<>actor THEN RAISE EXCEPTION 'Invalid actor' USING ERRCODE='42501'; END IF;
  NEW.done_by:=actor;NEW.done_at:=clock_timestamp();
 ELSIF OLD.is_done AND NOT NEW.is_done THEN
  NEW.done_by:=NULL;NEW.done_at:=NULL;
 ELSIF NEW.done_by IS DISTINCT FROM OLD.done_by OR NEW.done_at IS DISTINCT FROM OLD.done_at THEN
  RAISE EXCEPTION 'Immutable completion history' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ne_guard_task_completion_v1() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS ne_guard_task_completion_v1 ON public.couple_tasks;
CREATE TRIGGER ne_guard_task_completion_v1 BEFORE INSERT OR UPDATE ON public.couple_tasks FOR EACH ROW EXECUTE FUNCTION public.ne_guard_task_completion_v1();

CREATE OR REPLACE FUNCTION public.ne_aurora_event_fields_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.is_recurring IS DISTINCT FROM OLD.is_recurring OR NEW.recurrence_rule IS DISTINCT FROM OLD.recurrence_rule THEN
   IF (NEW.is_recurring AND (NEW.recurrence_rule IS NULL OR NEW.recurrence_rule NOT IN ('FREQ=DAILY','FREQ=WEEKLY','FREQ=MONTHLY','FREQ=YEARLY')))
      OR (NOT NEW.is_recurring AND NEW.recurrence_rule IS NOT NULL) THEN
     RAISE EXCEPTION 'Invalid recurrence' USING ERRCODE='23514';
   END IF;
 END IF;
 IF TG_OP='INSERT' OR NEW.reminder_minutes IS DISTINCT FROM OLD.reminder_minutes OR NEW.time IS DISTINCT FROM OLD.time THEN
  IF NEW.reminder_minutes IS NOT NULL AND (NEW.reminder_minutes NOT IN (0,5,15,30,60,1440) OR (NEW.reminder_minutes>0 AND NEW.time IS NULL)) THEN
   RAISE EXCEPTION 'Invalid reminder' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ne_aurora_event_fields_v1() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS ne_aurora_event_fields ON public.events;
CREATE TRIGGER ne_aurora_event_fields BEFORE INSERT OR UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION public.ne_aurora_event_fields_v1();

CREATE OR REPLACE FUNCTION public.ne_aurora_response_fields_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.event_id IS DISTINCT FROM OLD.event_id OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
   RAISE EXCEPTION 'Immutable response identity' USING ERRCODE='42501';
 END IF;
 IF (TG_OP='INSERT' OR NEW.response_status IS DISTINCT FROM OLD.response_status) AND NEW.response_status NOT IN ('aceptada','rechazada','pendiente') THEN
   RAISE EXCEPTION 'Invalid response status' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ne_aurora_response_fields_v1() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS ne_aurora_response_fields ON public.event_responses;
CREATE TRIGGER ne_aurora_response_fields BEFORE INSERT OR UPDATE ON public.event_responses FOR EACH ROW EXECUTE FUNCTION public.ne_aurora_response_fields_v1();

CREATE OR REPLACE FUNCTION public.ne_aurora_positive_saving_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.amount IS NULL OR NEW.amount<=0 OR NEW.amount::text IN ('NaN','Infinity','-Infinity') THEN
  RAISE EXCEPTION 'Invalid amount' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ne_aurora_positive_saving_v1() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS ne_aurora_positive_saving ON public.goal_contributions;
CREATE TRIGGER ne_aurora_positive_saving BEFORE INSERT ON public.goal_contributions FOR EACH ROW EXECUTE FUNCTION public.ne_aurora_positive_saving_v1();
COMMIT;
