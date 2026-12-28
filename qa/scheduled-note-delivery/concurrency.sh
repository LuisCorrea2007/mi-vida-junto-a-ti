# Sourced by run-pg.sh only after GREEN assertions. p() is isolated socket psql.
# Two independent psql sessions. Positive PgSleep after mutation barrier plus
# observed blocking PID avoids guessing concurrency from a fixed sleep.
owner=a1111111-1111-4111-8111-111111111111
recipient=a2222222-2222-4222-8222-222222222222
space=aaaaaaaa-aaaa-4aaa-8aaa-000000000001
member_a=$(p -Atqc "SELECT id FROM couple_members WHERE user_id='$owner'")
member_b=$(p -Atqc "SELECT id FROM couple_members WHERE user_id='$recipient'")
member_b_created=$(p -Atqc "SELECT created_at FROM couple_members WHERE user_id='$recipient'")
bind_actor="SET ROLE authenticated; SET request.jwt.claim.sub='$owner';"
create_race_note(){
 p -Atqc "$bind_actor SELECT public.scheduled_note_create_v1('$1','$member_a','$member_b',date_trunc('minute',now()+interval '1 day') AT TIME ZONE 'UTC','UTC',date_trunc('minute',now()+interval '1 day'),'QA CONCURRENT','synthetic only','amor')->>'id';"
}
raceid=$(create_race_note 10000000-0000-4000-8000-000000000050)
unlinkid=$(create_race_note 10000000-0000-4000-8000-000000000051)
barrier(){
 for i in {1..100}; do
   if test "$(p -Atqc "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name='$1' AND state='active' AND wait_event='PgSleep')")" = t; then return 0; fi
   sleep 0.02
 done
 echo 'FAIL A PgSleep barrier not observed';return 1
}
blocked(){
 for i in {1..100}; do
   if test "$(p -Atqc "SELECT EXISTS (SELECT 1 FROM pg_stat_activity b JOIN pg_stat_activity a ON a.pid=ANY(pg_blocking_pids(b.pid)) WHERE b.application_name='$2' AND a.application_name='$1' AND b.wait_event_type='Lock')")" = t; then return 0; fi
   sleep 0.02
 done
 echo 'FAIL B lock blocked by A not observed';return 1
}
# D14 competing transitions on same expected revision. A holds mutation;
# B must wait and fail 40001 after seeing revision2, no second transition.
p -Atqc "SET application_name='delivery_cas_a'; $bind_actor BEGIN; SELECT public.scheduled_note_transition_v1('$raceid',1,'publish_now'); SELECT pg_sleep(3); COMMIT;" >"$d/cas-a.log" & apid=$!
barrier delivery_cas_a
p -Atqc "SET application_name='delivery_cas_b'; $bind_actor SELECT public.scheduled_note_transition_v1('$raceid',1,'cancel');" >"$d/cas-b.log" 2>&1 & bpid=$!
blocked delivery_cas_a delivery_cas_b
wait "$apid"
if wait "$bpid"; then echo 'FAIL stale competing transition succeeded';exit 1;fi
grep -q '40001' "$d/cas-b.log"
test "$(p -Atqc "SELECT revision=2 AND release_override_at IS NOT NULL AND canceled_at IS NULL FROM ne_note_private.scheduled_notes_v1 WHERE id='$raceid'")" = t
echo 'PASS real concurrent CAS: one publication, stale cancellation rejected'
# D15 uncommitted unlink locks original recipient membership. B tries publish,
# waits on real delete lock, sees missing member after commit and fails closed.
p -Atqc "SET application_name='delivery_unlink_a'; BEGIN; DELETE FROM couple_members WHERE id='$member_b'; SELECT pg_sleep(3); COMMIT;" >"$d/unlink-a.log" & apid=$!
barrier delivery_unlink_a
p -Atqc "SET application_name='delivery_unlink_b'; $bind_actor SELECT public.scheduled_note_transition_v1('$unlinkid',1,'publish_now');" >"$d/unlink-b.log" 2>&1 & bpid=$!
blocked delivery_unlink_a delivery_unlink_b
wait "$apid"
if wait "$bpid"; then echo 'FAIL publication succeeded after concurrent unlink';exit 1;fi
grep -q '42501' "$d/unlink-b.log"
test "$(p -Atqc "SELECT revision=1 AND release_override_at IS NULL FROM ne_note_private.scheduled_notes_v1 WHERE id='$unlinkid'")" = t
test "$(p -Atqc "SET ROLE authenticated; SET request.jwt.claim.sub='$recipient'; SELECT public.scheduled_note_get_v1('$raceid') IS NULL;")" = t
# Restore exact synthetic original member identity, not a real account.
p -c "INSERT INTO couple_members(id,couple_id,user_id,created_at) VALUES('$member_b','$space','$recipient','$member_b_created')" >/dev/null
test "$(fingerprint)" = "$before"
echo 'PASS concurrent revocation blocks publication; original legacy fixture restored exactly'
# D33: A holds existing due note row, B received detail/list passes initial
# authorization and waits on row. C revokes membership and commits while
# A is still sleeping. In-flight response must then freshly deny at serialization.
for mode in detail list; do
 app_a="delivery_read_${mode}_a"
 app_b="delivery_read_${mode}_b"
 p -Atqc "SET application_name='$app_a'; BEGIN; SELECT id FROM ne_note_private.scheduled_notes_v1 WHERE id='$raceid' FOR UPDATE; SELECT pg_sleep(4); COMMIT;" >"$d/read-$mode-a.log" & apid=$!
 barrier "$app_a"
 if [ "$mode" = detail ]; then
   read_expr="coalesce(public.scheduled_note_get_v1('$raceid')::text,'NULL')"
   expected='NULL'
 else
   read_expr="jsonb_array_length(public.scheduled_note_list_v1('received')->'items')"
   expected='0'
 fi
 p -Atqc "SET application_name='$app_b'; SET ROLE authenticated; SET request.jwt.claim.sub='$recipient'; SELECT $read_expr;" >"$d/read-$mode-b.log" 2>&1 & bpid=$!
 blocked "$app_a" "$app_b"
 # C really commits before A releases; no membership row lock held by B.
 p -c "DELETE FROM couple_members WHERE id='$member_b'" >/dev/null
 test "$(p -Atqc "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='$app_a' AND wait_event='PgSleep') AND NOT EXISTS(SELECT 1 FROM couple_members WHERE id='$member_b')")" = t
 wait "$apid"
 wait "$bpid"
 test "$(cat "$d/read-$mode-b.log")" = "$expected" || { echo "FAIL $mode leaked after revocation while row lock waited"; exit 1; }
 p -c "INSERT INTO couple_members(id,couple_id,user_id,created_at) VALUES('$member_b','$space','$recipient','$member_b_created')" >/dev/null
 test "$(fingerprint)" = "$before"
 echo "PASS read-after-wait $mode: observed B blocked, C unlinked, no payload serialized"
done
