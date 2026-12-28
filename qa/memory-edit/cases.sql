SET ROLE authenticated;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM milestones; IF n <> 1 THEN RAISE EXCEPTION 'pair milestone select'; END IF;
 SELECT count(*) INTO n FROM notes; IF n <> 1 THEN RAISE EXCEPTION 'pair select'; END IF;
 UPDATE milestones SET title='forbidden'; GET DIAGNOSTICS n=ROW_COUNT; IF n <> 0 THEN RAISE EXCEPTION 'partner modified milestone'; END IF;
 UPDATE notes SET is_favorite=true; GET DIAGNOSTICS n=ROW_COUNT; IF n <> 0 THEN RAISE EXCEPTION 'partner modified note'; END IF;
 DELETE FROM milestones; GET DIAGNOSTICS n=ROW_COUNT; IF n <> 0 THEN RAISE EXCEPTION 'partner deleted milestone'; END IF;
 RAISE NOTICE 'PASS partner can read, cannot mutate';
END$$;
SET request.jwt.claim.sub='99999999-9999-4999-8999-999999999999';
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM notes; IF n <> 0 THEN RAISE EXCEPTION 'outsider notes'; END IF;
 SELECT count(*) INTO n FROM milestones; IF n <> 0 THEN RAISE EXCEPTION 'outsider milestone'; END IF;
 RAISE NOTICE 'PASS outsiders cannot read';
END$$;
RESET ROLE;
SET ROLE anon;
DO $$DECLARE n int; BEGIN SELECT count(*) INTO n FROM milestones; IF n <> 0 THEN RAISE EXCEPTION 'anon reads'; END IF; RAISE NOTICE 'PASS anonymous denied despite grants'; END$$;
RESET ROLE;
DELETE FROM couple_members WHERE user_id='22222222-2222-4222-8222-222222222222';
SET ROLE authenticated;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM milestones; IF n <> 0 THEN RAISE EXCEPTION 'revoked partner reads milestone'; END IF;
 SELECT count(*) INTO n FROM notes; IF n <> 0 THEN RAISE EXCEPTION 'revoked partner reads notes'; END IF;
 RAISE NOTICE 'PASS revoked membership denied';
END$$;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM milestones; IF n <> 1 THEN RAISE EXCEPTION 'unpaired owner read'; END IF;
 UPDATE milestones SET title='corrected',updated_at='2026-02-01Z' WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-000000000001' AND user_id=auth.uid() AND updated_at='2026-01-01Z';
 GET DIAGNOSTICS n=ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION 'owner update'; END IF;
 UPDATE milestones SET title='stale' WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-000000000001' AND user_id=auth.uid() AND updated_at='2026-01-01Z';
 GET DIAGNOSTICS n=ROW_COUNT; IF n <> 0 THEN RAISE EXCEPTION 'stale update'; END IF;
 DELETE FROM milestones WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-000000000001' AND user_id=auth.uid() AND updated_at='2026-01-01Z';
 GET DIAGNOSTICS n=ROW_COUNT; IF n <> 0 THEN RAISE EXCEPTION 'stale delete'; END IF;
 UPDATE notes SET is_favorite=true WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-000000000002' AND user_id=auth.uid() AND is_favorite=false;
 GET DIAGNOSTICS n=ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION 'owner note'; END IF;
 UPDATE notes SET is_favorite=true WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-000000000002' AND user_id=auth.uid() AND is_favorite=false;
 GET DIAGNOSTICS n=ROW_COUNT; IF n <> 0 THEN RAISE EXCEPTION 'stale note'; END IF;
 RAISE NOTICE 'PASS owner and zero-row stale CAS';
END$$;
