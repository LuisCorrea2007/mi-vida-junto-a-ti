-- Additive restoration of the private cinema. Legacy films/commands are retained.
-- This migration requires the original cinema tables; never guess at or copy private rows.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $$ BEGIN
 IF to_regclass('public.cinema_movies') IS NULL OR to_regclass('public.cinema_commands') IS NULL THEN
  RAISE EXCEPTION 'Faltan tablas de cine originales; verificar esquema antes de desplegar';
 END IF;
END $$;
ALTER TABLE public.cinema_movies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cinema_commands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cinema_movies,public.cinema_commands FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.cinema_movies TO authenticated;
-- Legacy commands are archived (read-only); authoritative new state is a revisioned RPC.
GRANT SELECT ON public.cinema_commands TO authenticated;
CREATE POLICY ne_cinema_movies_read_guard ON public.cinema_movies AS RESTRICTIVE FOR SELECT TO authenticated
 USING (public.same_space(user_id));
CREATE POLICY ne_cinema_movies_insert_guard ON public.cinema_movies AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK (user_id=auth.uid());
CREATE POLICY ne_cinema_movies_update_guard ON public.cinema_movies AS RESTRICTIVE FOR UPDATE TO authenticated
 USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
CREATE POLICY ne_cinema_movies_delete_guard ON public.cinema_movies AS RESTRICTIVE FOR DELETE TO authenticated
 USING (user_id=auth.uid());
CREATE POLICY ne_cinema_archive_read_guard ON public.cinema_commands AS RESTRICTIVE FOR SELECT TO authenticated
 USING (public.same_space(user_id) AND EXISTS (SELECT 1 FROM public.cinema_movies m WHERE m.id=movie_id AND public.same_space(m.user_id)));
-- No historical rows rewritten; invalid historical source paths will not be loaded by the new client.
CREATE FUNCTION public.ne_cinema_validate_movie() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.user_id<>OLD.user_id THEN RAISE check_violation USING MESSAGE='Autor inmutable'; END IF;
 IF NEW.file_path IS NOT NULL AND (TG_OP='INSERT' OR NEW.file_path IS DISTINCT FROM OLD.file_path)
   AND NEW.file_path !~ ('^'||NEW.user_id::text||'/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(mp4|webm|ogg)$') THEN
  RAISE check_violation USING MESSAGE='Ruta de archivo no válida';
 END IF;
 IF (TG_OP='INSERT' OR NEW.source_es IS DISTINCT FROM OLD.source_es) AND NEW.source_es IS NOT NULL AND
    (length(NEW.source_es)>2048 OR NEW.source_es !~* '^https://[a-z0-9.-]+/[^[:space:]#?]+\.(mp4|webm|ogg)(\?[^[:space:]#]*)?$') THEN
  RAISE check_violation USING MESSAGE='Enlace de video no válido';
 END IF;
 IF (TG_OP='INSERT' OR NEW.source_en IS DISTINCT FROM OLD.source_en) AND NEW.source_en IS NOT NULL AND
    (length(NEW.source_en)>2048 OR NEW.source_en !~* '^https://[a-z0-9.-]+/[^[:space:]#?]+\.(mp4|webm|ogg)(\?[^[:space:]#]*)?$') THEN
  RAISE check_violation USING MESSAGE='Enlace de video no válido';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ne_cinema_validate_movie() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER ne_cinema_movie_validate BEFORE INSERT OR UPDATE ON public.cinema_movies
 FOR EACH ROW EXECUTE FUNCTION public.ne_cinema_validate_movie();
-- If the historical storage bucket is missing, create it private; never turn a public bucket private silently.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 VALUES ('cinema','cinema',false,52428800,ARRAY['video/mp4','video/webm','video/ogg'])
 ON CONFLICT(id) DO NOTHING;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM storage.buckets WHERE id='cinema' AND public IS DISTINCT FROM false) THEN
 RAISE EXCEPTION 'El contenedor cine no es privado; detener activación';
