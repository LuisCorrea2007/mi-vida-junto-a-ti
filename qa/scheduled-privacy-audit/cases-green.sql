-- Green security validation of minimum ACL changes only. No new scheduled-note
-- semantics and no author-body seal assumed. All probe writes rolled back.
BEGIN;
-- Additional due legacy fixture rows are owned by this isolated DBA.
INSERT INTO time_capsules(id,user_id,title,content,open_at,opened_at) VALUES
 ('ffffffff-ffff-4fff-8fff-000000000003','a1111111-1111-4111-8111-111111111111','QA OWNER DUE','QA_OWNER_DUE',now()-interval '1 day',NULL),
 ('ffffffff-ffff-4fff-8fff-000000000004','a1111111-1111-4111-8111-111111111111','QA ALREADY','QA_ALREADY',now()-interval '2 days',now()-interval '1 day'),
 ('ffffffff-ffff-4fff-8fff-000000000005','a1111111-1111-4111-8111-111111111111','QA REVOKE','QA_REVOKE',now()-interval '1 day',NULL);
SET ROLE authenticated;
SET request.jwt.claim.sub='a1111111-1111-4111-8111-111111111111';
DO $$DECLARE n int; opened timestamptz; BEGIN
 SELECT count(*) INTO n FROM time_capsules WHERE id='ffffffff-ffff-4fff-8fff-000000000001' AND content='QA_FUTURE_SEALED_BODY';
 IF n<>1 THEN RAISE EXCEPTION 'legacy owner read changed'; END IF;
 UPDATE time_capsules SET opened_at='2099-01-01Z' WHERE id='ffffffff-ffff-4fff-8fff-000000000001' AND opened_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'owner opened early'; END IF;
 BEGIN UPDATE time_capsules SET open_at=now()-interval '1 day' WHERE id='ffffffff-ffff-4fff-8fff-000000000001';
   RAISE EXCEPTION 'owner changed seal'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE time_capsules SET title='QA_BAD'; RAISE EXCEPTION 'owner bulk changed title'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO time_capsules(id,user_id,title,open_at) VALUES ('ffffffff-ffff-4fff-8fff-000000000010',auth.uid(),'past',now()-interval '1 day');
   RAISE EXCEPTION 'past INSERT allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO time_capsules(id,user_id,title,open_at,opened_at) VALUES ('ffffffff-ffff-4fff-8fff-000000000011',auth.uid(),'premature',now()+interval '1 day',now());
   RAISE EXCEPTION 'premature opened INSERT allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO time_capsules(id,user_id,title,content,open_at) VALUES ('ffffffff-ffff-4fff-8fff-000000000012',auth.uid(),'new valid','QA_NEW',now()+interval '1 day');
 -- Exact legacy browser UPDATE shape + RETURNING id: timestamp supplied is ignored.
 UPDATE time_capsules SET opened_at='2099-01-01Z' WHERE id='ffffffff-ffff-4fff-8fff-000000000003' AND opened_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'owner due open failed'; END IF;
 SELECT opened_at INTO opened FROM time_capsules WHERE id='ffffffff-ffff-4fff-8fff-000000000003';
 IF opened IS DISTINCT FROM statement_timestamp() THEN RAISE EXCEPTION 'client timestamp survived'; END IF;
 UPDATE time_capsules SET opened_at='2099-01-01Z' WHERE id='ffffffff-ffff-4fff-8fff-000000000004';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'legacy opened row changed'; END IF;
 RAISE NOTICE 'PASS owner read legacy preserved; early open/edit and invalid INSERT denied; valid future insert and due server open';
