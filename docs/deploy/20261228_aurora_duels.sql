-- Independent multiplayer game. Legacy archives remain unchanged.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
CREATE TABLE public.aurora_duels (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
 player_x uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 player_o uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 board text[] NOT NULL DEFAULT array_fill(''::text,ARRAY[9]),
 turn text NOT NULL DEFAULT 'X' CHECK(turn IN ('X','O')),
 winner text CHECK(winner IN ('X','O','draw')),
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
 round integer NOT NULL DEFAULT 1 CHECK(round>=1),
 score_x integer NOT NULL DEFAULT 0 CHECK(score_x>=0),
 score_o integer NOT NULL DEFAULT 0 CHECK(score_o>=0),
 score_draw integer NOT NULL DEFAULT 0 CHECK(score_draw>=0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(couple_id,player_x,player_o),
 CHECK(player_x<player_o),
 CHECK(array_ndims(board)=1 AND array_lower(board,1)=1 AND cardinality(board)=9
   AND array_position(board,NULL) IS NULL AND board <@ ARRAY['','X','O']::text[])
);
ALTER TABLE public.aurora_duels ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.aurora_duels FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.aurora_duels TO authenticated;
GRANT ALL ON public.aurora_duels TO service_role;

CREATE FUNCTION public.ne_duel_allowed(_couple uuid,_x uuid,_o uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT COALESCE(auth.uid() IN(_x,_o),false) AND _x<>_o
 AND (SELECT count(*)=2 AND count(*) FILTER(WHERE m.user_id IN(_x,_o))=2
      FROM public.couple_members m WHERE m.couple_id=_couple)
$$;
REVOKE ALL ON FUNCTION public.ne_duel_allowed(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ne_duel_allowed(uuid,uuid,uuid) TO authenticated;
CREATE POLICY ne_duel_pair_read ON public.aurora_duels FOR SELECT TO authenticated USING
(public.ne_duel_allowed(couple_id,player_x,player_o));

-- Revocation/partner replacement and a move must serialize. Lock both exact
-- membership rows in a stable order before any game write; a pending DELETE
-- waits or wins, and after waiting the row count and current pair are rechecked.
-- This internal gate is callable only by the definer RPCs, not browser roles.
CREATE FUNCTION public.ne_duel_lock_pair(_couple uuid,_x uuid,_o uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE locked integer;
BEGIN
 IF _couple IS NULL OR _x IS NULL OR _o IS NULL OR _x=_o
   OR NOT COALESCE(auth.uid() IN(_x,_o),false) THEN RETURN false; END IF;
 PERFORM m.user_id FROM public.couple_members m
  WHERE m.couple_id=_couple AND m.user_id IN(_x,_o)
  ORDER BY m.user_id FOR SHARE;
 GET DIAGNOSTICS locked=ROW_COUNT;
 RETURN locked=2 AND public.ne_duel_allowed(_couple,_x,_o);
END $$;
REVOKE ALL ON FUNCTION public.ne_duel_lock_pair(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.ne_duel_start(_couple uuid,_partner uuid)
RETURNS public.aurora_duels LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); result public.aurora_duels;
BEGIN
 IF me IS NULL THEN RAISE insufficient_privilege USING MESSAGE='No autorizado';END IF;
 -- Bind the request to the pair the player saw. A stale click may not
 -- implicitly start a game with a replacement partner in the same space.
 IF NOT public.ne_duel_lock_pair(_couple,me,_partner) THEN
  RAISE insufficient_privilege USING MESSAGE='Necesitas una pareja vinculada';
 END IF;
 INSERT INTO public.aurora_duels(couple_id,player_x,player_o) VALUES(_couple,LEAST(me,_partner),GREATEST(me,_partner))
 ON CONFLICT(couple_id,player_x,player_o) DO NOTHING;
 SELECT * INTO result FROM public.aurora_duels d WHERE d.couple_id=_couple AND d.player_x=LEAST(me,_partner) AND d.player_o=GREATEST(me,_partner);
 IF NOT FOUND OR NOT public.ne_duel_allowed(result.couple_id,result.player_x,result.player_o) THEN
  RAISE insufficient_privilege USING MESSAGE='Partida no disponible';
 END IF;
 RETURN result;
END $$;

CREATE FUNCTION public.ne_duel_move(_id uuid,_revision integer,_cell integer)
RETURNS public.aurora_duels LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d public.aurora_duels; player uuid; mark text; line integer[]; next_winner text; next_board text[];
BEGIN
 IF auth.uid() IS NULL THEN RAISE insufficient_privilege USING MESSAGE='No autorizado';END IF;
 SELECT * INTO d FROM public.aurora_duels WHERE id=_id AND auth.uid() IN(player_x,player_o) FOR UPDATE;
 IF NOT FOUND OR NOT public.ne_duel_lock_pair(d.couple_id,d.player_x,d.player_o) THEN
   RAISE insufficient_privilege USING MESSAGE='Partida no disponible';
 END IF;
 IF _revision IS NULL OR d.revision<>_revision THEN RAISE serialization_failure USING MESSAGE='La partida cambió';END IF;
 IF d.winner IS NOT NULL OR _cell IS NULL OR _cell<0 OR _cell>8 OR d.board[_cell+1]<>'' THEN
  RAISE check_violation USING MESSAGE='Movimiento no disponible';
 END IF;
 player:=CASE d.turn WHEN 'X' THEN d.player_x ELSE d.player_o END;
 IF auth.uid()<>player THEN RAISE insufficient_privilege USING MESSAGE='Es el turno de tu pareja'; END IF;
 mark:=d.turn; next_board:=d.board; next_board[_cell+1]:=mark;
 FOREACH line SLICE 1 IN ARRAY ARRAY[[1,2,3],[4,5,6],[7,8,9],[1,4,7],[2,5,8],[3,6,9],[1,5,9],[3,5,7]] LOOP
   IF next_board[line[1]]<>'' AND next_board[line[1]]=next_board[line[2]] AND next_board[line[2]]=next_board[line[3]] THEN
     next_winner:=next_board[line[1]]; EXIT;
   END IF;
 END LOOP;
 IF next_winner IS NULL AND NOT (''=ANY(next_board)) THEN next_winner:='draw'; END IF;
 UPDATE public.aurora_duels SET board=next_board,turn=CASE mark WHEN 'X' THEN 'O' ELSE 'X' END,
   winner=next_winner,revision=d.revision+1,updated_at=now(),
   score_x=d.score_x+CASE WHEN next_winner='X' THEN 1 ELSE 0 END,
   score_o=d.score_o+CASE WHEN next_winner='O' THEN 1 ELSE 0 END,
   score_draw=d.score_draw+CASE WHEN next_winner='draw' THEN 1 ELSE 0 END
 WHERE id=d.id RETURNING * INTO d;
 RETURN d;
END $$;

CREATE FUNCTION public.ne_duel_reset(_id uuid,_revision integer)
RETURNS public.aurora_duels LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d public.aurora_duels;
BEGIN
 IF auth.uid() IS NULL THEN RAISE insufficient_privilege USING MESSAGE='No autorizado';END IF;
 SELECT * INTO d FROM public.aurora_duels WHERE id=_id AND auth.uid() IN(player_x,player_o) FOR UPDATE;
 IF NOT FOUND OR NOT public.ne_duel_lock_pair(d.couple_id,d.player_x,d.player_o) THEN RAISE insufficient_privilege USING MESSAGE='Partida no disponible';END IF;
 IF _revision IS NULL OR d.revision<>_revision THEN RAISE serialization_failure USING MESSAGE='La partida cambió';END IF;
 IF d.winner IS NULL THEN RAISE check_violation USING MESSAGE='Termina la ronda primero';END IF;
 UPDATE public.aurora_duels SET board=array_fill(''::text,ARRAY[9]),turn='X',winner=NULL,round=d.round+1,revision=d.revision+1,updated_at=now()
 WHERE id=d.id RETURNING * INTO d;
 RETURN d;
END $$;
REVOKE ALL ON FUNCTION public.ne_duel_start(uuid,uuid),public.ne_duel_move(uuid,integer,integer),public.ne_duel_reset(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ne_duel_start(uuid,uuid),public.ne_duel_move(uuid,integer,integer),public.ne_duel_reset(uuid,integer) TO authenticated;
DO $$BEGIN
 IF EXISTS(SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.aurora_duels;END IF;
END$$;
COMMIT;
