-- Opt-in scheduled text notes only. No DML or publication changes to legacy notes,
-- capsules, media, notifications, or membership. Version collision fails closed.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='20s';
LOCK TABLE public.couple_members IN SHARE MODE;
DO $guard$
BEGIN
 IF to_regnamespace('ne_note_private') IS NOT NULL OR EXISTS (
   SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname IN ('scheduled_note_binding_v1','scheduled_note_time_v1',
     'scheduled_note_create_v1','scheduled_note_list_v1','scheduled_note_get_v1','scheduled_note_edit_v1','scheduled_note_transition_v1'))
 THEN RAISE EXCEPTION 'scheduled note version already exists; inspect metadata before applying'; END IF;
 IF EXISTS(SELECT 1 FROM pg_publication WHERE puballtables)
 THEN RAISE EXCEPTION 'all-tables publication incompatible with private scheduled notes'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.couple_members'::regclass AND relrowsecurity)
 OR (SELECT count(*) FROM pg_attribute WHERE attrelid='public.couple_members'::regclass AND attnum>0
   AND NOT attisdropped AND attname IN ('id','user_id','couple_id') AND atttypid='uuid'::regtype AND attnotnull)<>3
 OR NOT EXISTS(SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
   WHERE c.conrelid='public.couple_members'::regclass AND c.contype='p' AND cardinality(c.conkey)=1 AND a.attname='id')
 OR NOT EXISTS(SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
   WHERE c.conrelid='public.couple_members'::regclass AND c.contype IN ('u','p') AND cardinality(c.conkey)=1 AND a.attname='user_id')
 OR EXISTS(SELECT 1 FROM (VALUES ('authenticated'),('anon')) r(role_name)
   WHERE has_table_privilege(r.role_name,'public.couple_members','INSERT,UPDATE,TRUNCATE,TRIGGER')
     OR has_any_column_privilege(r.role_name,'public.couple_members','INSERT,UPDATE'))
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='couple_members' AND cmd IN ('ALL','INSERT','UPDATE'))
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='couple_members' AND cmd IN ('ALL','DELETE'))<>1
 OR NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='couple_members'
   AND cmd='DELETE' AND roles='{authenticated}'::name[] AND qual='(user_id = auth.uid())' AND with_check IS NULL)
 THEN RAISE EXCEPTION 'unexpected membership identity or authorization metadata'; END IF;
 -- Do not rely on a generation token if a changed join/create path can reuse
 -- a deleted membership UUID. Pin the deployed source contracts, not IDs.
 IF NOT EXISTS(SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum
  WHERE d.adrelid='public.couple_members'::regclass AND a.attname='id'
    AND pg_get_expr(d.adbin,d.adrelid) IN ('gen_random_uuid()','pg_catalog.gen_random_uuid()'))
 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.couple_members'::regclass AND NOT tgisinternal)<>1
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.couple_members'::regclass AND NOT tgisinternal
   AND tgname='couple_members_capacity' AND tgenabled='O' AND tgtype=7
   AND tgfoid=to_regprocedure('public.enforce_couple_capacity()'))
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.enforce_couple_capacity()')
   AND prosecdef AND provolatile='v' AND proconfig=ARRAY['search_path=pg_catalog']
   AND md5(prosrc)='1ffd420a96d7760ff4f1095d67926b04')
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.create_couple_space()')
   AND prosecdef AND provolatile='v' AND proconfig=ARRAY['search_path=pg_catalog']
   AND md5(prosrc)='188a443db3d74028819bdc874440db5e')
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.join_couple_space(text)')
   AND prosecdef AND provolatile='v' AND proconfig=ARRAY['search_path=pg_catalog']
   AND md5(prosrc)='941beee917444ac3a148b13b77050d26')
 OR has_function_privilege('authenticated','public.enforce_couple_capacity()','EXECUTE')
 OR has_function_privilege('anon','public.enforce_couple_capacity()','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.create_couple_space()','EXECUTE')
 OR has_function_privilege('anon','public.create_couple_space()','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.join_couple_space(text)','EXECUTE')
 OR has_function_privilege('anon','public.join_couple_space(text)','EXECUTE')
 THEN RAISE EXCEPTION 'unexpected membership generation or approved RPC metadata'; END IF;
END $guard$;