END$$;
SET request.jwt.claim.sub='a2222222-2222-4222-8222-222222222222';
DO $$DECLARE n int; opened timestamptz; got uuid; BEGIN
 SELECT count(*) INTO n FROM time_capsules WHERE open_at>now();
 IF n<>0 THEN RAISE EXCEPTION 'partner sees future capsule'; END IF;
 UPDATE time_capsules SET opened_at='2099-01-01Z' WHERE id='ffffffff-ffff-4fff-8fff-000000000001' AND opened_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'partner opened early'; END IF;
 BEGIN UPDATE time_capsules SET content='QA_BAD'; RAISE EXCEPTION 'bulk changed body'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE time_capsules SET user_id=auth.uid() WHERE id='ffffffff-ffff-4fff-8fff-000000000002';
   RAISE EXCEPTION 'changed ownership'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE time_capsules SET opened_at=NULL WHERE id='ffffffff-ffff-4fff-8fff-000000000002';
   RAISE EXCEPTION 'null opened_at accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE time_capsules SET opened_at='2099-01-01Z' WHERE id='ffffffff-ffff-4fff-8fff-000000000002' AND opened_at IS NULL RETURNING id INTO got;
 IF got IS DISTINCT FROM 'ffffffff-ffff-4fff-8fff-000000000002'::uuid THEN RAISE EXCEPTION 'legacy partner open/RETURNING failed'; END IF;
 SELECT opened_at INTO opened FROM time_capsules WHERE id=got;
 IF opened IS DISTINCT FROM statement_timestamp() THEN RAISE EXCEPTION 'server opening timestamp incorrect'; END IF;
 UPDATE time_capsules SET opened_at='1999-01-01Z' WHERE id=got AND opened_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'repeat open changed row'; END IF;
 IF (SELECT opened_at FROM time_capsules WHERE id=got) IS DISTINCT FROM opened THEN RAISE EXCEPTION 'repeat timestamp mutation'; END IF;
 -- Existing sharing of legacy future notes remains. Author semantics deliberate.
 INSERT INTO note_replies VALUES ('cccccccc-cccc-4ccc-8ccc-000000000003','bbbbbbbb-bbbb-4bbb-8bbb-000000000001',auth.uid(),'QA_VALID_PARTNER_REPLY');
 INSERT INTO note_reactions VALUES ('dddddddd-dddd-4ddd-8ddd-000000000003','bbbbbbbb-bbbb-4bbb-8bbb-000000000001',auth.uid(),'heart');
 INSERT INTO note_attachments VALUES ('eeeeeeee-eeee-4eee-8eee-000000000003','bbbbbbbb-bbbb-4bbb-8bbb-000000000001',auth.uid(),'QA/valid-partner',NULL);
 SELECT count(*) INTO n FROM note_replies WHERE content='QA_VALID_PARTNER_REPLY';
 IF n<>1 THEN RAISE EXCEPTION 'partner child write broke'; END IF;
 RAISE NOTICE 'PASS partner direct open API due+RETURNING; repeat no change and immutable fields; current pair child actions preserved';
END$$;

SET request.jwt.claim.sub='a3333333-3333-4333-8333-333333333333';
DO $$DECLARE n int; BEGIN
 BEGIN INSERT INTO note_replies VALUES ('cccccccc-cccc-4ccc-8ccc-000000000009','bbbbbbbb-bbbb-4bbb-8bbb-000000000001',auth.uid(),'QA_BAD');
   RAISE EXCEPTION 'unrelated reply accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO note_reactions VALUES ('dddddddd-dddd-4ddd-8ddd-000000000009','bbbbbbbb-bbbb-4bbb-8bbb-000000000001',auth.uid(),'heart');
   RAISE EXCEPTION 'unrelated reaction accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO note_attachments VALUES ('eeeeeeee-eeee-4eee-8eee-000000000009','bbbbbbbb-bbbb-4bbb-8bbb-000000000001',auth.uid(),'QA/bad',NULL);
   RAISE EXCEPTION 'unrelated attachment accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE time_capsules SET opened_at=now();GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'outsider opened capsules'; END IF;
 RAISE NOTICE 'PASS outsider cannot insert children into inaccessible parent or open capsules';
END$$;
RESET ROLE;

-- Observe automatic inheritance of parent RLS with a temporary, explicitly
-- hypothetical gate; this does NOT implement legacy/new note semantics.
SAVEPOINT hypothetical_parent_gate;
ALTER POLICY notes_select ON notes TO authenticated USING (auth.uid()=user_id OR (same_space(user_id) AND (scheduled_date IS NULL OR scheduled_date<=current_date)));
SET ROLE authenticated;
SET request.jwt.claim.sub='a2222222-2222-4222-8222-222222222222';
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM notes WHERE id='bbbbbbbb-bbbb-4bbb-8bbb-000000000001'; IF n<>0 THEN RAISE EXCEPTION 'hypothetical note gate broken'; END IF;
 SELECT count(*) INTO n FROM note_replies WHERE content='QA_REPLY_FUTURE'; IF n<>0 THEN RAISE EXCEPTION 'parent owner reply leak'; END IF;
 SELECT count(*) INTO n FROM note_attachments WHERE file_path='QA/future-file'; IF n<>0 THEN RAISE EXCEPTION 'parent attachment leak'; END IF;
 BEGIN INSERT INTO note_replies VALUES ('cccccccc-cccc-4ccc-8ccc-000000000010','bbbbbbbb-bbbb-4bbb-8bbb-000000000001',auth.uid(),'QA_BAD');
  RAISE EXCEPTION 'future parent bypass'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RAISE NOTICE 'PASS hypothetical future parent RLS inherited by child shared reads/inserts';
END$$;
ROLLBACK TO SAVEPOINT hypothetical_parent_gate;
RESET ROLE;

