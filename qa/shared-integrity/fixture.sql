INSERT INTO public.couple_tasks(id,user_id,title) VALUES
 ('10000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','synthetic task'),
 ('10000000-0000-4000-8000-000000000002','33333333-3333-4333-8333-333333333333','outsider task');
INSERT INTO public.watchlist(id,user_id,title) VALUES
 ('20000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','synthetic movie'),
 ('20000000-0000-4000-8000-000000000002','33333333-3333-4333-8333-333333333333','outsider movie');
INSERT INTO public.trivia_questions(id,user_id,question,answer) VALUES
 ('30000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','synthetic question','synthetic answer'),
 ('30000000-0000-4000-8000-000000000002','33333333-3333-4333-8333-333333333333','outsider question','outsider answer');
INSERT INTO public.couple_tasks(id,user_id,title,is_done,done_by,done_at)
 VALUES ('10000000-0000-4000-8000-000000000003','11111111-1111-4111-8111-111111111111','legacy completed',true,'22222222-2222-4222-8222-222222222222','2024-01-01');
INSERT INTO public.trivia_questions(id,user_id,question,answer,guess,guessed_at,correct)
 VALUES ('30000000-0000-4000-8000-000000000003','11111111-1111-4111-8111-111111111111','legacy question','legacy answer','legacy guess','2024-01-01',false);
