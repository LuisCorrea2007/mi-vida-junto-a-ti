import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Expand, Play, Pause, RotateCcw, RotateCw, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  availableLanguages,
  decodeRoom,
  directCinemaUrl,
  newerRoom,
  targetPosition,
  validCinemaFolder,
  type CinemaLanguage,
  type CinemaMovie,
  type CinemaRoom,
} from "@/lib/cinema";

const api = supabase as unknown as SupabaseClient;
const label = (l: CinemaLanguage) =>
  l === "es" ? "Español" : l === "en" ? "English" : "Archivo original";
type Action = "play" | "pause" | "seek" | "language";
type Request = {
  _room: string;
  _revision: number;
  _request: string;
  _action: Action;
  _position: number;
  _language: CinemaLanguage;
};
const first = (value: unknown) => (Array.isArray(value) ? value[0] : value);
export function CinemaPlayer({
  movie,
  uid,
  cid,
  partner,
}: {
  movie: CinemaMovie;
  uid: string;
  cid: string;
  partner: string;
}) {
  const qc = useQueryClient(),
    paired = !!(cid && partner);
  const langs = availableLanguages(movie);
  const [individual, setIndividual] = useState(!paired),
    [localLanguage, setLocalLanguage] = useState<CinemaLanguage>(langs[0] ?? "es");
  const [source, setSource] = useState<{ key: string; url: string } | null>(null),
    [sourceBusy, setSourceBusy] = useState(false);
  const [ready, setReady] = useState(false),
    [position, setPosition] = useState(0),
    [duration, setDuration] = useState(0);
  const [issue, setIssue] = useState(""),
    [busy, setBusy] = useState(false),
    [expanded, setExpanded] = useState(false),
    [live, setLive] = useState(false);
  const [pending, setPending] = useState<Request | null>(null);
  const video = useRef<HTMLVideoElement>(null),
    player = useRef<HTMLDivElement>(null),
    alive = useRef(true),
    commandLock = useRef(false),
    sourceEpoch = useRef(0);
  const key = useMemo(
    () => ["aurora_cinema_rooms", uid, cid, partner, movie.id] as const,
    [uid, cid, partner, movie.id],
  );
  const query = useQuery({
    queryKey: key,
    enabled: paired && !individual,
    retry: 1,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: 3000,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await api
        .from("aurora_cinema_rooms")
        .select("*")
        .eq("couple_id", cid)
        .eq("movie_id", movie.id)
        .eq("member_a", [uid, partner].sort()[0])
        .eq("member_b", [uid, partner].sort()[1])
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      return decodeRoom(data, uid, cid, partner, movie.id);
    },
    structuralSharing: (previous, next) =>
      newerRoom(previous as CinemaRoom | null | undefined, next as CinemaRoom | null),
  });
  const room = !query.isError && !query.isPaused && query.isFetchedAfterMount ? query.data : null;
  const language = individual ? localLanguage : (room?.language ?? langs[0] ?? "es");
  const raw =
    language === "es" ? movie.source_es : language === "en" ? movie.source_en : movie.file_path;
  const sourceKey = JSON.stringify([language, raw]);
  const playable =
    source?.key === sourceKey && (!individual ? !!room : true) ? source.url : undefined;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      sourceEpoch.current++;
    };
  }, []);
  useEffect(() => {
    if (!paired || individual) {
      setLive(false);
      return;
    }
    const channel = supabase
      .channel(`cine-room:${movie.id}:${uid}:${crypto.randomUUID()}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "aurora_cinema_rooms",
          filter: `movie_id=eq.${movie.id}`,
        },
        () => {
          if (alive.current) void qc.invalidateQueries({ queryKey: key });
        },
      )
      .subscribe((status) => {
        if (alive.current) {
          setLive(status === "SUBSCRIBED");
          if (status === "SUBSCRIBED") void qc.invalidateQueries({ queryKey: key });
        }
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [paired, individual, movie.id, uid, qc, key]);
  // Invalidate outstanding source requests on language changes; media never auto-fetches.
  useEffect(() => {
    sourceEpoch.current++;
    setSource(null);
    setReady(false);
    setPosition(0);
    setDuration(0);
    setSourceBusy(false);
  }, [sourceKey, individual]);
  // When authorization fails or the room disappears, stop and unload the video.
  useEffect(() => {
    if (!individual && !room) {
      sourceEpoch.current++;
      setSource(null);
      setReady(false);
    }
  }, [individual, room?.id, query.isError, query.isPaused]);
  async function authorizeSource() {
    if (!raw || sourceBusy || !langs.includes(language)) return;
    const epoch = ++sourceEpoch.current;
    setSourceBusy(true);
    setIssue("");
    try {
      let url: string;
      if (language === "file") {
        if (!validCinemaFolder(movie.user_id, raw)) throw Error("Ruta de archivo no válida.");
        const { data, error } = await supabase.storage.from("cinema").createSignedUrl(raw, 600);
        if (error || !data?.signedUrl) throw Error("No se pudo autorizar el archivo.");
        url = data.signedUrl;
      } else url = directCinemaUrl(raw);
      if (alive.current && epoch === sourceEpoch.current) setSource({ key: sourceKey, url });
    } catch (e) {
      if (alive.current && epoch === sourceEpoch.current)
        setIssue(e instanceof Error ? e.message : "Fuente no disponible.");
    } finally {
      if (alive.current && epoch === sourceEpoch.current) setSourceBusy(false);
    }
  }
  async function start() {
    if (commandLock.current || !paired) return;
    commandLock.current = true;
    setBusy(true);
    setIssue("");
    try {
      await qc.cancelQueries({ queryKey: key });
      const { data, error } = await api.rpc("ne_cinema_start", {
        _cid: cid,
        _partner: partner,
        _movie: movie.id,
      });
      if (error) throw error;
      const result = decodeRoom(first(data), uid, cid, partner, movie.id);
      if (!result) throw Error("Sala no válida");
      if (alive.current) {
        qc.setQueryData(key, (previous: CinemaRoom | null) => newerRoom(previous, result));
        void query.refetch();
      }
    } catch {
      if (alive.current)
        setIssue("No se pudo abrir la sala. Comprueba el vínculo y vuelve a intentar.");
    } finally {
      commandLock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function send(request: Request) {
    if (commandLock.current || individual || !room || request._room !== room.id) return;
    commandLock.current = true;
    setBusy(true);
    setIssue("");
    try {
      await qc.cancelQueries({ queryKey: key });
      const { data, error } = await api.rpc("ne_cinema_change", request);
      if (error) {
        if (error.code === "40001" || error.code === "42501" || error.code === "23514") {
          setPending(null);
          setIssue(
            error.code === "40001"
              ? "Tu pareja cambió la reproducción. Se actualizó la sala. Intenta de nuevo."
              : "El control no está disponible.",
          );
          return;
        }
        throw error;
      }
      const result = decodeRoom(first(data), uid, cid, partner, movie.id);
      if (!result) throw Error("Sala no válida");
      if (alive.current) {
        qc.setQueryData(key, (prev: CinemaRoom | null) => newerRoom(prev, result));
        setPending(null);
      }
    } catch {
      if (alive.current) {
        setPending(request);
        setIssue("No se confirmó el control. Puedes reintentar la misma solicitud sin duplicarla.");
      }
    } finally {
      commandLock.current = false;
      if (alive.current) {
        setBusy(false);
        void query.refetch();
      }
    }
  }
  function command(action: Action, nextPosition?: number, nextLanguage?: CinemaLanguage) {
    if (!room || pending || busy) return;
    const now = video.current?.currentTime ?? targetPosition(room, Date.now(), duration || 86400);
    const request: Request = {
      _room: room.id,
      _revision: room.revision,
      _request: crypto.randomUUID(),
      _action: action,
      _position: Math.max(0, Math.min(nextPosition ?? now, 86399.999)),
      _language: nextLanguage ?? room.language,
    };
    void send(request);
  }
  useEffect(() => {
    const el = video.current;
    if (individual || !room || !ready || !el || !playable) return;
    if (!langs.includes(room.language)) return;
    const target = targetPosition(room, Date.now(), el.duration);
    if (Math.abs(el.currentTime - target) > 0.5) el.currentTime = target;
    if (room.playing) {
      if (el.paused)
        void el.play().catch(() => {
          if (alive.current)
            setIssue(
              "Pulsa reproducir aquí para continuar. El navegador bloqueó el inicio automático.",
            );
        });
    } else if (!el.paused) el.pause();
  }, [individual, room?.revision, room?.id, ready, playable]);
  useEffect(() => {
    if (individual || !room?.playing || !ready || !playable) return;
    const timer = window.setInterval(() => {
      const el = video.current;
      if (!el || el.paused || document.visibilityState !== "visible") return;
      const target = targetPosition(room, Date.now(), el.duration);
      if (Math.abs(el.currentTime - target) > 1.5) el.currentTime = target;
    }, 2000);
    return () => window.clearInterval(timer);
  }, [individual, room?.revision, room?.id, ready, playable]);
  function localSkip(amount: number) {
    const el = video.current;
    if (el) el.currentTime = Math.max(0, Math.min(el.duration || 86400, el.currentTime + amount));
  }
  async function fullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setExpanded(false);
        return;
      }
      if (player.current?.requestFullscreen) {
        await player.current.requestFullscreen();
        return;
      }
      const el = video.current as
        (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
      if (el?.webkitEnterFullscreen) {
        el.webkitEnterFullscreen();
        return;
      }
    } catch {
      /* responsive fallback below */
    }
    setExpanded((x) => !x);
  }
  useEffect(() => {
    if (!expanded) return;
    const listener = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [expanded]);
  if (!langs.length)
    return <p role="alert">La fuente guardada no es compatible o necesita ser actualizada.</p>;
  const canControl = !!room && ready && !!playable && !busy && !pending;
  return (
    <section className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="min-w-0 grow break-words font-display text-xl">{movie.title}</h3>
        {paired && (
          <Button
            variant="outline"
            onClick={() => {
              setIndividual((v) => !v);
              setPending(null);
              setIssue("");
            }}
            disabled={busy}
          >
            {individual ? "Ver en pareja" : "Ver individualmente"}
          </Button>
        )}
      </div>
      {!individual && !room ? (
        <div className="rounded-2xl border border-border bg-background/70 space-y-3 p-5">
          <p className="flex items-center gap-2 font-medium">
            <Users className="size-5 text-primary shrink-0" /> Sala privada
          </p>
          {query.isError ? (
            <p role="alert" className="text-sm">
              No se pudo comprobar el estado de la sala.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Abre la sala. Tu pareja puede entrar desde esta misma película en su cuenta. Cada
              dispositivo reproduce su propia conexión al archivo.
            </p>
          )}
          <Button disabled={busy || query.isFetching} onClick={() => void start()}>
            {busy ? "Abriendo…" : "Abrir sala compartida"}
          </Button>
          {query.isError && (
            <Button variant="outline" onClick={() => void query.refetch()}>
              Reintentar
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap justify-between gap-3">
            <label className="flex min-w-0 items-center flex-wrap gap-2 text-sm">
              Idioma{" "}
              <select
                aria-label="Idioma de la película"
                value={language}
                disabled={!individual && (!room || busy || !!pending)}
                onChange={(e) => {
                  const lang = e.target.value as CinemaLanguage;
                  if (individual) setLocalLanguage(lang);
                  else command("language", undefined, lang);
                }}
                className="rounded-xl border border-border bg-background px-3 py-2 max-w-full"
              >
                {langs.map((l) => (
                  <option key={l} value={l}>
                    {label(l)}
                  </option>
                ))}
              </select>
            </label>
            <p role="status" className="self-center text-xs text-muted-foreground">
              {individual
                ? "Reproducción individual"
                : live
                  ? "Sala compartida · cambios en vivo"
                  : "Sala compartida · consulta periódica"}
            </p>
          </div>
          <div
            ref={player}
            className={`${expanded ? "fixed inset-0 z-[100] flex flex-col justify-center bg-background p-3 overflow-auto" : ""} min-w-0 space-y-4 rounded-2xl`}
          >
            <div className="relative min-h-36 overflow-hidden rounded-2xl bg-black/90">
              {playable ? (
                <video
                  key={sourceKey}
                  ref={video}
                  src={playable}
                  controls={individual}
                  playsInline
                  preload="metadata"
                  className="aspect-video w-full max-h-[65vh] object-contain"
                  onLoadedMetadata={(e) => {
                    setDuration(e.currentTarget.duration);
                    setReady(true);
                  }}
                  onTimeUpdate={(e) => setPosition(e.currentTarget.currentTime)}
                  onError={() => {
                    setReady(false);
                    setIssue("No se pudo reproducir el video. Comprueba el enlace o el formato.");
                  }}
                />
              ) : (
                <div className="flex min-h-36 aspect-video flex-col items-center justify-center gap-3 p-4 text-center text-white">
                  <Play aria-hidden="true" className="size-10" />
                  <p className="text-sm">
                    Carga este video autorizado cuando estés listo. Los enlaces externos conectan
                    con su proveedor.
                  </p>
                  <Button
                    disabled={sourceBusy || !langs.includes(language)}
                    onClick={() => void authorizeSource()}
                  >
                    {sourceBusy ? "Cargando…" : "Cargar video"}
                  </Button>
                </div>
              )}
            </div>
            {!individual && (
              <div className="space-y-3">
                <label className="block text-sm">
                  Posición{" "}
                  <span className="tabular-nums text-muted-foreground">
                    {Math.floor(position)} s
                  </span>
                  <input
                    type="range"
                    className="block w-full accent-primary"
                    aria-label="Posición de reproducción"
                    min={0}
                    max={Number.isFinite(duration) && duration > 0 ? duration : 1}
                    step={1}
                    value={Math.min(
                      position,
                      Number.isFinite(duration) && duration > 0 ? duration : 1,
                    )}
                    disabled={!canControl}
                    onChange={(e) => setPosition(Number(e.target.value))}
                    onPointerUp={(e) => command("seek", Number(e.currentTarget.value))}
                    onKeyUp={(e) => {
                      if (
                        ["ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(
                          e.key,
                        )
                      )
                        command("seek", Number(e.currentTarget.value));
                    }}
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Retroceder 10 segundos"
                    disabled={!canControl}
                    onClick={() =>
                      command("seek", Math.max(0, (video.current?.currentTime ?? position) - 10))
                    }
                  >
                    <RotateCcw className="size-5" />
                  </Button>
                  <Button disabled={!canControl} onClick={() => command("play")}>
                    <Play className="size-4" /> Reproducir juntos
                  </Button>
                  <Button variant="outline" disabled={!canControl} onClick={() => command("pause")}>
                    <Pause className="size-4" /> Pausar juntos
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Adelantar 10 segundos"
                    disabled={!canControl}
                    onClick={() =>
                      command(
                        "seek",
                        Math.min(duration || 86400, (video.current?.currentTime ?? position) + 10),
                      )
                    }
                  >
                    <RotateCw className="size-5" />
                  </Button>
                  {room?.playing && ready && (
                    <Button
                      variant="outline"
                      onClick={() =>
                        void video.current
                          ?.play()
                          .then(() => setIssue(""))
                          .catch(() => setIssue("No se pudo iniciar localmente."))
                      }
                    >
                      Reproducir aquí
                    </Button>
                  )}
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {individual && ready && (
                <>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Retroceder 10 segundos"
                    onClick={() => localSkip(-10)}
                  >
                    <RotateCcw className="size-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Adelantar 10 segundos"
                    onClick={() => localSkip(10)}
                  >
                    <RotateCw className="size-4" />
                  </Button>
                </>
              )}
              <Button variant="outline" onClick={() => void fullscreen()} disabled={!playable}>
                <Expand className="size-4" />
                {expanded ? "Reducir" : "Pantalla grande"}
              </Button>
              {playable && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setSource(null);
                    setReady(false);
                    setIssue("");
                  }}
                >
                  Cerrar video
                </Button>
              )}
            </div>
          </div>
        </>
      )}
      {issue && (
        <p role="alert" className="break-words text-sm text-muted-foreground">
          {issue}
        </p>
      )}
      {pending && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || !room} onClick={() => void send(pending)}>
            Reintentar control
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              setPending(null);
              void query.refetch();
            }}
          >
            Descartar solicitud
          </Button>
        </div>
      )}
    </section>
  );
}
