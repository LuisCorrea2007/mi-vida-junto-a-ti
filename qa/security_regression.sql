\set ON_ERROR_STOP on
SET ROLE authenticated;
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
DO $$ BEGIN
  BEGIN
    INSERT INTO public.couple_members(couple_id,user_id) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333');
    RAISE EXCEPTION 'FAIL: direct membership insertion allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF (SELECT count(*) FROM public.deep_questions WHERE user_id='11111111-1111-4111-8111-111111111111') <> 0 THEN RAISE EXCEPTION 'FAIL: private question visible to stranger'; END IF;
  IF (SELECT count(*) FROM public.deep_questions WHERE user_id IS NULL) <> 1 THEN RAISE EXCEPTION 'FAIL: public catalog lost'; END IF;
END $$;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
DO $$ BEGIN
  IF (SELECT count(*) FROM public.deep_questions WHERE user_id='11111111-1111-4111-8111-111111111111') <> 1 THEN RAISE EXCEPTION 'FAIL: partner lost access'; END IF;
END $$;
RESET ROLE;
SELECT 'PASS isolation and public catalog' AS result;
-- Invitation lifecycle, permissions and existing records.
SET ROLE authenticated;
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
SELECT public.create_couple_space() AS created_space \gset
SELECT public.issue_couple_invite() AS first_code \gset
SELECT public.issue_couple_invite() AS second_code \gset
SELECT set_config('qa.first_code',:'first_code',false);
SELECT set_config('qa.second_code',:'second_code',false);
SELECT set_config('qa.created_space',:'created_space',false);
DO $$ BEGIN
 IF current_setting('qa.first_code')=current_setting('qa.second_code') THEN RAISE EXCEPTION 'FAIL: invitation not rotated'; END IF;
 BEGIN PERFORM public.create_couple_space(); RAISE EXCEPTION 'FAIL: already linked created second space'; EXCEPTION WHEN unique_violation THEN NULL; END;
END $$;
SET request.jwt.claim.sub='44444444-4444-4444-8444-444444444444';
DO $$ BEGIN
 BEGIN PERFORM public.join_couple_space(current_setting('qa.created_space')); RAISE EXCEPTION 'FAIL: space UUID accepted as invite'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.join_couple_space(current_setting('qa.first_code')); RAISE EXCEPTION 'FAIL: revoked invite accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF public.join_couple_space(current_setting('qa.second_code'))::text<>current_setting('qa.created_space') THEN RAISE EXCEPTION 'FAIL: wrong space'; END IF;
END $$;
SET request.jwt.claim.sub='55555555-5555-4555-8555-555555555555';
DO $$ BEGIN
 BEGIN PERFORM public.join_couple_space(current_setting('qa.second_code')); RAISE EXCEPTION 'FAIL: invite replay accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.couple_members WHERE couple_id=current_setting('qa.created_space')::uuid)<>2 THEN RAISE EXCEPTION 'FAIL: incorrect capacity'; END IF;
 IF (SELECT count(*) FROM public.couple_members WHERE couple_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')<>2 THEN RAISE EXCEPTION 'FAIL: legacy membership altered'; END IF;
END $$;
SET ROLE authenticated;
SET request.jwt.claim.sub='66666666-6666-4666-8666-666666666666';
SELECT public.create_couple_space() AS exp_space \gset
SELECT public.issue_couple_invite() AS exp_code \gset
RESET ROLE;
UPDATE public.couples SET invite_expires_at=clock_timestamp()-interval '1 second' WHERE id=:'exp_space';
SET ROLE authenticated;
SET request.jwt.claim.sub='77777777-7777-4777-8777-777777777777';
SELECT set_config('qa.exp_code',:'exp_code',false);
DO $$ BEGIN
 BEGIN PERFORM public.join_couple_space(current_setting('qa.exp_code')); RAISE EXCEPTION 'FAIL: expired invite accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM public.create_couple_space(); RAISE EXCEPTION 'FAIL: anon create'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT 'PASS invite rotation, expiry, replay, legacy preservation and anonymous denial' AS result;
-- A creator who has left the space must lose access to new invitation codes.
SET ROLE authenticated;
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
DELETE FROM public.couple_members WHERE user_id=auth.uid();
SET request.jwt.claim.sub='44444444-4444-4444-8444-444444444444';
SELECT public.issue_couple_invite() AS fresh_invite \gset
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
DO $$ BEGIN
 IF (SELECT count(*) FROM public.couples WHERE id=current_setting('qa.created_space')::uuid)<>0
 THEN RAISE EXCEPTION 'FAIL: departed creator still sees new invite'; END IF;
 BEGIN DELETE FROM public.couples WHERE id=current_setting('qa.created_space')::uuid; RAISE EXCEPTION 'FAIL: departed creator can delete space'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT 'PASS departed creator cannot read or delete space' AS result;
SET ROLE authenticated;
SET request.jwt.claim.sub='99999999-9999-4999-8999-999999999999';
DO $$ BEGIN
 IF public.my_couple_id() IS NOT NULL OR public.same_space('99999999-9999-4999-8999-999999999998') THEN RAISE EXCEPTION 'FAIL: overfull space not quarantined'; END IF;
 IF (SELECT count(*) FROM public.couple_members WHERE couple_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')<>1 THEN RAISE EXCEPTION 'FAIL: overfull membership visible'; END IF;
 BEGIN PERFORM public.issue_couple_invite(); RAISE EXCEPTION 'FAIL: overfull invitation issued'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN IF (SELECT count(*) FROM public.couple_members WHERE couple_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')<>3 THEN RAISE EXCEPTION 'FAIL: legacy members removed'; END IF; END $$;
SELECT 'PASS legacy over-capacity quarantine without deletion' AS result;
