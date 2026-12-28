-- Aurora private chat. Apply before the matching frontend; no existing message content rewritten.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $$ BEGIN
  IF to_regclass('public.private_messages') IS NULL OR to_regclass('public.private_message_reactions') IS NULL
  OR to_regprocedure('public.same_space(uuid)') IS NULL OR to_regprocedure('public.my_couple_id()') IS NULL
  OR to_regclass('storage.objects') IS NULL OR to_regclass('storage.buckets') IS NULL
  THEN RAISE EXCEPTION 'Aurora chat preflight missing schema'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid IN ('public.private_messages'::regclass,'public.private_message_reactions'::regclass,'storage.objects'::regclass,'storage.buckets'::regclass) AND NOT relrowsecurity)
  THEN RAISE EXCEPTION 'Aurora chat requires RLS on messages and storage'; END IF;
  IF EXISTS(SELECT 1 FROM storage.buckets WHERE id='aurora-chat-private') THEN RAISE EXCEPTION 'Aurora chat bucket already exists'; END IF;
END $$;
ALTER TABLE public.private_messages ADD COLUMN recipient_id uuid, ADD COLUMN space_id uuid,
 ADD COLUMN edited_at timestamptz, ADD COLUMN attachment_kind text, ADD COLUMN attachment_mime text,
 ADD COLUMN attachment_size integer, ADD COLUMN attachment_path text;
ALTER TABLE public.private_messages ADD CONSTRAINT ne_chat_attachment_shape CHECK (
 (attachment_kind IS NULL AND attachment_mime IS NULL AND attachment_size IS NULL AND attachment_path IS NULL)
 OR (attachment_kind IS NOT NULL AND attachment_mime IS NOT NULL AND attachment_size IS NOT NULL AND attachment_path IS NOT NULL
 AND attachment_path=user_id::text||'/'||id::text
 AND attachment_size BETWEEN 1 AND CASE WHEN attachment_kind='video' THEN 26214400 ELSE 8388608 END
 AND ((attachment_kind='image' AND attachment_mime IN ('image/jpeg','image/png','image/webp'))
 OR (attachment_kind='audio' AND attachment_mime IN ('audio/webm','audio/mp4','audio/ogg','audio/mpeg'))
 OR (attachment_kind='video' AND attachment_mime IN ('video/mp4','video/webm')))));
CREATE INDEX ne_chat_history_idx ON public.private_messages(created_at DESC,id DESC);
CREATE INDEX ne_chat_attachment_idx ON public.private_messages(attachment_path) WHERE attachment_path IS NOT NULL;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types) VALUES(
 'aurora-chat-private','aurora-chat-private',false,26214400,
 ARRAY['image/jpeg','image/png','image/webp','audio/webm','audio/mp4','audio/ogg','audio/mpeg','video/mp4','video/webm']);
-- Preserve exactly the current authorized pair for existing rows with an unambiguous 2-member space.
-- This is a visibility snapshot, not evidence of original historical recipient. Unpaired/ambiguous
-- legacy rows remain author-only; no future pairing retroactively exposes them.
WITH pair AS (
 SELECT me.user_id,me.couple_id,other.user_id AS partner_id
 FROM public.couple_members me JOIN public.couple_members other
 ON other.couple_id=me.couple_id AND other.user_id<>me.user_id
 WHERE (SELECT count(*) FROM public.couple_members x WHERE x.couple_id=me.couple_id)=2
)
UPDATE public.private_messages m SET recipient_id=pair.partner_id,space_id=pair.couple_id
 FROM pair WHERE m.user_id=pair.user_id;
-- From now on, visibility is bound to recipient and space permanently.
CREATE POLICY ne_chat_scope_v1 ON public.private_messages AS RESTRICTIVE FOR SELECT TO authenticated
 USING (user_id=auth.uid()
 OR (recipient_id=auth.uid() AND space_id=public.my_couple_id() AND public.same_space(user_id)));