DELETE FROM couple_members WHERE user_id='a2222222-2222-4222-8222-222222222222';
SET ROLE authenticated;
SET request.jwt.claim.sub='a2222222-2222-4222-8222-222222222222';
DO $$DECLARE n int; BEGIN
 UPDATE time_capsules SET opened_at=now() WHERE id='ffffffff-ffff-4fff-8fff-000000000005' AND opened_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'revoked opened owner capsule'; END IF;
 BEGIN INSERT INTO note_replies VALUES ('cccccccc-cccc-4ccc-8ccc-000000000011','bbbbbbbb-bbbb-4bbb-8bbb-000000000002',auth.uid(),'QA_REVOKED_BAD');
  RAISE EXCEPTION 'revoked child insert'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT count(*) INTO n FROM note_replies WHERE content='QA_OLD_PARTNER_REPLY';
 IF n<>1 THEN RAISE EXCEPTION 'own contribution access lost'; END IF;
 -- Preserve self-DELETE ability with known id after unlink.
 DELETE FROM note_reactions WHERE id='dddddddd-dddd-4ddd-8ddd-000000000003';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'own reaction delete lost'; END IF;
 RAISE NOTICE 'PASS revoked cannot open/insert; self contribution read/delete remains';
END$$;
RESET ROLE;
INSERT INTO public.couples(id,code,created_by) VALUES('aaaaaaaa-aaaa-4aaa-8aaa-000000000002','qa-child-new-pair','a2222222-2222-4222-8222-222222222222');
INSERT INTO public.couple_members(couple_id,user_id) VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-000000000002','a2222222-2222-4222-8222-222222222222'),
 ('aaaaaaaa-aaaa-4aaa-8aaa-000000000002','a3333333-3333-4333-8333-333333333333'),
 ('aaaaaaaa-aaaa-4aaa-8aaa-000000000001','a4444444-4444-4444-8444-444444444444');
SET ROLE authenticated;
SET request.jwt.claim.sub='a3333333-3333-4333-8333-333333333333';
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM note_replies WHERE content='QA_OLD_PARTNER_REPLY'; IF n<>0 THEN RAISE EXCEPTION 'new partner reads child of inaccessible parent'; END IF;
 SELECT count(*) INTO n FROM note_attachments WHERE file_path='QA/valid-partner'; IF n<>0 THEN RAISE EXCEPTION 'new partner reads inaccessible attachment metadata'; END IF;
 RAISE NOTICE 'PASS new partner cannot inherit shared child data from inaccessible previous parent';
END$$;
SET request.jwt.claim.sub='a4444444-4444-4444-8444-444444444444';
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM notes WHERE scheduled_date>current_date; IF n<>1 THEN RAISE EXCEPTION 'legacy future note behavior changed'; END IF;
 SELECT count(*) INTO n FROM note_replies WHERE content='QA_OLD_PARTNER_REPLY'; IF n<>0 THEN RAISE EXCEPTION 'old child author exposed to new note-owner partner'; END IF;
 RAISE NOTICE 'PASS legacy current-pair semantics intact; former authors not shared with new pair';
END$$;
RESET ROLE;
-- Trusted server role is explicitly modeled BYPASSRLS in runner. Confirm the
-- guard does not mutate its privileged import/update semantics. Rollback below.
SET ROLE service_role;
DO $$DECLARE n int; BEGIN
 UPDATE time_capsules SET content='QA_TRUSTED_SERVER',opened_at='2000-01-01Z'
  WHERE id='ffffffff-ffff-4fff-8fff-000000000001';
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'trusted service update lost'; END IF;
 IF NOT EXISTS(SELECT FROM time_capsules WHERE id='ffffffff-ffff-4fff-8fff-000000000001'
 AND content='QA_TRUSTED_SERVER' AND opened_at='2000-01-01Z'::timestamptz)
 THEN RAISE EXCEPTION 'trusted server data rewritten by browser guard'; END IF;
 INSERT INTO note_replies VALUES ('cccccccc-cccc-4ccc-8ccc-000000000099','bbbbbbbb-bbbb-4bbb-8bbb-000000000001','a3333333-3333-4333-8333-333333333333','QA_TRUSTED_IMPORT');
 IF NOT EXISTS(SELECT FROM note_replies WHERE content='QA_TRUSTED_IMPORT') THEN RAISE EXCEPTION 'trusted child import lost'; END IF;
 RAISE NOTICE 'PASS modeled service_role BYPASSRLS trusted updates/imports preserved';
END$$;
RESET ROLE;
SET ROLE anon;
DO $$DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM time_capsules;IF n<>0 THEN RAISE EXCEPTION 'anon capsule read'; END IF;
 BEGIN UPDATE time_capsules SET opened_at=now(); RAISE EXCEPTION 'anon opened'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT count(*) INTO n FROM note_replies;IF n<>0 THEN RAISE EXCEPTION 'anon child read'; END IF;
 RAISE NOTICE 'PASS anonymous denied';
END$$;
RESET ROLE;
ROLLBACK;
