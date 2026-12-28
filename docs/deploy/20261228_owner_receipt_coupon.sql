-- Recovery hardening candidate: apply only after metadata compatibility and approval.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $$
DECLARE t text; c text;
BEGIN
  FOREACH t IN ARRAY ARRAY['couple_agreements','couple_plans','couple_goals','couple_tasks','compliments','couple_games','coupons','coupon_redemptions'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class x JOIN pg_namespace n ON n.oid=x.relnamespace WHERE n.nspname='public' AND x.relname=t AND x.relkind='r' AND x.relrowsecurity) THEN
      RAISE EXCEPTION 'hardening preflight: missing RLS table %',t;
    END IF;
    FOREACH c IN ARRAY ARRAY['id','user_id','created_at'] LOOP
      IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=t AND column_name=c) THEN
        RAISE EXCEPTION 'hardening preflight: missing %.%',t,c;
      END IF;
    END LOOP;
  END LOOP;
  IF to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('public.same_space(uuid)') IS NULL
    OR to_regclass('public.couple_members') IS NULL THEN RAISE EXCEPTION 'hardening preflight: missing auth helpers'; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='coupons' AND column_name='expires_at' AND data_type='date') THEN
    RAISE EXCEPTION 'hardening preflight: coupon expiry not date';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='coupons' AND column_name='uses_total' AND data_type='integer') THEN
    RAISE EXCEPTION 'hardening preflight: coupon capacity not integer';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE contype='f' AND conrelid='public.coupon_redemptions'::regclass AND confrelid='public.coupons'::regclass
     AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.coupon_redemptions'::regclass AND attname='coupon_id')]::smallint[]
     AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.coupons'::regclass AND attname='id')]::smallint[]) THEN
    RAISE EXCEPTION 'hardening preflight: missing coupon FK';
  END IF;
END $$;
LOCK TABLE public.coupon_redemptions,public.coupons,public.compliments,public.couple_games,public.couple_agreements,public.couple_plans,public.couple_goals,public.couple_tasks IN SHARE ROW EXCLUSIVE MODE;

-- Supabase default table grants may include TRUNCATE (not covered by RLS).
DO $$
DECLARE t text; allowed text;
BEGIN
  FOREACH t IN ARRAY ARRAY['couple_agreements','couple_plans','couple_goals','couple_tasks','couple_games','coupons','coupon_redemptions','compliments'] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon',t);
    EXECUTE format('REVOKE TRUNCATE,TRIGGER,REFERENCES,UPDATE ON public.%I FROM authenticated',t);
    EXECUTE format('REVOKE UPDATE (id,user_id,created_at) ON public.%I FROM authenticated',t);
    IF t='compliments' THEN
      EXECUTE 'REVOKE UPDATE(text) ON public.compliments FROM authenticated';
      EXECUTE 'GRANT UPDATE(read_at) ON public.compliments TO authenticated';
    ELSIF t='coupon_redemptions' THEN
      EXECUTE 'REVOKE UPDATE(coupon_id,note) ON public.coupon_redemptions FROM authenticated';
    ELSE
      IF t='couple_games' THEN EXECUTE 'REVOKE UPDATE(opponent_id,kind) ON public.couple_games FROM authenticated'; END IF;
      SELECT string_agg(quote_ident(column_name),', ' ORDER BY ordinal_position) INTO allowed
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name=t AND column_name NOT IN ('id','user_id','created_at')
        AND (t<>'couple_games' OR column_name NOT IN ('opponent_id','kind'));
      EXECUTE format('GRANT UPDATE (%s) ON public.%I TO authenticated',allowed,t);
    END IF;
    IF has_table_privilege('authenticated',format('public.%I',t),'TRUNCATE')
      OR has_table_privilege('anon',format('public.%I',t),'TRUNCATE')
      OR has_column_privilege('authenticated',format('public.%I',t),'user_id','UPDATE')
      OR has_column_privilege('authenticated',format('public.%I',t),'id','UPDATE') THEN
      RAISE EXCEPTION 'hardening privileges remain too broad: %',t;
    END IF;
  END LOOP;
