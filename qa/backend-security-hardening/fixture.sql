-- Exact tables and RLS come from drizzle migrations in run.sh.
-- Simulate live Supabase default grants described in catalog (not actual data).
GRANT ALL ON public.couple_goals,public.couple_tasks,public.compliments,public.couple_games,public.coupons,public.coupon_redemptions,public.couple_agreements,public.couple_plans TO anon,authenticated,service_role;
INSERT INTO public.couple_agreements(id,user_id,title) VALUES ('10000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','before');
INSERT INTO public.couple_plans(id,user_id,title) VALUES ('10000000-0000-4000-8000-000000000002','11111111-1111-4111-8111-111111111111','before');
INSERT INTO public.couple_goals(id,user_id,title) VALUES ('10000000-0000-4000-8000-000000000003','11111111-1111-4111-8111-111111111111','before');
INSERT INTO public.couple_tasks(id,user_id,title) VALUES ('10000000-0000-4000-8000-000000000004','11111111-1111-4111-8111-111111111111','before');
INSERT INTO public.compliments(id,user_id,text) VALUES ('20000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','synthetic original');
INSERT INTO public.couple_games(id,user_id,opponent_id,kind,board,turn) VALUES ('30000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','unknown','{}','11111111-1111-4111-8111-111111111111');
INSERT INTO public.coupons(id,user_id,title,uses_total,expires_at) VALUES
 ('40000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','one use',1,NULL),
 ('40000000-0000-4000-8000-000000000002','11111111-1111-4111-8111-111111111111','expired',3,(now() at time zone 'America/Guayaquil')::date-1),
 ('40000000-0000-4000-8000-000000000003','11111111-1111-4111-8111-111111111111','concurrent RC',1,NULL),
 ('40000000-0000-4000-8000-000000000004','11111111-1111-4111-8111-111111111111','concurrent RR',1,NULL),
 ('40000000-0000-4000-8000-000000000005','11111111-1111-4111-8111-111111111111','two uses',2,NULL),
 ('40000000-0000-4000-8000-000000000006','11111111-1111-4111-8111-111111111111','legacy over-capacity',1,NULL);
INSERT INTO public.coupon_redemptions(coupon_id,user_id) VALUES
 ('40000000-0000-4000-8000-000000000006','22222222-2222-4222-8222-222222222222'),
 ('40000000-0000-4000-8000-000000000006','22222222-2222-4222-8222-222222222222');
