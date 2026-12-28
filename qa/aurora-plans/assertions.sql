\set ON_ERROR_STOP on
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$
DECLARE r integer; original timestamptz; done_clock timestamptz;
BEGIN
 SELECT count(*) INTO r FROM events;
 IF r<>1 THEN RAISE EXCEPTION 'FAIL outsider event isolation: %',r; END IF;
 IF EXISTS(SELECT 1 FROM goal_contributions WHERE id='40000000-0000-4000-8000-000000000001') OR EXISTS(SELECT 1 FROM event_responses WHERE id='50000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'FAIL legacy cross-parent row visible'; END IF;
 UPDATE couple_tasks SET title='Compartido',assigned_to='22222222-2222-4222-8222-222222222222'
 WHERE id='20000000-0000-4000-8000-000000000001';
 GET DIAGNOSTICS r=ROW_COUNT;
 IF r<>1 THEN RAISE EXCEPTION 'FAIL partner edit'; END IF;
 SELECT updated_at INTO original FROM couple_tasks WHERE id='20000000-0000-4000-8000-000000000001';
 UPDATE couple_tasks SET is_done=true WHERE id='20000000-0000-4000-8000-000000000001' AND updated_at=original;
 IF NOT EXISTS(SELECT 1 FROM couple_tasks WHERE id='20000000-0000-4000-8000-000000000001' AND is_done AND done_by=auth.uid() AND done_at IS NOT NULL) THEN RAISE EXCEPTION 'FAIL actor completion'; END IF;
 UPDATE couple_tasks SET is_done=false WHERE id='20000000-0000-4000-8000-000000000001' AND updated_at=original;
 GET DIAGNOSTICS r=ROW_COUNT;
 IF r<>0 THEN RAISE EXCEPTION 'FAIL stale CAS'; END IF;
 SELECT done_at INTO done_clock FROM couple_tasks WHERE id='20000000-0000-4000-8000-000000000001';
 UPDATE couple_tasks SET title='Edit while done' WHERE id='20000000-0000-4000-8000-000000000001';
 IF NOT EXISTS(SELECT 1 FROM couple_tasks WHERE done_at=done_clock AND done_by=auth.uid()) THEN RAISE EXCEPTION 'FAIL history changed'; END IF;
 UPDATE couple_tasks SET is_done=false WHERE id='20000000-0000-4000-8000-000000000001';
 IF NOT EXISTS(SELECT 1 FROM couple_tasks WHERE id='20000000-0000-4000-8000-000000000001' AND NOT is_done AND done_by IS NULL AND done_at IS NULL) THEN RAISE EXCEPTION 'FAIL reopen'; END IF;
 BEGIN UPDATE couple_tasks SET assigned_to='33333333-3333-4333-8333-333333333333' WHERE id='20000000-0000-4000-8000-000000000001'; RAISE EXCEPTION 'FAIL outside assignment'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE couple_tasks SET user_id=auth.uid() WHERE id='20000000-0000-4000-8000-000000000001'; RAISE EXCEPTION 'FAIL task ownership'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE couple_goals SET title='Meta compartida',is_completed=true WHERE id='30000000-0000-4000-8000-000000000001';
 GET DIAGNOSTICS r=ROW_COUNT;
 IF r<>1 THEN RAISE EXCEPTION 'FAIL goal edit'; END IF;
 INSERT INTO goal_contributions(goal_id,user_id,amount) VALUES ('30000000-0000-4000-8000-000000000001',auth.uid(),25);
 BEGIN INSERT INTO goal_contributions(goal_id,user_id,amount) VALUES ('30000000-0000-4000-8000-000000000003',auth.uid(),25); RAISE EXCEPTION 'FAIL outside goal contribution'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO goal_contributions(goal_id,user_id,amount) VALUES ('30000000-0000-4000-8000-000000000001',auth.uid(),-25); RAISE EXCEPTION 'FAIL negative contribution'; EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO event_responses(event_id,user_id,response_status) VALUES ('10000000-0000-4000-8000-000000000001',auth.uid(),'aceptada');
 INSERT INTO event_responses(event_id,user_id,response_status) VALUES ('10000000-0000-4000-8000-000000000001',auth.uid(),'rechazada') ON CONFLICT(event_id,user_id) DO UPDATE SET event_id=excluded.event_id,user_id=excluded.user_id,response_status=excluded.response_status;
 SELECT count(*) INTO r FROM event_responses WHERE event_id='10000000-0000-4000-8000-000000000001' AND response_status='rechazada';
 IF r<>1 THEN RAISE EXCEPTION 'FAIL idempotent RSVP'; END IF;
 BEGIN INSERT INTO event_responses(event_id,user_id,response_status) VALUES ('10000000-0000-4000-8000-000000000003',auth.uid(),'aceptada'); RAISE EXCEPTION 'FAIL outside RSVP'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE event_responses SET response_status='inventada'; RAISE EXCEPTION 'FAIL invalid RSVP'; EXCEPTION WHEN check_violation THEN NULL; END;
 DELETE FROM couple_tasks WHERE id='20000000-0000-4000-8000-000000000001';
 GET DIAGNOSTICS r=ROW_COUNT;
 IF r<>0 THEN RAISE EXCEPTION 'FAIL partner delete'; END IF;
 DELETE FROM couple_goals WHERE id='30000000-0000-4000-8000-000000000001';
 GET DIAGNOSTICS r=ROW_COUNT;
 IF r<>0 THEN RAISE EXCEPTION 'FAIL partner delete goal'; END IF;
END $$;
SELECT 'PASS partner edit/task completion server attribution, stale CAS, history, owner, assignment, goals/positive contribution, idempotent RSVP, outsider and delete isolation';
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
DO $$ BEGIN
 UPDATE events SET recurrence_rule='FREQ=MONTHLY',reminder_minutes=15 WHERE id='10000000-0000-4000-8000-000000000001';
 IF NOT EXISTS(SELECT 1 FROM events WHERE recurrence_rule='FREQ=MONTHLY' AND reminder_minutes=15) THEN RAISE EXCEPTION 'FAIL event recurrence edit'; END IF;
 BEGIN UPDATE events SET recurrence_rule='FREQ=X'; RAISE EXCEPTION 'FAIL recurrence validation'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN UPDATE events SET reminder_minutes=-1; RAISE EXCEPTION 'FAIL reminder validation'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN UPDATE events SET time=NULL; RAISE EXCEPTION 'FAIL all day reminder validation'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SELECT 'PASS recurrence/alerts validation';
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM couple_tasks WHERE id='20000000-0000-4000-8000-000000000001') OR EXISTS(SELECT 1 FROM couple_goals WHERE id='30000000-0000-4000-8000-000000000001') OR EXISTS(SELECT 1 FROM goal_contributions) OR EXISTS(SELECT 1 FROM event_responses) THEN RAISE EXCEPTION 'FAIL outsider read'; END IF;
END $$;
SELECT 'PASS third account cannot read private plans or responses';
RESET ROLE;
