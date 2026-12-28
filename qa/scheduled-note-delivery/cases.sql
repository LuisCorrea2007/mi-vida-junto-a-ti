\set ON_ERROR_STOP on
DO $$ BEGIN
 IF to_regprocedure('public.scheduled_note_binding_v1()') IS NULL THEN RAISE EXCEPTION 'MISSING_FEATURE: scheduled_note_binding_v1'; END IF;
END $$;
BEGIN;
CREATE FUNCTION public.qa_delivery_assert(ok boolean,msg text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',msg; END IF; END $$;
GRANT EXECUTE ON FUNCTION public.qa_delivery_assert(boolean,text) TO authenticated,anon;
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
SELECT public.qa_delivery_assert((:'created'::jsonb->>'revision')::int=1,'created exactly revision1');
SELECT public.qa_delivery_assert((public.scheduled_note_get_v1('10000000-0000-4000-8000-000000000001')->>'content')='CANARY PRIVATE FUTURE','owner reads full text immediately');
SELECT public.qa_delivery_assert(jsonb_array_length(public.scheduled_note_list_v1('owned')->'items')=1,'owner list');
-- D09 retry same UUID and exact input does not duplicate.
SELECT public.qa_delivery_assert((public.scheduled_note_create_v1('10000000-0000-4000-8000-000000000001',(:'bind'::jsonb->>'owner_member_id')::uuid,(:'bind'::jsonb->>'recipient_member_id')::uuid,:'civil'::timestamp,'UTC',:'instant'::timestamptz,'QA FUTURE PRIVATE','CANARY PRIVATE FUTURE','amor')->>'revision')::int=1,'same request id and payload idempotent');
SELECT public.qa_delivery_assert(jsonb_array_length(public.scheduled_note_list_v1('owned')->'items')=1,'no duplicate row');
-- D02 intended recipient cannot even discover ID/title/count.
SET LOCAL request.jwt.claim.sub='a2222222-2222-4222-8222-222222222222';
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1('10000000-0000-4000-8000-000000000001') IS NULL,'recipient get before release no row');
SELECT public.qa_delivery_assert(jsonb_array_length(public.scheduled_note_list_v1('received')->'items')=0,'recipient list before release empty');
-- D07 outsider and anon denial; D23 guessed legacy child ID no parent.
SET LOCAL request.jwt.claim.sub='a3333333-3333-4333-8333-333333333333';
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1('10000000-0000-4000-8000-000000000001') IS NULL,'outsider guessed ID denied');
DO $$ BEGIN
 BEGIN
  INSERT INTO public.note_replies(id,note_id,user_id,content) VALUES('10000000-0000-4000-8000-000000000099','10000000-0000-4000-8000-000000000001',auth.uid(),'QA ILLEGAL CHILD');
  RAISE EXCEPTION 'FAIL: unauthorized child insert';
 EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL; END;
END $$;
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
UPDATE ne_note_private.scheduled_notes_v1 SET original_release_at=statement_timestamp()-interval '1 second',
 local_time=date_trunc('minute',statement_timestamp()-interval '1 second') AT TIME ZONE 'UTC'
 WHERE id='10000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='a2222222-2222-4222-8222-222222222222';
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1('10000000-0000-4000-8000-000000000001')->>'content'='CANARY PRIVATE FUTURE','recipient due reads exactly authorized text');
SELECT public.qa_delivery_assert(jsonb_array_length(public.scheduled_note_list_v1('received')->'items')=1,'recipient due in list');
-- D04 D05 revoke then rejoin same space and account, new member UUID.
RESET ROLE;
DELETE FROM public.couple_members WHERE user_id='a2222222-2222-4222-8222-222222222222';
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='a2222222-2222-4222-8222-222222222222';
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1('10000000-0000-4000-8000-000000000001') IS NULL,'revocation excludes due recipient');
RESET ROLE;
INSERT INTO public.couple_members(couple_id,user_id)
VALUES('aaaaaaaa-aaaa-4aaa-8aaa-000000000001','a2222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='a2222222-2222-4222-8222-222222222222';
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1('10000000-0000-4000-8000-000000000001') IS NULL,'same pair and space with new membership row denied');
-- D06 new partner never gets old note. D04 author retains.
RESET ROLE;
DELETE FROM public.couple_members WHERE user_id='a2222222-2222-4222-8222-222222222222';
INSERT INTO public.couple_members(couple_id,user_id)
VALUES('aaaaaaaa-aaaa-4aaa-8aaa-000000000001','a3333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='a3333333-3333-4333-8333-333333333333';
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1('10000000-0000-4000-8000-000000000001') IS NULL,'new partner not inferred');
SET LOCAL request.jwt.claim.sub='a1111111-1111-4111-8111-111111111111';
SELECT public.qa_delivery_assert(public.scheduled_note_get_v1('10000000-0000-4000-8000-000000000001')->>'content'='CANARY PRIVATE FUTURE','author retained after relink');
-- D17 legacy dates still visible for current pair, no reinterpretation.
SET LOCAL request.jwt.claim.sub='a3333333-3333-4333-8333-333333333333';
SELECT public.qa_delivery_assert((SELECT count(*)=3 FROM notes WHERE user_id='a1111111-1111-4111-8111-111111111111'),'legacy notes all three dates remain');
RESET ROLE;
ROLLBACK;
\echo PASS initial privacy/binding/legacy contract
