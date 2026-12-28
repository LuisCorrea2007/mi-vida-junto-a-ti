-- Existing qa/security_fixture.sql contains the synthetic member pair and outsider.
CREATE TABLE public.events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES auth.users(id),title text NOT NULL,description text,date date NOT NULL,time time,location text,category text NOT NULL DEFAULT 'romantica',countdown_enabled boolean DEFAULT true,is_recurring boolean NOT NULL DEFAULT false,recurrence_rule text,reminder_minutes integer,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
CREATE TABLE public.event_responses(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,user_id uuid NOT NULL REFERENCES auth.users(id),response_status text NOT NULL,created_at timestamptz DEFAULT now());
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_responses ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON events,event_responses TO authenticated;
CREATE POLICY events_select ON events FOR SELECT TO authenticated USING(public.same_space(user_id));
CREATE POLICY events_insert ON events FOR INSERT TO authenticated WITH CHECK(auth.uid()=user_id);
CREATE POLICY events_update ON events FOR UPDATE TO authenticated USING(auth.uid()=user_id) WITH CHECK(auth.uid()=user_id);
CREATE POLICY events_delete ON events FOR DELETE TO authenticated USING(auth.uid()=user_id);
CREATE POLICY event_responses_select ON event_responses FOR SELECT TO authenticated USING(public.same_space(user_id));
CREATE POLICY event_responses_insert ON event_responses FOR INSERT TO authenticated WITH CHECK(auth.uid()=user_id);
CREATE POLICY event_responses_update ON event_responses FOR UPDATE TO authenticated USING(auth.uid()=user_id) WITH CHECK(auth.uid()=user_id);
CREATE POLICY event_responses_delete ON event_responses FOR DELETE TO authenticated USING(auth.uid()=user_id);
INSERT INTO events(id,user_id,title,date,time,is_recurring,recurrence_rule,reminder_minutes) VALUES
 ('10000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','Plan uno','2026-12-28','16:00',true,'FREQ=WEEKLY',30),
 ('10000000-0000-4000-8000-000000000003','33333333-3333-4333-8333-333333333333','Plan ajeno','2026-12-28','16:00',false,NULL,NULL);
INSERT INTO couple_tasks(id,user_id,title) VALUES
 ('20000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','Tarea uno'),
 ('20000000-0000-4000-8000-000000000003','33333333-3333-4333-8333-333333333333','Tarea ajena');
INSERT INTO couple_goals(id,user_id,title) VALUES
 ('30000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','Meta uno'),
 ('30000000-0000-4000-8000-000000000003','33333333-3333-4333-8333-333333333333','Meta ajena');
-- Preserve legacy inconsistent cross-parent rows but prevent either account from reading them.
INSERT INTO goal_contributions(id,goal_id,user_id,amount) VALUES
 ('40000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000003','22222222-2222-4222-8222-222222222222',5);
INSERT INTO event_responses(id,event_id,user_id,response_status) VALUES
 ('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','22222222-2222-4222-8222-222222222222','aceptada');