CREATE SCHEMA ne_note_private;
REVOKE ALL ON SCHEMA ne_note_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE ne_note_private.scheduled_notes_v1(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL,
 create_fingerprint bytea NOT NULL CHECK(octet_length(create_fingerprint)=32),
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 recipient_id uuid NOT NULL,
 couple_id uuid NOT NULL,
 owner_member_id uuid NOT NULL,
 recipient_member_id uuid NOT NULL,
 title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 140),
 content text NOT NULL CHECK(char_length(content)<=8000),
 category text NOT NULL CHECK(category IN ('amor','recuerdo','plan','gracias','perdon','otro')),
 local_time timestamp NOT NULL CHECK(isfinite(local_time) AND date_trunc('minute',local_time)=local_time),
 zone_name text NOT NULL CHECK(char_length(zone_name) BETWEEN 1 AND 128),
 original_release_at timestamptz NOT NULL CHECK(isfinite(original_release_at)),
 release_override_at timestamptz CHECK(isfinite(release_override_at)),
 canceled_at timestamptz CHECK(isfinite(canceled_at)),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>=1),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(owner_id,request_id),
 CHECK(owner_id<>recipient_id AND owner_member_id<>recipient_member_id),
 CHECK(canceled_at IS NULL OR release_override_at IS NULL)
);
ALTER TABLE ne_note_private.scheduled_notes_v1 ENABLE ROW LEVEL SECURITY;
-- No role policies: only narrow explicitly authorized SECURITY DEFINER RPCs.
REVOKE ALL ON TABLE ne_note_private.scheduled_notes_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX scheduled_note_owner_cursor ON ne_note_private.scheduled_notes_v1(owner_id,created_at DESC,id DESC);
CREATE INDEX scheduled_note_recipient_cursor ON ne_note_private.scheduled_notes_v1(recipient_id,created_at DESC,id DESC) WHERE canceled_at IS NULL;

CREATE FUNCTION ne_note_private.require_actor() RETURNS uuid
LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE='42501'; END IF;
 RETURN actor;
END $$;

-- Exact membership generation. The lock-taking variant is volatile and
-- re-reads after locks: a membership DELETE which was waiting/committed
-- cannot yield a stale pair. Lock all current rows in stable UUID order.
CREATE FUNCTION ne_note_private.binding(actor uuid, take_locks boolean) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog AS $$
DECLARE space uuid; me uuid; other_user uuid; other_id uuid;
BEGIN
 SELECT m.couple_id INTO space FROM public.couple_members m WHERE m.user_id=actor;
 IF space IS NULL THEN RETURN NULL; END IF;
 IF take_locks THEN
   PERFORM m.id FROM public.couple_members m WHERE m.couple_id=space ORDER BY m.id FOR UPDATE;
 END IF;
 SELECT m.id INTO me FROM public.couple_members m WHERE m.couple_id=space AND m.user_id=actor;
 IF me IS NULL OR (SELECT count(*) FROM public.couple_members m WHERE m.couple_id=space)<>2 THEN RETURN NULL; END IF;
 SELECT m.id,m.user_id INTO other_id,other_user FROM public.couple_members m WHERE m.couple_id=space AND m.user_id<>actor;
 IF other_id IS NULL THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('couple_id',space,'owner_member_id',me,'recipient_member_id',other_id,'recipient_id',other_user);
END $$;

CREATE FUNCTION ne_note_private.exact_link(s ne_note_private.scheduled_notes_v1) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT (SELECT count(*) FROM public.couple_members m WHERE m.couple_id=s.couple_id)=2
 AND EXISTS(SELECT 1 FROM public.couple_members m WHERE m.id=s.owner_member_id AND m.user_id=s.owner_id AND m.couple_id=s.couple_id)
 AND EXISTS(SELECT 1 FROM public.couple_members m WHERE m.id=s.recipient_member_id AND m.user_id=s.recipient_id AND m.couple_id=s.couple_id);
