SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
DO $$ BEGIN
 BEGIN
  INSERT INTO public.notifications(user_id,title) VALUES('33333333-3333-4333-8333-333333333333','Forged synthetic');
  RAISE EXCEPTION 'outsider insert accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
RESET ROLE;
