-- Synthetic structural shape from generated types and audited policy metadata.
CREATE TABLE public.notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL, title text NOT NULL, type text NOT NULL DEFAULT 'otros',
 message text, link text, is_read boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.notifications TO anon,authenticated,service_role;
-- Model trusted Supabase service role; migration must leave it untouched.
ALTER ROLE service_role BYPASSRLS;
CREATE POLICY notifications_select ON public.notifications FOR SELECT TO authenticated USING(auth.uid()=user_id);
CREATE POLICY notifications_insert ON public.notifications FOR INSERT TO authenticated WITH CHECK(true);
CREATE POLICY notifications_update ON public.notifications FOR UPDATE TO authenticated USING(auth.uid()=user_id);
CREATE POLICY notifications_delete ON public.notifications FOR DELETE TO authenticated USING(auth.uid()=user_id);
INSERT INTO public.notifications(user_id,title) VALUES('11111111-1111-4111-8111-111111111111','Existing synthetic');