END $$;

CREATE FUNCTION public.ne_guard_owner_v1() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Identidad y autor originales son permanentes' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ne_guard_owner_v1() FROM PUBLIC,anon,authenticated;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['couple_agreements','couple_plans','couple_goals','couple_tasks','couple_games','coupons','coupon_redemptions','compliments'] LOOP
    EXECUTE format('CREATE TRIGGER ne_guard_owner_v1 BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.ne_guard_owner_v1()',t);
  END LOOP;
END $$;

-- A receipt belongs to the recipient only; timestamp is server-issued, first receipt permanent.
CREATE FUNCTION public.ne_guard_compliment_v1() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.read_at IS NOT NULL THEN RAISE EXCEPTION 'El cumplido empieza sin leer' USING ERRCODE='42501'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.text IS DISTINCT FROM OLD.text THEN RAISE EXCEPTION 'El texto del cumplido es permanente' USING ERRCODE='42501'; END IF;
  IF NEW.read_at IS DISTINCT FROM OLD.read_at THEN
    IF auth.uid() IS NULL OR auth.uid()=OLD.user_id OR public.same_space(OLD.user_id) IS DISTINCT FROM true OR NEW.read_at IS NULL THEN
      RAISE EXCEPTION 'Solo el destinatario marca leído' USING ERRCODE='42501';
    END IF;
    NEW.read_at=COALESCE(OLD.read_at,clock_timestamp());
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ne_guard_compliment_v1() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER ne_guard_compliment_v1 BEFORE INSERT OR UPDATE ON public.compliments FOR EACH ROW EXECUTE FUNCTION public.ne_guard_compliment_v1();
-- Keep the existing shared SELECT and author INSERT/DELETE policies. Deny updates to author by restrictive RLS.
CREATE POLICY ne_compliment_receipt_only_v1 ON public.compliments AS RESTRICTIVE FOR UPDATE TO authenticated
USING (auth.uid()<>user_id AND public.same_space(user_id))
WITH CHECK (auth.uid()<>user_id AND public.same_space(user_id));

-- Game ownership and original opponent are immutable; game rules (board/turn/winner)
-- cannot be asserted without a protocol and remain untrusted. No data migration.
CREATE FUNCTION public.ne_guard_game_participants_v1() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.opponent_id IS DISTINCT FROM OLD.opponent_id OR NEW.kind IS DISTINCT FROM OLD.kind THEN
      RAISE EXCEPTION 'Participantes y tipo de partida son permanentes' USING ERRCODE='42501';
    END IF;
  ELSE
    IF auth.uid() IS NULL OR NEW.user_id IS DISTINCT FROM auth.uid() OR NEW.opponent_id IS NULL OR NEW.opponent_id=NEW.user_id
       OR public.same_space(NEW.opponent_id) IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Partida requiere tu pareja actual' USING ERRCODE='42501';
    END IF;
  END IF;
  IF NEW.turn IS DISTINCT FROM NEW.user_id AND NEW.turn IS DISTINCT FROM NEW.opponent_id
     AND (TG_OP='INSERT' OR NEW.turn IS DISTINCT FROM OLD.turn) THEN
    RAISE EXCEPTION 'Turno requiere uno de los participantes' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ne_guard_game_participants_v1() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER ne_guard_game_participants_v1 BEFORE INSERT OR UPDATE ON public.couple_games FOR EACH ROW EXECUTE FUNCTION public.ne_guard_game_participants_v1();
CREATE POLICY ne_game_participants_update_v1 ON public.couple_games AS RESTRICTIVE FOR UPDATE TO authenticated
USING (auth.uid() IN (user_id,opponent_id) AND public.same_space(user_id) AND public.same_space(opponent_id))
WITH CHECK (auth.uid() IN (user_id,opponent_id) AND public.same_space(user_id) AND public.same_space(opponent_id));
CREATE POLICY ne_game_participants_select_v1 ON public.couple_games AS RESTRICTIVE FOR SELECT TO authenticated
USING (auth.uid() IN (user_id,opponent_id));