$$;
CREATE FUNCTION ne_note_private.assert_locked_link(s ne_note_private.scheduled_notes_v1) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog AS $$
DECLARE bind jsonb;
BEGIN
 bind:=ne_note_private.binding(s.owner_id,true);
 IF bind IS NULL OR (bind->>'couple_id')::uuid<>s.couple_id
   OR (bind->>'owner_member_id')::uuid<>s.owner_member_id
   OR (bind->>'recipient_member_id')::uuid<>s.recipient_member_id
   OR (bind->>'recipient_id')::uuid<>s.recipient_id
 THEN RAISE EXCEPTION 'link_changed' USING ERRCODE='42501'; END IF;
END $$;

CREATE FUNCTION ne_note_private.validate_zone_civil(civil timestamp,zone text) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog AS $$
BEGIN
 IF civil IS NULL OR NOT isfinite(civil) OR date_trunc('minute',civil)<>civil
   OR civil < (clock_timestamp() AT TIME ZONE 'UTC')-interval '1 day'
   OR civil > (clock_timestamp() AT TIME ZONE 'UTC')+interval '10 years 1 day'
   OR zone IS NULL OR char_length(zone)>128
   OR (zone<>'UTC' AND zone !~ '^[A-Za-z][A-Za-z0-9_.+-]*(/[A-Za-z0-9_.+-]+)+$')
   OR zone ~ '^(posix|right|SystemV)/'
   OR NOT EXISTS(SELECT 1 FROM pg_timezone_names t WHERE t.name=zone)
 THEN RAISE EXCEPTION 'invalid_local_time_or_zone' USING ERRCODE='22023'; END IF;
END $$;
CREATE FUNCTION ne_note_private.validate_instant(civil timestamp,zone text,instant timestamptz) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog AS $$
BEGIN
 PERFORM ne_note_private.validate_zone_civil(civil,zone);
 IF instant IS NULL OR NOT isfinite(instant) OR date_trunc('minute',instant)<>instant
   OR instant<=clock_timestamp() OR instant>clock_timestamp()+interval '10 years'
   OR (instant AT TIME ZONE zone)<>civil
   OR abs(extract(epoch FROM (civil-(instant AT TIME ZONE 'UTC'))))>14*3600
 THEN RAISE EXCEPTION 'invalid_release_instant' USING ERRCODE='22023'; END IF;
END $$;
CREATE FUNCTION ne_note_private.validate_text(title text,body text,category text) RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
BEGIN
 IF title IS NULL OR char_length(btrim(title)) NOT BETWEEN 1 AND 140 OR char_length(title)>140
   OR body IS NULL OR char_length(body)>8000 OR category IS NULL
   OR category NOT IN ('amor','recuerdo','plan','gracias','perdon','otro')
 THEN RAISE EXCEPTION 'invalid_note_content' USING ERRCODE='22023'; END IF;
END $$;

CREATE FUNCTION ne_note_private.note_json(s ne_note_private.scheduled_notes_v1,actor uuid,server_now timestamptz,full_body boolean) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',s.id,'revision',s.revision,'title',s.title,'category',s.category,
   'release_at',coalesce(s.release_override_at,s.original_release_at),'original_release_at',s.original_release_at,
   'local_time',s.local_time,'zone_name',s.zone_name,'created_at',s.created_at,'updated_at',s.updated_at,
   'is_owner',actor=s.owner_id,
   'status',CASE WHEN s.canceled_at IS NOT NULL THEN 'cancelled'
     WHEN NOT ne_note_private.exact_link(s) THEN 'link_changed'
     WHEN coalesce(s.release_override_at,s.original_release_at)<=server_now THEN 'available'
     ELSE 'pending' END)
 || CASE WHEN actor=s.owner_id THEN jsonb_build_object('recipient_id',s.recipient_id) ELSE '{}'::jsonb END
 || CASE WHEN full_body THEN jsonb_build_object('content',s.content) ELSE '{}'::jsonb END;