CREATE POLICY ne_chat_update_scope_v1 ON public.private_messages AS RESTRICTIVE FOR UPDATE TO authenticated
 USING (user_id=auth.uid()
 OR (recipient_id=auth.uid() AND space_id=public.my_couple_id() AND public.same_space(user_id)))
 WITH CHECK (user_id=auth.uid()
 OR (recipient_id=auth.uid() AND space_id=public.my_couple_id() AND public.same_space(user_id)));
REVOKE ALL ON public.private_messages,public.private_message_reactions FROM PUBLIC,anon;
REVOKE TRUNCATE,TRIGGER,REFERENCES,UPDATE,INSERT ON public.private_messages FROM authenticated;
REVOKE TRUNCATE,TRIGGER,REFERENCES,UPDATE ON public.private_message_reactions FROM authenticated;
REVOKE UPDATE(id,user_id,reply_to,created_at,recipient_id,space_id,edited_at,attachment_kind,attachment_mime,attachment_size,attachment_path) ON public.private_messages FROM authenticated;
GRANT INSERT(id,user_id,content,reply_to,recipient_id,space_id,attachment_kind,attachment_mime,attachment_size,attachment_path),UPDATE(content,read_at) ON public.private_messages TO authenticated;
-- Prevent a pre-existing broad bucket policy from making this bucket public, changing its limits, or deleting it.
CREATE POLICY ne_chat_bucket_insert_guard ON storage.buckets AS RESTRICTIVE FOR INSERT TO authenticated,anon WITH CHECK(id<>'aurora-chat-private');
CREATE POLICY ne_chat_bucket_update_guard ON storage.buckets AS RESTRICTIVE FOR UPDATE TO authenticated,anon USING(id<>'aurora-chat-private') WITH CHECK(id<>'aurora-chat-private');
CREATE POLICY ne_chat_bucket_delete_guard ON storage.buckets AS RESTRICTIVE FOR DELETE TO authenticated,anon USING(id<>'aurora-chat-private');
-- Explicit object policy restrictions prevent unrelated broad storage policies from leaking this bucket.
CREATE FUNCTION public.ne_chat_can_read_object_v1(p_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND (split_part(p_name,'/',1)=auth.uid()::text OR EXISTS(
 SELECT 1 FROM public.private_messages m WHERE m.attachment_path=p_name))
$$;
REVOKE ALL ON FUNCTION public.ne_chat_can_read_object_v1(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ne_chat_can_read_object_v1(text) TO authenticated;
CREATE FUNCTION public.ne_chat_can_insert_object_v1(p_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND p_name ~ ('^'||auth.uid()::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
 AND (SELECT count(*) FROM public.couple_members WHERE couple_id=public.my_couple_id())=2
$$;
REVOKE ALL ON FUNCTION public.ne_chat_can_insert_object_v1(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ne_chat_can_insert_object_v1(text) TO authenticated;
CREATE POLICY ne_chat_object_select ON storage.objects FOR SELECT TO authenticated USING(bucket_id='aurora-chat-private' AND public.ne_chat_can_read_object_v1(name));
CREATE POLICY ne_chat_object_select_guard ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated USING(bucket_id<>'aurora-chat-private' OR public.ne_chat_can_read_object_v1(name));
CREATE POLICY ne_chat_object_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='aurora-chat-private' AND public.ne_chat_can_insert_object_v1(name));
CREATE POLICY ne_chat_object_insert_guard ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(bucket_id<>'aurora-chat-private' OR public.ne_chat_can_insert_object_v1(name));
CREATE POLICY ne_chat_object_update_guard ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated USING(bucket_id<>'aurora-chat-private') WITH CHECK(bucket_id<>'aurora-chat-private');
CREATE POLICY ne_chat_object_delete ON storage.objects FOR DELETE TO authenticated USING(bucket_id='aurora-chat-private' AND split_part(name,'/',1)=auth.uid()::text AND NOT EXISTS(SELECT 1 FROM public.private_messages m WHERE m.attachment_path=name));
CREATE POLICY ne_chat_object_delete_guard ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated USING(bucket_id<>'aurora-chat-private' OR (split_part(name,'/',1)=auth.uid()::text AND NOT EXISTS(SELECT 1 FROM public.private_messages m WHERE m.attachment_path=name)));
CREATE POLICY ne_chat_object_anon_guard ON storage.objects AS RESTRICTIVE FOR ALL TO anon USING(bucket_id<>'aurora-chat-private') WITH CHECK(bucket_id<>'aurora-chat-private');
-- SECURITY DEFINER is limited to validation against actual object metadata/membership, never returns records.
CREATE FUNCTION public.ne_chat_guard_v1() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); partner uuid; space uuid; meta jsonb;
BEGIN
 IF TG_OP='INSERT' THEN
  IF actor IS NULL OR NEW.user_id<>actor OR NEW.read_at IS NOT NULL THEN RAISE EXCEPTION 'Autor inválido' USING ERRCODE='42501'; END IF;
  SELECT me.couple_id,other.user_id INTO space,partner FROM public.couple_members me JOIN public.couple_members other ON other.couple_id=me.couple_id AND other.user_id<>me.user_id WHERE me.user_id=actor AND (SELECT count(*) FROM public.couple_members x WHERE x.couple_id=me.couple_id)=2;
  IF partner IS NULL OR (NEW.recipient_id IS NOT NULL AND NEW.recipient_id<>partner) OR (NEW.space_id IS NOT NULL AND NEW.space_id<>space) THEN RAISE EXCEPTION 'La pareja cambió' USING ERRCODE='42501'; END IF;
  NEW.recipient_id=partner;NEW.space_id=space;NEW.created_at=clock_timestamp();NEW.edited_at=NULL;
  IF NEW.reply_to IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.private_messages m WHERE m.id=NEW.reply_to
    AND (m.user_id=actor OR (m.user_id=partner AND (m.recipient_id=actor AND m.space_id=space)))) THEN RAISE EXCEPTION 'Respuesta fuera de conversación' USING ERRCODE='42501'; END IF;
  IF NEW.attachment_path IS NOT NULL THEN
   SELECT metadata INTO meta FROM storage.objects WHERE bucket_id='aurora-chat-private' AND name=NEW.attachment_path;
   IF meta IS NULL OR meta->>'mimetype' IS DISTINCT FROM NEW.attachment_mime OR meta->>'size' IS DISTINCT FROM NEW.attachment_size::text THEN RAISE EXCEPTION 'Adjunto no válido' USING ERRCODE='23514'; END IF;
  END IF;
  IF char_length(NEW.content)>4000 OR (btrim(NEW.content)='' AND NEW.attachment_path IS NULL) THEN RAISE EXCEPTION 'Mensaje no válido' USING ERRCODE='23514'; END IF;
 ELSE
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id OR NEW.space_id IS DISTINCT FROM OLD.space_id
  OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.edited_at IS DISTINCT FROM OLD.edited_at
  OR NEW.attachment_path IS DISTINCT FROM OLD.attachment_path OR NEW.attachment_size IS DISTINCT FROM OLD.attachment_size OR NEW.attachment_kind IS DISTINCT FROM OLD.attachment_kind OR NEW.attachment_mime IS DISTINCT FROM OLD.attachment_mime
  OR (NEW.reply_to IS DISTINCT FROM OLD.reply_to AND NOT(NEW.reply_to IS NULL AND pg_trigger_depth()>1))
  THEN RAISE EXCEPTION 'Identidad permanente' USING ERRCODE='42501'; END IF;
  IF NEW.content IS DISTINCT FROM OLD.content THEN
   IF actor IS NULL OR actor<>OLD.user_id THEN RAISE EXCEPTION 'Solo el autor edita' USING ERRCODE='42501'; END IF;
   IF char_length(NEW.content)>4000 OR (btrim(NEW.content)='' AND OLD.attachment_path IS NULL) THEN RAISE EXCEPTION 'Mensaje no válido' USING ERRCODE='23514'; END IF;
   NEW.edited_at=clock_timestamp();
  END IF;
  IF NEW.read_at IS DISTINCT FROM OLD.read_at THEN
   IF actor IS NULL OR actor=OLD.user_id OR NEW.read_at IS NULL OR NOT public.same_space(OLD.user_id)
   OR actor IS DISTINCT FROM OLD.recipient_id OR OLD.space_id IS DISTINCT FROM public.my_couple_id() THEN RAISE EXCEPTION 'Solo el destinatario marca leído' USING ERRCODE='42501'; END IF;
   NEW.read_at=COALESCE(OLD.read_at,clock_timestamp());
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ne_chat_guard_v1() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER ne_chat_guard_v1 BEFORE INSERT OR UPDATE ON public.private_messages FOR EACH ROW EXECUTE FUNCTION public.ne_chat_guard_v1();
CREATE POLICY ne_chat_reaction_scope_v1 ON public.private_message_reactions AS RESTRICTIVE FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.private_messages m WHERE m.id=message_id));
CREATE POLICY ne_chat_reaction_insert_v1 ON public.private_message_reactions AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(emoji IN ('heart','laugh','kiss','wow','cry','fire') AND EXISTS(SELECT 1 FROM public.private_messages m WHERE m.id=message_id));
-- Keyset pagination + literal case-insensitive search over all visible history, never wildcard input.
CREATE FUNCTION public.ne_chat_history_v1(p_before_time timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL,p_query text DEFAULT '') RETURNS SETOF public.private_messages
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT m.* FROM public.private_messages m WHERE (p_before_time IS NULL OR (m.created_at,m.id)<(p_before_time,p_before_id))
 AND (p_query='' OR (char_length(p_query)<=200 AND strpos(lower(m.content),lower(p_query))>0))
 ORDER BY m.created_at DESC,m.id DESC LIMIT 50