-- Redemption history cannot be directly edited or deleted by browser roles.
-- Parent coupon deletion retains its existing FK behavior.
REVOKE UPDATE,DELETE ON public.coupon_redemptions FROM PUBLIC,anon,authenticated;
CREATE POLICY ne_redemptions_no_edit_v1 ON public.coupon_redemptions AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK(false);
CREATE POLICY ne_redemptions_no_delete_v1 ON public.coupon_redemptions AS RESTRICTIVE FOR DELETE TO authenticated USING(false);

-- SECURITY DEFINER functions use an empty search path and fully qualified names.
-- Coupon row UPDATE creates a serialization point: concurrent READ COMMITTED
-- inserts see newly committed redemptions; REPEATABLE READ/serializable stale writers
-- are rolled back by PostgreSQL. Existing updated_at trigger may advance its timestamp.
CREATE FUNCTION public.ne_guard_coupon_capacity_v1() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.uses_total IS NULL OR NEW.uses_total NOT BETWEEN 1 AND 99 THEN RAISE EXCEPTION 'Capacidad debe ser 1 a 99' USING ERRCODE='23514'; END IF;
  ELSIF NEW.uses_total IS DISTINCT FROM OLD.uses_total THEN
    IF NEW.uses_total IS NULL OR NEW.uses_total NOT BETWEEN 1 AND 99 OR NEW.uses_total < (SELECT count(*) FROM public.coupon_redemptions WHERE coupon_id=OLD.id) THEN
      RAISE EXCEPTION 'Capacidad no puede ser menor que los canjes ni fuera de 1 a 99' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ne_guard_coupon_capacity_v1() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER ne_guard_coupon_capacity_v1 BEFORE INSERT OR UPDATE ON public.coupons FOR EACH ROW EXECUTE FUNCTION public.ne_guard_coupon_capacity_v1();

CREATE FUNCTION public.ne_guard_redemption_v1() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.coupons%ROWTYPE; actor uuid:=auth.uid(); members_found integer;
BEGIN
  IF actor IS NULL OR NEW.user_id IS DISTINCT FROM actor THEN RAISE EXCEPTION 'Canje requiere tu identidad' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.coupons WHERE id=NEW.coupon_id FOR UPDATE;
  IF NOT FOUND OR c.user_id=actor OR public.same_space(c.user_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cupón no disponible para ti' USING ERRCODE='42501';
  END IF;
  -- The two membership rows are locked until commit; unlink/relink must wait.
  PERFORM m.user_id FROM public.couple_members m WHERE m.user_id IN (actor,c.user_id) ORDER BY m.user_id FOR SHARE;
  GET DIAGNOSTICS members_found=ROW_COUNT;
  IF members_found<>2 OR NOT EXISTS (SELECT 1 FROM public.couple_members me JOIN public.couple_members other ON me.couple_id=other.couple_id WHERE me.user_id=actor AND other.user_id=c.user_id) THEN
    RAISE EXCEPTION 'Cupón no disponible para ti' USING ERRCODE='42501';
  END IF;
  IF c.expires_at IS NOT NULL AND c.expires_at < (clock_timestamp() AT TIME ZONE 'America/Guayaquil')::date THEN
    RAISE EXCEPTION 'El cupón ha vencido' USING ERRCODE='23514';
  END IF;
  -- No-op column assignment writes a new MVCC tuple and serializes old snapshots.
  UPDATE public.coupons SET uses_total=c.uses_total WHERE id=c.id;
  IF c.uses_total IS NULL OR c.uses_total<1 OR (SELECT count(*) FROM public.coupon_redemptions WHERE coupon_id=c.id)>=c.uses_total THEN
    RAISE EXCEPTION 'El cupón ya no tiene canjes disponibles' USING ERRCODE='23514';
  END IF;
  NEW.created_at=clock_timestamp();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ne_guard_redemption_v1() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER ne_guard_redemption_v1 BEFORE INSERT ON public.coupon_redemptions FOR EACH ROW EXECUTE FUNCTION public.ne_guard_redemption_v1();
COMMIT;