END IF; END $$;
UPDATE storage.buckets SET file_size_limit=52428800,allowed_mime_types=ARRAY['video/mp4','video/webm','video/ogg'] WHERE id='cinema';
-- Remove unsafe historical UUID casts; guard against unrelated permissive global policies.
DROP POLICY IF EXISTS cinema_storage_read ON storage.objects;
DROP POLICY IF EXISTS cinema_storage_insert ON storage.objects;
DROP POLICY IF EXISTS cinema_storage_delete ON storage.objects;
CREATE POLICY ne_cinema_storage_read ON storage.objects FOR SELECT TO authenticated USING (
 bucket_id='cinema' AND EXISTS(SELECT 1 FROM public.cinema_movies m WHERE m.file_path=name AND split_part(name,'/',1)=m.user_id::text AND public.same_space(m.user_id))
);
CREATE POLICY ne_cinema_storage_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
 bucket_id='cinema' AND name ~ ('^'||auth.uid()::text||'/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(mp4|webm|ogg)$')
);
CREATE POLICY ne_cinema_storage_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id='cinema' AND split_part(name,'/',1)=auth.uid()::text);
CREATE POLICY ne_cinema_storage_read_guard ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated USING (
 bucket_id<>'cinema' OR split_part(name,'/',1)=auth.uid()::text OR EXISTS(SELECT 1 FROM public.cinema_movies m WHERE m.file_path=name AND split_part(name,'/',1)=m.user_id::text AND public.same_space(m.user_id))
);
-- Owner must be able to read its uploaded object during upload/delete compensation.
CREATE POLICY ne_cinema_storage_owner_read ON storage.objects FOR SELECT TO authenticated USING(bucket_id='cinema' AND split_part(name,'/',1)=auth.uid()::text);
CREATE POLICY ne_cinema_storage_insert_guard ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (
 bucket_id<>'cinema' OR name ~ ('^'||auth.uid()::text||'/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(mp4|webm|ogg)$')
);
CREATE POLICY ne_cinema_storage_delete_guard ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated USING (bucket_id<>'cinema' OR split_part(name,'/',1)=auth.uid()::text);
CREATE POLICY ne_cinema_storage_update_guard ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated USING(bucket_id<>'cinema') WITH CHECK(bucket_id<>'cinema');
CREATE POLICY ne_cinema_storage_anon_guard ON storage.objects AS RESTRICTIVE FOR ALL TO anon USING(bucket_id<>'cinema') WITH CHECK(bucket_id<>'cinema');
CREATE TABLE public.aurora_cinema_rooms(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
 member_a uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 member_b uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 movie_id uuid NOT NULL REFERENCES public.cinema_movies(id) ON DELETE CASCADE,
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
 position double precision NOT NULL DEFAULT 0 CHECK(position>=0 AND position<86400),
 playing boolean NOT NULL DEFAULT false,
 language text NOT NULL CHECK(language IN('es','en','file')),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor_id uuid NOT NULL CHECK(actor_id IN(member_a,member_b)),
 CHECK(member_a<member_b),
 UNIQUE(couple_id,member_a,member_b,movie_id)
);
ALTER TABLE public.aurora_cinema_rooms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.aurora_cinema_rooms FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.aurora_cinema_rooms TO authenticated;
GRANT ALL ON public.aurora_cinema_rooms TO service_role;
CREATE FUNCTION public.ne_cinema_allowed(_cid uuid,_a uuid,_b uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT COALESCE(auth.uid() IN(_a,_b),false) AND _a<>_b
 AND (SELECT count(*)=2 AND count(*) FILTER(WHERE m.user_id IN(_a,_b))=2
 FROM public.couple_members m WHERE m.couple_id=_cid)
$$;
REVOKE ALL ON FUNCTION public.ne_cinema_allowed(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ne_cinema_allowed(uuid,uuid,uuid) TO authenticated;
CREATE POLICY ne_cinema_pair_read ON public.aurora_cinema_rooms FOR SELECT TO authenticated USING (
 public.ne_cinema_allowed(couple_id,member_a,member_b)
 AND EXISTS(SELECT 1 FROM public.cinema_movies m WHERE m.id=movie_id AND m.user_id IN(member_a,member_b))
);
CREATE FUNCTION public.ne_cinema_lock_pair(_cid uuid,_a uuid,_b uuid)
 RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE locked integer;
BEGIN
 IF _cid IS NULL OR _a IS NULL OR _b IS NULL OR _a=_b OR NOT COALESCE(auth.uid() IN(_a,_b),false) THEN RETURN false; END IF;
 PERFORM m.user_id FROM public.couple_members m WHERE m.couple_id=_cid AND m.user_id IN(_a,_b) ORDER BY m.user_id FOR SHARE;
 GET DIAGNOSTICS locked=ROW_COUNT;
 RETURN locked=2 AND public.ne_cinema_allowed(_cid,_a,_b);
END $$;
REVOKE ALL ON FUNCTION public.ne_cinema_lock_pair(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
CREATE TABLE public.aurora_cinema_receipts(
 room_id uuid NOT NULL REFERENCES public.aurora_cinema_rooms(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 request_revision integer NOT NULL,
 request_action text NOT NULL,
 request_position double precision NOT NULL,
 request_language text NOT NULL,
 PRIMARY KEY(room_id,actor_id,request_id)
);
ALTER TABLE public.aurora_cinema_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.aurora_cinema_receipts FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.aurora_cinema_receipts TO service_role;
CREATE FUNCTION public.ne_cinema_start(_cid uuid,_partner uuid,_movie uuid)
 RETURNS public.aurora_cinema_rooms LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); m public.cinema_movies; result public.aurora_cinema_rooms; chosen text;
BEGIN
 IF NOT public.ne_cinema_lock_pair(_cid,me,_partner) THEN RAISE insufficient_privilege USING MESSAGE='Vínculo no disponible'; END IF;
 SELECT * INTO m FROM public.cinema_movies WHERE id=_movie AND user_id IN(me,_partner) FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Película no disponible'; END IF;
 chosen:=CASE WHEN m.source_es IS NOT NULL THEN 'es' WHEN m.source_en IS NOT NULL THEN 'en' WHEN m.file_path IS NOT NULL THEN 'file' END;
 IF chosen IS NULL THEN RAISE check_violation USING MESSAGE='Sin fuente disponible'; END IF;
 INSERT INTO public.aurora_cinema_rooms(couple_id,member_a,member_b,movie_id,language,actor_id)
 VALUES(_cid,LEAST(me,_partner),GREATEST(me,_partner),_movie,chosen,me)
 ON CONFLICT(couple_id,member_a,member_b,movie_id) DO NOTHING;
 SELECT * INTO STRICT result FROM public.aurora_cinema_rooms WHERE couple_id=_cid AND member_a=LEAST(me,_partner) AND member_b=GREATEST(me,_partner) AND movie_id=_movie;
 RETURN result;
END $$;
CREATE FUNCTION public.ne_cinema_change(_room uuid,_revision integer,_request uuid,_action text,_position double precision,_language text)
 RETURNS public.aurora_cinema_rooms LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); r public.aurora_cinema_rooms; m public.cinema_movies; prior public.aurora_cinema_receipts;
BEGIN
 SELECT * INTO r FROM public.aurora_cinema_rooms WHERE id=_room AND me IN(member_a,member_b) FOR UPDATE;
 IF NOT FOUND OR NOT public.ne_cinema_lock_pair(r.couple_id,r.member_a,r.member_b) THEN RAISE insufficient_privilege USING MESSAGE='Sala no disponible'; END IF;
 SELECT * INTO m FROM public.cinema_movies WHERE id=r.movie_id AND user_id IN(r.member_a,r.member_b) FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Película no disponible'; END IF;
 IF _request IS NULL OR _revision IS NULL OR _revision<0 OR _action IS NULL OR _action NOT IN('play','pause','seek','language')
 OR _position IS NULL OR NOT(_position>=0 AND _position<86400) OR _language IS NULL OR _language NOT IN('es','en','file')
 THEN RAISE check_violation USING MESSAGE='Control no válido'; END IF;
 SELECT * INTO prior FROM public.aurora_cinema_receipts WHERE room_id=_room AND actor_id=me AND request_id=_request;
 IF FOUND THEN
  IF ROW(prior.request_revision,prior.request_action,prior.request_position,prior.request_language) IS DISTINCT FROM ROW(_revision,_action,_position,_language) THEN RAISE check_violation USING MESSAGE='Solicitud reutilizada'; END IF;
  RETURN r;
 END IF;
 IF r.revision<>_revision THEN RAISE serialization_failure USING MESSAGE='La sala cambió'; END IF;
 IF (_language='es' AND m.source_es IS NULL) OR (_language='en' AND m.source_en IS NULL) OR (_language='file' AND m.file_path IS NULL)
 THEN RAISE check_violation USING MESSAGE='Idioma no disponible'; END IF;
 IF _action<>'language' AND _language<>r.language THEN RAISE check_violation USING MESSAGE='Primero selecciona el idioma'; END IF;
 UPDATE public.aurora_cinema_rooms SET revision=r.revision+1,position=_position,
 playing=CASE WHEN _action='play' THEN true WHEN _action='pause' THEN false ELSE r.playing END,
 language=_language,updated_at=clock_timestamp(),actor_id=me WHERE id=_room RETURNING * INTO r;
 INSERT INTO public.aurora_cinema_receipts(room_id,actor_id,request_id,request_revision,request_action,request_position,request_language)
 VALUES(_room,me,_request,_revision,_action,_position,_language);
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.ne_cinema_start(uuid,uuid,uuid),public.ne_cinema_change(uuid,integer,uuid,text,double precision,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ne_cinema_start(uuid,uuid,uuid),public.ne_cinema_change(uuid,integer,uuid,text,double precision,text) TO authenticated;
ALTER PUBLICATION supabase_realtime ADD TABLE public.aurora_cinema_rooms;
COMMIT;