$$;
REVOKE ALL ON FUNCTION public.ne_chat_history_v1(timestamptz,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ne_chat_history_v1(timestamptz,uuid,text) TO authenticated;
CREATE FUNCTION public.ne_chat_send_v1(p_id uuid,p_recipient uuid,p_space uuid,p_content text,p_reply uuid,p_kind text,p_mime text,p_size integer,p_path text) RETURNS boolean
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE inserted uuid; old public.private_messages;
BEGIN
 IF auth.uid() IS NULL OR p_recipient IS NULL OR p_space IS NULL THEN RAISE EXCEPTION 'Sesión o pareja inválida' USING ERRCODE='42501'; END IF;
 INSERT INTO public.private_messages(id,user_id,recipient_id,space_id,content,reply_to,attachment_kind,attachment_mime,attachment_size,attachment_path)
 VALUES(p_id,auth.uid(),p_recipient,p_space,p_content,p_reply,p_kind,p_mime,p_size,p_path)
 ON CONFLICT(id) DO NOTHING RETURNING id INTO inserted;
 IF inserted IS NOT NULL THEN RETURN true; END IF;
 SELECT * INTO old FROM public.private_messages WHERE id=p_id AND user_id=auth.uid();
 IF NOT FOUND OR old.recipient_id IS DISTINCT FROM p_recipient OR old.space_id IS DISTINCT FROM p_space OR old.content IS DISTINCT FROM p_content
 OR old.reply_to IS DISTINCT FROM p_reply OR old.attachment_kind IS DISTINCT FROM p_kind OR old.attachment_mime IS DISTINCT FROM p_mime OR old.attachment_size IS DISTINCT FROM p_size OR old.attachment_path IS DISTINCT FROM p_path THEN
 RAISE EXCEPTION 'Identificador de envío ya usado' USING ERRCODE='23505'; END IF;
 RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.ne_chat_send_v1(uuid,uuid,uuid,text,uuid,text,text,integer,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ne_chat_send_v1(uuid,uuid,uuid,text,uuid,text,text,integer,text) TO authenticated;
COMMIT;
