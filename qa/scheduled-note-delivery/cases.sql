\set ON_ERROR_STOP on
DO $$ BEGIN
 IF to_regprocedure('public.scheduled_note_binding_v1()') IS NULL THEN RAISE EXCEPTION 'MISSING_FEATURE: scheduled_note_binding_v1'; END IF;
END $$;
BEGIN;
CREATE FUNCTION public.qa_delivery_assert(ok boolean,msg text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',msg; END IF; END $$;
GRANT EXECUTE ON FUNCTION public.qa_delivery_assert(boolean,text) TO authenticated,anon;
-- Test-only invoker helper; dynamic SQL is never part of product migration.
CREATE FUNCTION public.qa_delivery_error(stmt text,code text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 BEGIN EXECUTE stmt;
 EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE=code THEN RETURN; END IF;
  RAISE EXCEPTION 'unexpected SQLSTATE %, expected %',SQLSTATE,code;
 END;
 RAISE EXCEPTION 'expected failure with SQLSTATE %',code;
END $$;
GRANT EXECUTE ON FUNCTION public.qa_delivery_error(text,text) TO authenticated,anon;
-- All actor UUIDs are synthetic from fixture.sql.
-- D18: no direct access and no raw publication exposure.
SELECT public.qa_delivery_assert(NOT has_schema_privilege('authenticated','ne_note_private','USAGE') AND NOT has_schema_privilege('anon','ne_note_private','USAGE'), 'private schema cannot be browsed');
SELECT public.qa_delivery_assert(NOT has_table_privilege('authenticated','ne_note_private.scheduled_notes_v1','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER') AND NOT has_table_privilege('anon','ne_note_private.scheduled_notes_v1','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER'), 'direct privileges absent');
SELECT public.qa_delivery_assert((SELECT relrowsecurity FROM pg_class WHERE oid='ne_note_private.scheduled_notes_v1'::regclass),'private RLS enabled');
SELECT public.qa_delivery_assert(NOT EXISTS(SELECT 1 FROM pg_publication_tables WHERE schemaname='ne_note_private'),'not published');
SELECT public.qa_delivery_assert(NOT has_function_privilege('anon','public.scheduled_note_binding_v1()','EXECUTE'),'anon function deny');
-- D01: owner creates note using server-verified binding and exact zone conversion.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='a1111111-1111-4111-8111-111111111111';
SELECT public.scheduled_note_binding_v1() AS bind \gset
SELECT public.qa_delivery_assert((:'bind'::jsonb->>'recipient_id')='a2222222-2222-4222-8222-222222222222','binding recipient verified');
SELECT date_trunc('minute',now()+interval '1 day') AS instant \gset
SELECT (:'instant'::timestamptz AT TIME ZONE 'UTC') AS civil \gset
SELECT public.scheduled_note_time_v1(:'civil'::timestamp,'UTC') AS candidates \gset
SELECT public.qa_delivery_assert(jsonb_array_length(:'candidates'::jsonb)=1 AND (:'candidates'::jsonb->0->>'instant')::timestamptz=:'instant'::timestamptz,'UTC preview roundtrip');
SELECT public.scheduled_note_create_v1('10000000-0000-4000-8000-000000000001',(:'bind'::jsonb->>'owner_member_id')::uuid,(:'bind'::jsonb->>'recipient_member_id')::uuid,:'civil'::timestamp,'UTC',:'instant'::timestamptz,'QA FUTURE PRIVATE','CANARY PRIVATE FUTURE','amor') AS created \gset
SELECT (:'created'::jsonb->>'id') AS note_id \gset
SELECT public.qa_delivery_assert((:'created'::jsonb->>'revision')::int=1,'created exactly revision1');
SELECT public.qa_delivery_assert((public.scheduled_note_get_v1(:'note_id'::uuid)->>'content')='CANARY PRIVATE FUTURE','owner reads full text immediately');
SELECT public.qa_delivery_assert(jsonb_array_length(public.scheduled_note_list_v1('owned')->'items')=1,'owner list');
-- D09 retry same UUID and exact input does not duplicate.
SELECT public.qa_delivery_assert((public.scheduled_note_create_v1('10000000-0000-4000-8000-000000000001',(:'bind'::jsonb->>'owner_member_id')::uuid,(:'bind'::jsonb->>'recipient_member_id')::uuid,:'civil'::timestamp,'UTC',:'instant'::timestamptz,'QA FUTURE PRIVATE','CANARY PRIVATE FUTURE','amor')->>'revision')::int=1,'same request id and payload idempotent');
SELECT public.qa_delivery_assert(jsonb_array_length(public.scheduled_note_list_v1('owned')->'items')=1,'no duplicate row');
-- D10 D19 input rejection preserves original revision and content.
SELECT public.qa_delivery_error(format('SELECT public.scheduled_note_create_v1(%L,%L,%L,%L,%L,%L,%L,%L,%L)',
 '10000000-0000-4000-8000-000000000001',:'bind'::jsonb->>'owner_member_id',:'bind'::jsonb->>'recipient_member_id',:'civil','UTC',:'instant','changed title','wrong duplicate','amor'),'40001');
SELECT public.qa_delivery_error(format('SELECT public.scheduled_note_create_v1(%L,%L,%L,%L,%L,%L,%L,%L,%L)',
 '10000000-0000-4000-8000-000000000090',:'bind'::jsonb->>'owner_member_id',:'bind'::jsonb->>'recipient_member_id',:'civil','UTC',:'instant','',repeat('a',8001),'unknown'),'22023');
SELECT public.qa_delivery_error(format('SELECT public.scheduled_note_create_v1(%L,%L,%L,%L,%L,%L,%L,%L,%L)',
 '10000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000001',:'bind'::jsonb->>'recipient_member_id',:'civil','UTC',:'instant','valid','valid','amor'),'42501');
-- D20/21 DST cases generated in next calendar year (future through normal deployment years).
SELECT make_date(extract(year FROM now())::int+1,3,1) + ((7-extract(dow FROM make_date(extract(year FROM now())::int+1,3,1))::int)%7+7) AS gap_day,
       make_date(extract(year FROM now())::int+1,11,1) + ((7-extract(dow FROM make_date(extract(year FROM now())::int+1,11,1))::int)%7) AS fold_day \gset
SELECT public.qa_delivery_assert(jsonb_array_length(public.scheduled_note_time_v1(:'gap_day'::date + time '02:30','America/New_York'))=0,'DST gap has no possible timestamp');
SELECT public.scheduled_note_time_v1(:'fold_day'::date + time '01:30','America/New_York') AS fold \gset
SELECT public.qa_delivery_assert(jsonb_array_length(:'fold'::jsonb)=2 AND (:'fold'::jsonb->0->>'instant')::timestamptz<>(:'fold'::jsonb->1->>'instant')::timestamptz,'DST fold offers two distinct explicit candidates');
SELECT public.qa_delivery_assert((SELECT array_agg((x->>'offset_minutes')::int ORDER BY (x->>'offset_minutes')::int) FROM jsonb_array_elements(:'fold'::jsonb)x)=ARRAY[-300,-240],'DST fold correct explicit offsets');
SELECT public.qa_delivery_error(format('SELECT public.scheduled_note_time_v1(%L,%L)',:'civil','not_a_real_zone'),'22023');
SELECT public.qa_delivery_error(format('SELECT public.scheduled_note_time_v1(%L,%L)','infinity','UTC'),'22023');
SELECT public.qa_delivery_error(format('SELECT public.scheduled_note_time_v1(%L,%L)',:'civil','EST'),'22023');
SELECT public.qa_delivery_error(format('SELECT public.scheduled_note_create_v1(%L,%L,%L,%L,%L,%L,%L,%L,%L)',
 '10000000-0000-4000-8000-000000000092',:'bind'::jsonb->>'owner_member_id',:'bind'::jsonb->>'recipient_member_id',:'civil','America/Guayaquil',:'instant','title','wrong zone roundtrip','amor'),'22023');
SELECT public.qa_delivery_assert(jsonb_array_length(public.scheduled_note_time_v1(:'civil'::timestamp,'Pacific/Kiritimati'))=1,'date line valid');
-- D11, D13 soft cancel and revision conflict on separate note.
SELECT public.scheduled_note_create_v1('10000000-0000-4000-8000-000000000002',(:'bind'::jsonb->>'owner_member_id')::uuid,(:'bind'::jsonb->>'recipient_member_id')::uuid,:'civil'::timestamp,'UTC',:'instant'::timestamptz,'QA EDIT','initial','amor') AS created_edit \gset
SELECT (:'created_edit'::jsonb->>'id') AS edit_id \gset
SELECT public.qa_delivery_assert((public.scheduled_note_edit_v1(:'edit_id'::uuid,1,:'civil'::timestamp,'UTC',:'instant'::timestamptz,'QA EDITED','revised','amor')->>'revision')::int=2,'owner edit CAS increments');
SELECT public.qa_delivery_error(format('SELECT public.scheduled_note_edit_v1(%L,1,%L,%L,%L,%L,%L,%L)',:'edit_id',:'civil','UTC',:'instant','stale','stale','amor'),'40001');
SELECT public.qa_delivery_assert((public.scheduled_note_transition_v1(:'edit_id'::uuid,2,'cancel')->>'revision')::int=3,'owner cancels by CAS');
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1(:'edit_id'::uuid)->>'status'='cancelled','cancel retains owned note private');
SELECT public.qa_delivery_error(format('SELECT public.scheduled_note_transition_v1(%L,3,%L)',:'edit_id','publish_now'),'40001');
-- D14 immediate explicit publication uses server time and does not alter original stored date.
SELECT public.scheduled_note_create_v1('10000000-0000-4000-8000-000000000003',(:'bind'::jsonb->>'owner_member_id')::uuid,(:'bind'::jsonb->>'recipient_member_id')::uuid,:'civil'::timestamp,'UTC',:'instant'::timestamptz,'QA PUBLISH','explicit now','amor') AS created_publish \gset
SELECT (:'created_publish'::jsonb->>'id') AS publish_id \gset
SELECT public.qa_delivery_assert((public.scheduled_note_transition_v1(:'publish_id'::uuid,1,'publish_now')->>'revision')::int=2,'explicit publish_now succeeds once');
SELECT public.qa_delivery_assert((public.scheduled_note_get_v1(:'publish_id'::uuid)->>'original_release_at')::timestamptz=:'instant'::timestamptz,'original planned instant preserved');
SELECT public.qa_delivery_assert((public.scheduled_note_get_v1(:'publish_id'::uuid)->>'release_at')::timestamptz<=clock_timestamp(),'effective release server time');
SELECT public.qa_delivery_error(format('SELECT public.scheduled_note_transition_v1(%L,1,%L)',:'publish_id','publish_now'),'40001');
-- A separate pending note survives a later unlink, so author can still cancel.
SELECT public.scheduled_note_create_v1('10000000-0000-4000-8000-000000000004',(:'bind'::jsonb->>'owner_member_id')::uuid,(:'bind'::jsonb->>'recipient_member_id')::uuid,:'civil'::timestamp,'UTC',:'instant'::timestamptz,'QA AFTER UNLINK','keep private','amor') AS unlink_note \gset
SELECT (:'unlink_note'::jsonb->>'id') AS unlink_note_id \gset
SELECT public.qa_delivery_assert(jsonb_array_length(public.scheduled_note_list_v1('owned',NULL,NULL,1)->'items')=1,'page limit works');
SELECT public.qa_delivery_error('SELECT public.scheduled_note_list_v1(''owned'',NULL,NULL,101)','22023');
-- D02 intended recipient cannot even discover ID/title/count.
SET LOCAL request.jwt.claim.sub='a2222222-2222-4222-8222-222222222222';
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1(:'note_id'::uuid) IS NULL,'recipient get before release no row');
SELECT public.qa_delivery_assert(jsonb_array_length(public.scheduled_note_list_v1('received')->'items')=1,'recipient list excludes future and cancelled, includes only explicit release');
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1(:'edit_id'::uuid) IS NULL,'recipient cancelled text inaccessible');
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1(:'publish_id'::uuid)->>'content'='explicit now','recipient explicit release visible');
SELECT public.qa_delivery_error(format('SELECT public.scheduled_note_transition_v1(%L,1,%L)',:'note_id','publish_now'),'42501');
-- Another owner can use the same request UUID without learning its original owner's note.
SELECT public.scheduled_note_binding_v1() AS reverse_bind \gset
SELECT public.scheduled_note_create_v1('10000000-0000-4000-8000-000000000001',(:'reverse_bind'::jsonb->>'owner_member_id')::uuid,(:'reverse_bind'::jsonb->>'recipient_member_id')::uuid,:'civil'::timestamp,'UTC',:'instant'::timestamptz,'QA RECIPROCAL PRIVATE','different owner same request','amor') AS reversed \gset
SELECT public.qa_delivery_assert((:'reversed'::jsonb->>'id')<>:'note_id','request key scoped by owner, server IDs distinct');
-- D07 outsider and anon denial; D23 guessed legacy child ID no parent.
SET LOCAL request.jwt.claim.sub='a3333333-3333-4333-8333-333333333333';
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1(:'note_id'::uuid) IS NULL,'outsider guessed ID denied');
SELECT public.qa_delivery_error(format('INSERT INTO public.note_replies(id,note_id,user_id,content) VALUES(%L,%L,auth.uid(),%L)','10000000-0000-4000-8000-000000000099',:'note_id','QA ILLEGAL CHILD'),'42501');
RESET ROLE;
SET LOCAL ROLE anon;
SET LOCAL request.jwt.claim.sub='';
DO $$ BEGIN
 BEGIN
  PERFORM public.scheduled_note_get_v1('10000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'FAIL: anon RPC executable';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
-- D03 synthetic trusted timer adjustment only, private table fresh, rollback.
UPDATE ne_note_private.scheduled_notes_v1 SET original_release_at=date_trunc('minute',statement_timestamp()),
 local_time=date_trunc('minute',statement_timestamp()) AT TIME ZONE 'UTC'
 WHERE id=:'note_id'::uuid;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='a2222222-2222-4222-8222-222222222222';
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1(:'note_id'::uuid)->>'content'='CANARY PRIVATE FUTURE','recipient due reads exactly authorized text');
SELECT public.qa_delivery_assert(jsonb_array_length(public.scheduled_note_list_v1('received')->'items')=2,'recipient due and explicit release in list');
SET LOCAL request.jwt.claim.sub='a1111111-1111-4111-8111-111111111111';
SELECT public.qa_delivery_error(format('SELECT public.scheduled_note_edit_v1(%L,1,%L,%L,%L,%L,%L,%L)',:'note_id',:'civil','UTC',:'instant','too late','too late','amor'),'40001');
SELECT public.qa_delivery_error(format('SELECT public.scheduled_note_transition_v1(%L,1,%L)',:'note_id','cancel'),'40001');
-- D04 D05 revoke then rejoin same space and account, new member UUID.
RESET ROLE;
DELETE FROM public.couple_members WHERE user_id='a2222222-2222-4222-8222-222222222222';
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='a2222222-2222-4222-8222-222222222222';
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1(:'note_id'::uuid) IS NULL,'revocation excludes due recipient');
RESET ROLE;
INSERT INTO public.couple_members(couple_id,user_id)
VALUES('aaaaaaaa-aaaa-4aaa-8aaa-000000000001','a2222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='a2222222-2222-4222-8222-222222222222';
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1(:'note_id'::uuid) IS NULL,'same pair and space with new membership row denied');
-- D06 new partner never gets old note. D04 author retains.
RESET ROLE;
DELETE FROM public.couple_members WHERE user_id='a2222222-2222-4222-8222-222222222222';
INSERT INTO public.couple_members(couple_id,user_id)
VALUES('aaaaaaaa-aaaa-4aaa-8aaa-000000000001','a3333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='a3333333-3333-4333-8333-333333333333';
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1(:'note_id'::uuid) IS NULL,'new partner not inferred');
SET LOCAL request.jwt.claim.sub='a1111111-1111-4111-8111-111111111111';
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1(:'note_id'::uuid)->>'content'='CANARY PRIVATE FUTURE','author retained after relink');
SELECT public.qa_delivery_assert((public.scheduled_note_transition_v1(:'unlink_note_id'::uuid,1,'cancel')->>'revision')::int=2,'owner can cancel pending original after link changed');
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1(:'unlink_note_id'::uuid)->>'status'='cancelled','unlinked cancellation remains private');
-- D17 legacy dates still visible for current pair, no reinterpretation.
SET LOCAL request.jwt.claim.sub='a3333333-3333-4333-8333-333333333333';
SELECT public.qa_delivery_assert((SELECT count(*)=3 FROM notes WHERE user_id='a1111111-1111-4111-8111-111111111111'),'legacy notes all three dates remain');
RESET ROLE;
ROLLBACK;
\echo PASS initial privacy/binding/legacy contract
