-- Intentionally reproduce the current policies in a throw-away fixture.
-- A RED marker is an observed flaw or contradiction, not a fixed product.
BEGIN;
SET ROLE authenticated;
SET request.jwt.claim.sub='a1111111-1111-4111-8111-111111111111';
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM notes WHERE scheduled_date>current_date AND content='QA_NOTE_FUTURE_BODY';
 IF n<>1 THEN RAISE EXCEPTION 'owner future note access changed'; END IF;
 SELECT count(*) INTO n FROM time_capsules WHERE open_at>now() AND content='QA_FUTURE_SEALED_BODY';
 IF n<>1 THEN RAISE EXCEPTION 'expected current owner sealed body access not reproduced'; END IF;
 RAISE NOTICE 'RED owner receives sealed capsule body before date; own future note expected';
END$$;
SET request.jwt.claim.sub='a2222222-2222-4222-8222-222222222222';
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM notes WHERE scheduled_date>current_date AND content='QA_NOTE_FUTURE_BODY';
 IF n<>1 THEN RAISE EXCEPTION 'current future note visibility not reproduced'; END IF;
 SELECT count(*) INTO n FROM note_replies WHERE content='QA_REPLY_FUTURE';
 IF n<>1 THEN RAISE EXCEPTION 'future child reply visibility not reproduced'; END IF;
 SELECT count(*) INTO n FROM note_attachments WHERE file_path='QA/future-file';
 IF n<>1 THEN RAISE EXCEPTION 'future child metadata visibility not reproduced'; END IF;
 SELECT count(*) INTO n FROM note_reactions WHERE reaction_type='heart';
 IF n<>1 THEN RAISE EXCEPTION 'future child reaction visibility not reproduced'; END IF;
 RAISE NOTICE 'RED current partner sees future note and children; semantics still need product decision';
 SELECT count(*) INTO n FROM time_capsules WHERE open_at>now();
 IF n<>0 THEN RAISE EXCEPTION 'future capsule RLS guard changed'; END IF;
 SELECT count(*) INTO n FROM time_capsules WHERE open_at<=now() AND opened_at IS NULL AND content='QA_DUE_UNOPENED_BODY';
 IF n<>1 THEN RAISE EXCEPTION 'due unopened body access not reproduced'; END IF;
 RAISE NOTICE 'PASS future capsule hidden from partner; due unopened body is currently readable (ceremonial click)';
END$$;

-- Preserve fixture rows for independent revocation tests.
SAVEPOINT capsule_mutation_probe;
DO $$DECLARE n int; BEGIN
 UPDATE time_capsules SET title='QA_TAMPERED',content='QA_PARTNER_CHANGED_BODY',opened_at=now()
  WHERE id='ffffffff-ffff-4fff-8fff-000000000002';
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'broad due capsule UPDATE not reproduced'; END IF;
 RAISE NOTICE 'RED partner can change due capsule owner content and opened_at';
 UPDATE time_capsules SET user_id='a2222222-2222-4222-8222-222222222222'
  WHERE id='ffffffff-ffff-4fff-8fff-000000000002';
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'broad due capsule reassignment not reproduced'; END IF;
 RAISE NOTICE 'RED partner can reassign due capsule ownership';
 -- Probe UPDATE with no predicate/RETURNING: actual PG behavior, not assumed.
 UPDATE time_capsules SET content='QA_BLANKET_PROBE';
 GET DIAGNOSTICS n=ROW_COUNT;
 RAISE NOTICE 'OBSERVE unqualified UPDATE changed % permitted rows',n;
END$$;
RESET ROLE;
DO $$DECLARE body text; BEGIN
 SELECT content INTO body FROM time_capsules WHERE id='ffffffff-ffff-4fff-8fff-000000000001';
 IF body='QA_BLANKET_PROBE' THEN RAISE NOTICE 'RED unqualified UPDATE altered future capsule before owner-authorized date';
 ELSE RAISE NOTICE 'OBSERVE future capsule resisted unqualified UPDATE in tested PG shape'; END IF;
END$$;
ROLLBACK TO SAVEPOINT capsule_mutation_probe;
RESET ROLE;

-- Owner can override pre-date fields and prematurely set opened_at outside UI.
SET ROLE authenticated;
SET request.jwt.claim.sub='a1111111-1111-4111-8111-111111111111';
SAVEPOINT owner_early_probe;
DO $$DECLARE n int; BEGIN
 UPDATE time_capsules SET open_at=now()-interval '1 second',opened_at=now()
 WHERE id='ffffffff-ffff-4fff-8fff-000000000001';
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'owner early date override not reproduced'; END IF;
 RAISE NOTICE 'RED owner can override seal date/opened_at via direct SQL';