$$;
CREATE FUNCTION public.scheduled_note_binding_v1() RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT ne_note_private.binding(ne_note_private.require_actor(),false);
$$;
CREATE FUNCTION public.scheduled_note_time_v1(local_time timestamp,zone_name text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb; server_now timestamptz:=clock_timestamp();
BEGIN
 PERFORM ne_note_private.require_actor();
 PERFORM ne_note_private.validate_zone_civil(local_time,zone_name);
 SELECT coalesce(jsonb_agg(jsonb_build_object('instant',c.instant,'offset_minutes',c.off) ORDER BY c.instant),'[]'::jsonb) INTO result
 FROM (
   SELECT (local_time-make_interval(mins=>m)) AT TIME ZONE 'UTC' AS instant,m AS off
   FROM generate_series(-840,840) m
 ) c
 WHERE c.instant AT TIME ZONE zone_name=local_time AND c.instant>server_now AND c.instant<=server_now+interval '10 years';
 IF jsonb_array_length(result)>2 THEN RAISE EXCEPTION 'unusual_zone_transition_choose_another_time' USING ERRCODE='22023'; END IF;
 RETURN result;
END $$;

CREATE FUNCTION public.scheduled_note_create_v1(request_id uuid,owner_member uuid,recipient_member uuid,
 local_time timestamp,zone_name text,instant timestamptz,note_title text,note_content text,note_category text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=ne_note_private.require_actor(); bind jsonb; sig bytea; s ne_note_private.scheduled_notes_v1;
BEGIN
 PERFORM ne_note_private.validate_text(note_title,note_content,note_category);
 IF request_id IS NULL OR owner_member IS NULL OR recipient_member IS NULL OR local_time IS NULL OR zone_name IS NULL OR instant IS NULL OR char_length(zone_name)>128 THEN
   RAISE EXCEPTION 'invalid_note_request' USING ERRCODE='22023'; END IF;
 -- Scoped idempotency fingerprint includes immutable binding; stable even after
 -- editing or due time. An exact retry returns owned existing note, never retargets.
 sig:=sha256(convert_to(jsonb_build_array(owner_member,recipient_member,local_time,zone_name,
     instant AT TIME ZONE 'UTC',btrim(note_title),note_content,note_category)::text,'UTF8'));
 SELECT * INTO s FROM ne_note_private.scheduled_notes_v1 n WHERE n.owner_id=actor AND n.request_id=scheduled_note_create_v1.request_id;
 IF FOUND THEN
   IF s.create_fingerprint<>sig THEN RAISE EXCEPTION 'note_request_conflict' USING ERRCODE='40001'; END IF;
   RETURN jsonb_build_object('id',s.id,'revision',s.revision);
 END IF;
 bind:=ne_note_private.binding(actor,true);
 IF bind IS NULL OR (bind->>'owner_member_id')::uuid<>owner_member OR (bind->>'recipient_member_id')::uuid<>recipient_member
 THEN RAISE EXCEPTION 'link_changed' USING ERRCODE='42501'; END IF;
 PERFORM ne_note_private.validate_instant(local_time,zone_name,instant);
 INSERT INTO ne_note_private.scheduled_notes_v1(request_id,create_fingerprint,owner_id,recipient_id,couple_id,
   owner_member_id,recipient_member_id,title,content,category,local_time,zone_name,original_release_at)
 VALUES(request_id,sig,actor,(bind->>'recipient_id')::uuid,(bind->>'couple_id')::uuid,owner_member,recipient_member,
   btrim(note_title),note_content,note_category,local_time,zone_name,instant)
 ON CONFLICT ON CONSTRAINT scheduled_notes_v1_owner_id_request_id_key DO NOTHING RETURNING * INTO s;
 IF NOT FOUND THEN
   SELECT * INTO s FROM ne_note_private.scheduled_notes_v1 n WHERE n.owner_id=actor AND n.request_id=scheduled_note_create_v1.request_id;
   IF NOT FOUND OR s.create_fingerprint<>sig THEN RAISE EXCEPTION 'note_request_conflict' USING ERRCODE='40001'; END IF;
 END IF;
 RETURN jsonb_build_object('id',s.id,'revision',s.revision);
END $$;

CREATE FUNCTION public.scheduled_note_list_v1(box text,after_at timestamptz DEFAULT NULL,after_id uuid DEFAULT NULL,page_limit integer DEFAULT 30) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=ne_note_private.require_actor(); server_now timestamptz:=statement_timestamp(); items jsonb; locked_ids uuid[];
BEGIN
 IF box IS NULL OR box NOT IN ('owned','received') OR page_limit IS NULL OR page_limit NOT BETWEEN 1 AND 100
 OR (after_at IS NULL)<>(after_id IS NULL) OR (after_at IS NOT NULL AND NOT isfinite(after_at))
 THEN RAISE EXCEPTION 'invalid_note_page' USING ERRCODE='22023'; END IF;
 -- Read row locks serialize with edits/cancel at the publication boundary.
 -- Initial authorization may be stale if the SELECT waits. Retain only IDs
 -- under lock and explicitly reauthorize + serialize in the next statement.
 SELECT coalesce(array_agg(n.id),'{}'::uuid[]) INTO locked_ids FROM (
   SELECT s.id FROM ne_note_private.scheduled_notes_v1 s
   WHERE ((box='owned' AND s.owner_id=actor) OR (box='received' AND s.recipient_id=actor
     AND s.canceled_at IS NULL AND coalesce(s.release_override_at,s.original_release_at)<=server_now AND ne_note_private.exact_link(s)))
   AND (after_at IS NULL OR (s.created_at,s.id)<(after_at,after_id))
   ORDER BY s.created_at DESC,s.id DESC LIMIT page_limit FOR SHARE
 ) n;
 server_now:=clock_timestamp();
 SELECT coalesce(jsonb_agg(ne_note_private.note_json(s,actor,server_now,false) ORDER BY s.created_at DESC,s.id DESC),'[]'::jsonb) INTO items
 FROM ne_note_private.scheduled_notes_v1 s WHERE s.id=ANY(locked_ids)
 AND ((box='owned' AND s.owner_id=actor) OR (box='received' AND s.recipient_id=actor
     AND s.canceled_at IS NULL AND coalesce(s.release_override_at,s.original_release_at)<=server_now AND ne_note_private.exact_link(s)));
 RETURN jsonb_build_object('server_now',server_now,'items',items);
END $$;
CREATE FUNCTION public.scheduled_note_get_v1(note_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=ne_note_private.require_actor(); server_now timestamptz:=statement_timestamp(); locked_id uuid; result jsonb;
BEGIN
 SELECT n.id INTO locked_id FROM ne_note_private.scheduled_notes_v1 n WHERE n.id=note_id AND
 (n.owner_id=actor OR (n.recipient_id=actor AND n.canceled_at IS NULL
  AND coalesce(n.release_override_at,n.original_release_at)<=server_now AND ne_note_private.exact_link(n))) FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 -- A recipient may have unlinked while waiting on the note row. The
 -- recheck and serialization are in one fresh statement snapshot so a
 -- revoked link can never become a link_changed reply containing payload.
 server_now:=clock_timestamp();
 SELECT ne_note_private.note_json(n,actor,server_now,true) INTO result FROM ne_note_private.scheduled_notes_v1 n
 WHERE n.id=locked_id AND (n.owner_id=actor OR (n.recipient_id=actor AND n.canceled_at IS NULL
  AND coalesce(n.release_override_at,n.original_release_at)<=server_now AND ne_note_private.exact_link(n)));
 RETURN result;
END $$;
CREATE FUNCTION public.scheduled_note_edit_v1(note_id uuid,expected_revision bigint,local_time timestamp,
 zone_name text,instant timestamptz,note_title text,note_content text,note_category text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=ne_note_private.require_actor(); s ne_note_private.scheduled_notes_v1;
BEGIN
 SELECT * INTO s FROM ne_note_private.scheduled_notes_v1 n WHERE n.id=note_id AND n.owner_id=actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'note_unavailable' USING ERRCODE='42501'; END IF;
 IF expected_revision IS DISTINCT FROM s.revision OR s.canceled_at IS NOT NULL OR coalesce(s.release_override_at,s.original_release_at)<=clock_timestamp()
 THEN RAISE EXCEPTION 'note_conflict_or_already_available' USING ERRCODE='40001'; END IF;
 PERFORM ne_note_private.assert_locked_link(s);
 IF coalesce(s.release_override_at,s.original_release_at)<=clock_timestamp()
 THEN RAISE EXCEPTION 'note_already_available' USING ERRCODE='40001'; END IF;
 PERFORM ne_note_private.validate_text(note_title,note_content,note_category);
 PERFORM ne_note_private.validate_instant(local_time,zone_name,instant);
 -- Check after validation too (tz catalog work may cross boundary).
 IF coalesce(s.release_override_at,s.original_release_at)<=clock_timestamp()
 THEN RAISE EXCEPTION 'note_already_available' USING ERRCODE='40001'; END IF;
 UPDATE ne_note_private.scheduled_notes_v1 n SET title=btrim(note_title),content=note_content,category=note_category,
 local_time=scheduled_note_edit_v1.local_time,zone_name=scheduled_note_edit_v1.zone_name,original_release_at=instant,
 revision=n.revision+1,updated_at=clock_timestamp() WHERE n.id=s.id RETURNING * INTO s;
 RETURN jsonb_build_object('id',s.id,'revision',s.revision);
END $$;
CREATE FUNCTION public.scheduled_note_transition_v1(note_id uuid,expected_revision bigint,action text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=ne_note_private.require_actor(); s ne_note_private.scheduled_notes_v1; at_server timestamptz;
BEGIN
 IF action IS NULL OR action NOT IN ('cancel','publish_now') THEN RAISE EXCEPTION 'invalid_note_action' USING ERRCODE='22023'; END IF;
 SELECT * INTO s FROM ne_note_private.scheduled_notes_v1 n WHERE n.id=note_id AND n.owner_id=actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'note_unavailable' USING ERRCODE='42501'; END IF;
 IF expected_revision IS DISTINCT FROM s.revision OR s.canceled_at IS NOT NULL OR coalesce(s.release_override_at,s.original_release_at)<=clock_timestamp()
 THEN RAISE EXCEPTION 'note_conflict_or_already_available' USING ERRCODE='40001'; END IF;
 IF action='publish_now' THEN PERFORM ne_note_private.assert_locked_link(s); END IF;
 at_server:=clock_timestamp();
 IF coalesce(s.release_override_at,s.original_release_at)<=at_server
 THEN RAISE EXCEPTION 'note_already_available' USING ERRCODE='40001'; END IF;
 UPDATE ne_note_private.scheduled_notes_v1 n SET
 canceled_at=CASE WHEN action='cancel' THEN at_server ELSE NULL END,
 release_override_at=CASE WHEN action='publish_now' THEN at_server ELSE NULL END,
 revision=n.revision+1,updated_at=at_server WHERE n.id=s.id RETURNING * INTO s;
 RETURN jsonb_build_object('id',s.id,'revision',s.revision);
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ne_note_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.scheduled_note_binding_v1(),public.scheduled_note_time_v1(timestamp,text),
 public.scheduled_note_create_v1(uuid,uuid,uuid,timestamp,text,timestamptz,text,text,text),
 public.scheduled_note_list_v1(text,timestamptz,uuid,integer),public.scheduled_note_get_v1(uuid),
 public.scheduled_note_edit_v1(uuid,bigint,timestamp,text,timestamptz,text,text,text),
 public.scheduled_note_transition_v1(uuid,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.scheduled_note_binding_v1(),public.scheduled_note_time_v1(timestamp,text),
 public.scheduled_note_create_v1(uuid,uuid,uuid,timestamp,text,timestamptz,text,text,text),
 public.scheduled_note_list_v1(text,timestamptz,uuid,integer),public.scheduled_note_get_v1(uuid),
 public.scheduled_note_edit_v1(uuid,bigint,timestamp,text,timestamptz,text,text,text),
 public.scheduled_note_transition_v1(uuid,bigint,text) TO authenticated;
DO $post$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_publication_tables WHERE schemaname='ne_note_private')
 OR EXISTS(SELECT 1 FROM pg_publication WHERE puballtables)
 OR EXISTS(SELECT 1 FROM (VALUES ('authenticated'),('anon'),('service_role')) r(role_name)
 WHERE has_schema_privilege(r.role_name,'ne_note_private','USAGE,CREATE')
 OR has_table_privilege(r.role_name,'ne_note_private.scheduled_notes_v1','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 OR has_any_column_privilege(r.role_name,'ne_note_private.scheduled_notes_v1','SELECT,INSERT,UPDATE,REFERENCES'))
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='ne_note_private' AND (has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE')))
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname IN('scheduled_note_binding_v1','scheduled_note_time_v1','scheduled_note_create_v1','scheduled_note_list_v1','scheduled_note_get_v1','scheduled_note_edit_v1','scheduled_note_transition_v1')
  AND (NOT p.prosecdef OR NOT has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE')))
 THEN RAISE EXCEPTION 'private scheduled note effective privilege or publication drift'; END IF;
END $post$;
COMMIT;
