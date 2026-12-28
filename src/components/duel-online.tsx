import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Gamepad2, RefreshCw, Wifi } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useRealtime } from "@/hooks/use-realtime";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  decodeDuelMembership,
  decodePairDuel,
  duelQueryKey,
  newerDuel,
  playDuel,
  type DuelMatch,
} from "@/lib/duel";

// New migration's API, kept isolated until generated DB types are refreshed.
const api = supabase as unknown as SupabaseClient;
function one(value: unknown) {
  return Array.isArray(value) ? value[0] : value;
}
function checked(value: unknown, uid: string, cid: string, partner: string): DuelMatch {
  const m = decodePairDuel(one(value), uid, cid, partner);
  if (!m) throw Error("Partida no válida");
  return m;
}
const membershipKey = (uid: string) => ["couple_members", "duel-authority", uid] as const;
export function OnlineDuel() {
  const { user, loading } = useAuth();
  const uid = user?.id ?? "";
  useRealtime("couple_members");
  // Cached membership is not authority. Read the exact current pair anew before
  // showing the game, then refresh it on membership changes/reconnect.
  const membership = useQuery({
    queryKey: membershipKey(uid),
    enabled: !!uid,
    queryFn: async ({ signal }) => {
      const { data, error } = await api
        .from("couple_members")
        .select("couple_id,user_id")
        .abortSignal(signal);
      if (error) throw error;
      return decodeDuelMembership(data, uid);
    },
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
    retry: 1,
    staleTime: 0,
  });
  if (membership.isError || membership.isPaused)
    return (
      <section className="surface p-5">
        <h2 className="font-semibold text-xl">Jueguen a distancia</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          No se pudo comprobar tu vínculo. Revisa la conexión.
        </p>
        <Button className="mt-3" variant="outline" onClick={() => void membership.refetch()}>
          Reintentar
        </Button>
      </section>
    );
  if (loading || (uid && !membership.isFetchedAfterMount))
    return (
      <section className="surface p-5" role="status">
        Preparando su partida…
      </section>
    );
  const cid = membership.data?.coupleId ?? "",
    partner = membership.data?.partnerId ?? "";
  return !uid || !cid || !partner ? (
    <section className="surface p-5">
      <h2 className="font-semibold text-xl">Jueguen a distancia</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Vincula a tu pareja para compartir una partida privada.
      </p>
    </section>
  ) : (
    <Match key={JSON.stringify([uid, cid, partner])} uid={uid} cid={cid} partner={partner} />
  );
}
function Match({ uid, cid, partner }: { uid: string; cid: string; partner: string }) {
  const qc = useQueryClient(),
    queryKey = useMemo(() => duelQueryKey(uid, cid, partner), [uid, cid, partner]);
  useRealtime("aurora_duels");
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const valid = useRef(true),
    generation = useRef(0);
  // Never allow an in-flight response from a previous account or former pairing
  // to write into the new account's in-memory/persisted query cache.
  useLayoutEffect(() => {
    valid.current = true;
    const {
      data: { subscription },
    } = api.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id !== uid) {
        valid.current = false;
        ++generation.current;
      }
    });
    return () => {
      valid.current = false;
      ++generation.current;
      subscription.unsubscribe();
      void qc.cancelQueries({ queryKey, exact: true });
      qc.removeQueries({ queryKey, exact: true });
    };
  }, [uid, qc, queryKey]);
  const query = useQuery({
    queryKey,
    enabled: !busy,
    queryFn: async ({ signal }) => {
      const [x, o] = [uid, partner].sort();
      const { data, error } = await api
        .from("aurora_duels")
        .select("*")
        .eq("couple_id", cid)
        .eq("player_x", x)
        .eq("player_o", o)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return checked(data, uid, cid, partner);
    },
    structuralSharing: (before, after) =>
      newerDuel(
        decodePairDuel(before, uid, cid, partner),
        decodePairDuel(after, uid, cid, partner),
      ),
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
    retry: 1,
    staleTime: 0,
  });
  const connecting = !query.isFetchedAfterMount || query.isLoading;
  const unavailable = query.isError || query.isPaused;
  const game = connecting || unavailable ? null : query.data,
    mark = game?.player_x === uid ? "X" : "O",
    myTurn = game?.turn === mark;
  async function act(action: "start" | "move" | "reset", cell?: number) {
    if (!valid.current || inFlight.current || connecting || unavailable) return;
    if (
      action === "move" &&
      (!game || !myTurn || cell === undefined || !playDuel(game.board, mark, cell))
    )
      return;
    if (action === "reset" && (!game || !game.winner)) return;
    if (action === "start" && game) return;
    const token = generation.current;
    const current = () => valid.current && generation.current === token;
    inFlight.current = true;
    setBusy(true);
    setMessage("");
    try {
      await qc.cancelQueries({ queryKey, exact: true });
      if (!current()) return;
      const fn =
        action === "start" ? "ne_duel_start" : action === "move" ? "ne_duel_move" : "ne_duel_reset";
      const args =
        action === "start"
          ? { _couple: cid, _partner: partner }
          : {
              _id: game!.id,
              _revision: game!.revision,
              ...(action === "move" ? { _cell: cell } : {}),
            };
      const { data, error } = await api.rpc(fn, args);
      if (!current()) return;
      if (error) throw error;
      const next = checked(data, uid, cid, partner);
      // A read begun before the confirmed mutation cannot overwrite its result,
      // even if the network finishes out of order.
      await qc.cancelQueries({ queryKey, exact: true });
      if (!current()) return;
      qc.setQueryData<DuelMatch | null>(queryKey, (prior) => newerDuel(prior, next));
    } catch {
      if (!current()) return;
      setMessage(
        "No se pudo confirmar la jugada. Actualizamos la partida antes de que intentes de nuevo.",
      );
      // refetch works while the observer is disabled for the in-flight action.
      await Promise.all([
        query.refetch(),
        qc.invalidateQueries({ queryKey: membershipKey(uid), exact: true }),
      ]);
    } finally {
      if (current()) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <section className="surface space-y-5 p-5 sm:p-8" aria-label="Tres en raya en línea">
      <header className="flex flex-wrap gap-3 justify-between items-start">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-primary text-xs font-semibold uppercase tracking-widest">
            <Wifi size={16} /> En línea · pareja
          </div>
          <h2 className="mt-2 font-display text-2xl font-semibold">Un duelo juntos</h2>
          <p role="status" className="mt-1 text-sm text-muted-foreground">
            {connecting
              ? "Buscando una partida…"
              : unavailable
                ? "No se pudo conectar a la partida privada."
                : !game
                  ? "Comienza o continúa la misma partida desde ambos dispositivos."
                  : game.winner === "draw"
                    ? "¡Empate!"
                    : game.winner
                      ? game.winner === mark
                        ? "¡Ganaste!"
                        : "¡Tu pareja ganó!"
                      : myTurn
                        ? "Tu turno"
                        : "Turno de tu pareja"}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={query.isFetching || busy}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={16} /> Actualizar
        </Button>
      </header>
      {unavailable ? (
        <p className="text-sm text-muted-foreground">
          Revisa la conexión e inténtalo otra vez. No se juega sin el servidor para evitar que las
          partidas se descoordinen.
        </p>
      ) : !game && !connecting ? (
        <Button disabled={busy} onClick={() => void act("start")}>
          <Gamepad2 size={17} /> Empezar partida en pareja
        </Button>
      ) : (
        game && (
          <>
            <div className="flex justify-between flex-wrap gap-2 text-sm">
              <span>Ronda {game.round}</span>
              <span>
                Juegas con <b>{mark}</b>
              </span>
            </div>
            <div className="mx-auto grid w-full max-w-xs grid-cols-3 gap-2">
              {game.board.map((cell, i) => (
                <button
                  type="button"
                  key={i}
                  disabled={busy || !myTurn || Boolean(game.winner) || Boolean(cell)}
                  onClick={() => void act("move", i)}
                  aria-label={`Casilla ${i + 1}: ${cell || "vacía"}`}
                  className="flex min-w-0 aspect-square items-center justify-center rounded-2xl border border-border bg-background/50 text-4xl font-bold text-primary transition-colors hover:bg-primary/15 disabled:cursor-default disabled:hover:bg-background/50"
                >
                  {cell}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2 rounded-2xl bg-background/40 p-3 text-center text-xs">
              <div>
                Tú
                <strong className="block text-xl">
                  {mark === "X" ? game.score_x : game.score_o}
                </strong>
              </div>
              <div>
                Empates<strong className="block text-xl">{game.score_draw}</strong>
              </div>
              <div>
                Tu pareja
                <strong className="block text-xl">
                  {mark === "X" ? game.score_o : game.score_x}
                </strong>
              </div>
            </div>
            {game.winner && (
              <Button disabled={busy} onClick={() => void act("reset")}>
                Jugar otra ronda
              </Button>
            )}
          </>
        )
      )}
      {message && (
        <p role="alert" className="text-sm text-muted-foreground">
          {message}
        </p>
      )}
    </section>
  );
}