END$$;
ROLLBACK TO SAVEPOINT owner_early_probe;
RESET ROLE;

SET ROLE authenticated;
SET request.jwt.claim.sub='a3333333-3333-4333-8333-333333333333';
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM notes; IF n<>0 THEN RAISE EXCEPTION 'outsider reads parent'; END IF;
 SELECT count(*) INTO n FROM time_capsules; IF n<>0 THEN RAISE EXCEPTION 'outsider reads capsule'; END IF;
 UPDATE time_capsules SET content='QA_OUTSIDER_TAMPER'; GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'outsider can mutate capsule'; END IF;
 RAISE NOTICE 'PASS unrelated identity cannot read parents or update capsules';
 -- A known synthetic UUID: FK existence check does not enforce RLS parent.
 INSERT INTO note_replies VALUES ('cccccccc-cccc-4ccc-8ccc-000000000009','bbbbbbbb-bbbb-4bbb-8bbb-000000000001',auth.uid(),'QA_UNRELATED_REPLY');
 INSERT INTO note_reactions VALUES ('dddddddd-dddd-4ddd-8ddd-000000000009','bbbbbbbb-bbbb-4bbb-8bbb-000000000001',auth.uid(),'heart');
 INSERT INTO note_attachments VALUES ('eeeeeeee-eeee-4eee-8eee-000000000009','bbbbbbbb-bbbb-4bbb-8bbb-000000000001',auth.uid(),'QA/unrelated-file',NULL);
 SELECT count(*) INTO n FROM note_replies WHERE content='QA_UNRELATED_REPLY';
 IF n<>1 THEN RAISE EXCEPTION 'expected own child visibility'; END IF;
 RAISE NOTICE 'RED unrelated actor can attach/reply/react to an inaccessible note UUID';
END$$;
RESET ROLE;

-- Revocation and re-pair: note/capsule policies enforce current membership;
-- an ex-partner can still read self-authored child without reading parent.
DELETE FROM couple_members WHERE user_id='a2222222-2222-4222-8222-222222222222';
SET ROLE authenticated;
SET request.jwt.claim.sub='a2222222-2222-4222-8222-222222222222';
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM notes; IF n<>0 THEN RAISE EXCEPTION 'revoked parent leak'; END IF;
 SELECT count(*) INTO n FROM time_capsules; IF n<>0 THEN RAISE EXCEPTION 'revoked capsule leak'; END IF;
 UPDATE time_capsules SET content='QA_REVOKED_TAMPER'; GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'revoked capsule update'; END IF;
 SELECT count(*) INTO n FROM note_replies WHERE content='QA_OLD_PARTNER_REPLY';
 IF n<>1 THEN RAISE EXCEPTION 'expected child self visibility'; END IF;
 RAISE NOTICE 'PASS ex-partner cannot read parents/update capsules; OBSERVE self child remains readable without parent';
END$$;
RESET ROLE;
INSERT INTO public.couple_members(couple_id,user_id) VALUES('aaaaaaaa-aaaa-4aaa-8aaa-000000000001','a4444444-4444-4444-8444-444444444444');
SET ROLE authenticated;
SET request.jwt.claim.sub='a4444444-4444-4444-8444-444444444444';
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM notes WHERE scheduled_date>current_date;
 IF n<>1 THEN RAISE EXCEPTION 'new pair future visibility changed'; END IF;
 SELECT count(*) INTO n FROM note_replies WHERE content='QA_OLD_PARTNER_REPLY';
 IF n<>0 THEN RAISE EXCEPTION 'old child author exposed to new partner'; END IF;
 RAISE NOTICE 'OBSERVE new current pair inherits existing future note; old partner child not inherited under current policy';
END$$;
SET request.jwt.claim.sub='a1111111-1111-4111-8111-111111111111';
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM notes; IF n<>3 THEN RAISE EXCEPTION 'owner lost historical notes'; END IF;
 SELECT count(*) INTO n FROM time_capsules; IF n<>2 THEN RAISE EXCEPTION 'owner lost capsule rows'; END IF;
 RAISE NOTICE 'PASS owner still reads own rows after re-pair';
END$$;
RESET ROLE;
SET ROLE anon;
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM notes; IF n<>0 THEN RAISE EXCEPTION 'anon note leak'; END IF;
 SELECT count(*) INTO n FROM time_capsules; IF n<>0 THEN RAISE EXCEPTION 'anon capsule leak'; END IF;
 SELECT count(*) INTO n FROM note_attachments; IF n<>0 THEN RAISE EXCEPTION 'anon child leak'; END IF;
 RAISE NOTICE 'PASS anonymous denied despite grants';
END$$;
RESET ROLE;
ROLLBACK;
