\set ON_ERROR_STOP on
INSERT INTO public.dedicated_books(id,user_id,title,unlock_at) VALUES
('01010101-0101-4101-8101-010101010101','11111111-1111-4111-8111-111111111111','Fixture sealed',now()+interval '1 day'),
('02020202-0202-4202-8202-020202020202','11111111-1111-4111-8111-111111111111','Fixture unlocked',now()-interval '1 day'),
('03030303-0303-4303-8303-030303030303','33333333-3333-4333-8333-333333333333','Fixture unrelated',now()-interval '1 day');
INSERT INTO public.dedicated_book_chapters(id,book_id,position,title,text) VALUES
('10101010-1010-4010-8010-101010101010','01010101-0101-4101-8101-010101010101',0,'Synthetic sealed','synthetic sealed'),
('20202020-2020-4020-8020-202020202020','02020202-0202-4202-8202-020202020202',0,'Synthetic unlocked','synthetic unlocked'),
('30303030-3030-4030-8030-303030303030','03030303-0303-4303-8303-030303030303',0,'Synthetic unrelated','synthetic unrelated');
