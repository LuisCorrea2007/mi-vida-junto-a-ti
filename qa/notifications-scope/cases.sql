SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
INSERT INTO public.notifications(user_id,title) VALUES
 ('11111111-1111-4111-8111-111111111111','Owner synthetic'),
 ('22222222-2222-4222-8222-222222222222','Partner synthetic');
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM public.notifications WHERE title='Partner synthetic';
 IF n<>0 THEN RAISE EXCEPTION 'sender read recipient inbox'; END IF;
 UPDATE public.notifications SET is_read=true WHERE title='Partner synthetic';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'sender modified receiver inbox'; END IF;
END $$;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM public.notifications WHERE title='Partner synthetic';
 IF n<>1 THEN RAISE EXCEPTION 'recipient cannot read'; END IF;
 UPDATE public.notifications SET is_read=true WHERE title='Partner synthetic';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'recipient cannot update'; END IF;
 DELETE FROM public.notifications WHERE title='Partner synthetic';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'recipient cannot delete'; END IF;
END $$;
RESET ROLE;
SELECT 'PASS paired notification, private recipient read/update/delete and self';
SET ROLE anon;
SET request.jwt.claim.sub='';
DO $$ BEGIN
 BEGIN
  INSERT INTO public.notifications(user_id,title) VALUES('11111111-1111-4111-8111-111111111111','Anon synthetic');
  RAISE EXCEPTION 'anonymous insert accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
RESET ROLE;
SELECT 'PASS anonymous denied despite effective INSERT grant';
-- Once the relationship is revoked, both ex-partners are denied.
DELETE FROM public.couple_members WHERE user_id='22222222-2222-4222-8222-222222222222';
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
DO $$ BEGIN
 BEGIN
  INSERT INTO public.notifications(user_id,title) VALUES('22222222-2222-4222-8222-222222222222','Former synthetic');
  RAISE EXCEPTION 'former partner accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
INSERT INTO public.notifications(user_id,title) VALUES('11111111-1111-4111-8111-111111111111','Unpaired owner synthetic');
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
DO $$ BEGIN
 BEGIN
  INSERT INTO public.notifications(user_id,title) VALUES('11111111-1111-4111-8111-111111111111','Reverse former synthetic');
  RAISE EXCEPTION 'former owner accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
RESET ROLE;
SELECT 'PASS both directions revoked and unpaired self allowed';
-- Quarantined overfull legacy group and no new membership are not an authorization.
SET ROLE authenticated;
SET request.jwt.claim.sub='99999999-9999-4999-8999-999999999999';
DO $$ BEGIN
 BEGIN
  INSERT INTO public.notifications(user_id,title) VALUES('99999999-9999-4999-8999-999999999998','Overfull synthetic');
  RAISE EXCEPTION 'overfull group accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
RESET ROLE;
SELECT 'PASS quarantined overfull membership denied';
SET ROLE service_role;
INSERT INTO public.notifications(user_id,title) VALUES('33333333-3333-4333-8333-333333333333','Trusted service synthetic');
RESET ROLE;
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM public.notifications WHERE title='Trusted service synthetic') THEN
 RAISE EXCEPTION 'trusted service behavior changed'; END IF;
END $$;
SELECT 'PASS existing service-role bypass preserved';
