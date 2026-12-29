import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  Expand,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Users,
  Volume2,
  VolumeX,
  RefreshCw,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  cinemaClock,
  cinemaSourceReady,
  cinemaLease,
  cinemaPrivateExpiry,
  type CinemaScope,
} from "@/lib/cinema-night";
import { runCinema, signCinemaSource } from "@/lib/cinema-session";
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
  scope,
}: {
  movie: CinemaMovie;
  uid: string;
  cid: string;
  partner: string;
  scope: CinemaScope;
}) {
  const qc = useQueryClient(),
    paired = !!(cid && partner);
  const langs = availableLanguages(movie);
  const [individual, setIndividual] = useState(!paired),
    [localLanguage, setLocalLanguage] = useState<CinemaLanguage>(langs[0] ?? "es");
  const [source, setSource] = useState<{ key: string; url: string; expiresAt: number } | null>(
      null,
    ),
    [sourceBusy, setSourceBusy] = useState(false);
  const [ready, setReady] = useState(false),
    [position, setPosition] = useState(0),
    [duration, setDuration] = useState(0);
  const [issue, setIssue] = useState(""),
    [busy, setBusy] = useState(false),
    [expanded, setExpanded] = useState(false),
    [live, setLive] = useState(false);
  const [pending, setPending] = useState<Request | null>(null);
  const scrubbing = useRef(false);
  const [volume, setVolume] = useState(0.8),
    [muted, setMuted] = useState(false),
    [buffering, setBuffering] = useState(false),
    [finished, setFinished] = useState(false);
  const [clock, setClock] = useState(() => performance.now());
  const operation = useRef<AbortController | null>(null),
    sourceOperation = useRef<AbortController | null>(null);
  useEffect(() => {
    const id = setInterval(() => setClock(performance.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const video = useRef<HTMLVideoElement>(null),
    player = useRef<HTMLDivElement>(null),
    alive = useRef(true),
    commandLock = useRef(false),
    sourceEpoch = useRef(cinemaLease()).current;
  const attachVideo = useCallback((node: HTMLVideoElement | null) => {
    const previous = video.current;
    if (previous && previous !== node) {
      previous.pause();
      previous.removeAttribute("src");
      previous.load();
    }
    video.current = node;
  }, []);
  const key = useMemo(
    () => ["aurora_cinema_rooms", uid, scope.signature, movie.id] as const,
    [uid, scope.signature, movie.id],
  );
  const query = useQuery({
    queryKey: key,
    enabled: paired && !individual,
    retry: 0,
    gcTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: 3000,
    staleTime: 0,
    queryFn: ({ signal }) =>
      runCinema(
        scope,
        async (bearer, requestSignal) => {
          const { data, error } = await api
            .from("aurora_cinema_rooms")
            .select("*")
            .eq("couple_id", cid)
            .eq("movie_id", movie.id)
            .eq("member_a", [uid, partner].sort()[0])
            .eq("member_b", [uid, partner].sort()[1])
            .setHeader("Authorization", bearer)
            .abortSignal(requestSignal)
            .maybeSingle();
          if (error) throw error;
          return decodeRoom(data, uid, cid, partner, movie.id);
        },
        signal,
      ),
    structuralSharing: (previous, next) =>
      newerRoom(previous as CinemaRoom | null | undefined, next as CinemaRoom | null),
  });
  const roomLease = useRef({ updated: 0, at: 0 });
  if (query.dataUpdatedAt && query.dataUpdatedAt !== roomLease.current.updated)
    roomLease.current = { updated: query.dataUpdatedAt, at: performance.now() };
  const room =
    !query.isError &&
    !query.isPaused &&
    query.isFetchedAfterMount &&
    !!roomLease.current.updated &&
    performance.now() - roomLease.current.at < 10_000
      ? query.data
      : null;
  const language = individual ? localLanguage : (room?.language ?? langs[0] ?? "es");
  const raw =
    language === "es" ? movie.source_es : language === "en" ? movie.source_en : movie.file_path;
  const sourceKey = JSON.stringify([language, raw]);
  const playable =
    source &&
    cinemaSourceReady(
      {
        base: source.key === sourceKey,
        online: typeof navigator !== "undefined" && navigator.onLine,
        verified: individual || !!room,
        expiresAt: source.expiresAt,
      },
      performance.now(),
    )
      ? source.url
      : undefined;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      sourceEpoch.invalidate();
      operation.current?.abort();
      sourceOperation.current?.abort();
      video.current?.pause();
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
    sourceEpoch.invalidate();
    sourceOperation.current?.abort();
    setSource(null);
    setReady(false);
    setPosition(0);
    setDuration(0);
    setBuffering(false);
    setFinished(false);
    setSourceBusy(false);
  }, [sourceKey, individual]);
  // When authorization fails or the room disappears, stop and unload the video.
  useEffect(() => {
    if (!individual && !room) {
      sourceEpoch.invalidate();
      sourceOperation.current?.abort();
      setSource(null);
      setReady(false);
      setSourceBusy(false);
      setBuffering(false);
    }
  }, [individual, room?.id, query.isError, query.isPaused]);
  useEffect(() => {
    if (source && source.expiresAt <= performance.now()) {
      setSource(null);
      setReady(false);
      setIssue("El acceso temporal terminó. Carga de nuevo el video para continuar.");
    }
  }, [source, clock]);
  useEffect(() => {
    const el = video.current;
    if (el) {
      el.volume = volume;
      el.muted = muted;
    }
  }, [volume, muted, playable]);
  async function authorizeSource() {
    if (!raw || sourceBusy || !langs.includes(language) || (!individual && !room)) return;
    sourceEpoch.invalidate();
    const current = sourceEpoch.pin();
    sourceOperation.current?.abort();
    const ctrl = new AbortController();
    sourceOperation.current = ctrl;
    setSourceBusy(true);
    setIssue("");
    setBuffering(true);
    setFinished(false);
    try {
      const result = await runCinema(
        scope,
        async (bearer, requestSignal) => {
          const { data, error } = await supabase
            .from("cinema_movies")
            .select("id,user_id,source_es,source_en,file_path")
            .eq("id", movie.id)
            .in("user_id", scope.owners)
            .setHeader("Authorization", bearer)
            .abortSignal(requestSignal)
            .maybeSingle();
          const current =
            language === "es"
              ? data?.source_es
              : language === "en"
                ? data?.source_en
                : data?.file_path;
          if (
            error ||
            !data ||
            data.id !== movie.id ||
            data.user_id !== movie.user_id ||
            current !== raw
          )
            throw Error("La fuente cambió.");
          if (language === "file") {
            if (!validCinemaFolder(movie.user_id, raw)) throw Error("Ruta de archivo no válida.");
            const issuedAt = performance.now();
            const url = await signCinemaSource(movie.user_id, raw, bearer, requestSignal);
            const expiresAt = cinemaPrivateExpiry(issuedAt, performance.now());
            if (expiresAt === null)
              throw Error("La autorización tardó demasiado. Vuelve a cargar.");
            return { url, expiresAt };
          }
          return { url: directCinemaUrl(raw), expiresAt: Infinity };
        },
        ctrl.signal,
      );
      if (result.expiresAt - performance.now() < 10_000)
        throw Error("La autorización tardó demasiado. Vuelve a cargar.");
      if (alive.current && !ctrl.signal.aborted && current())
        setSource({ key: sourceKey, ...result });
    } catch {
      if (alive.current && !ctrl.signal.aborted && current()) {
        setBuffering(false);
        setIssue("No se pudo autorizar el video. Comprueba el vínculo y vuelve a cargarlo.");
      }
    } finally {
      if (sourceOperation.current === ctrl) sourceOperation.current = null;
      if (alive.current && current()) setSourceBusy(false);
    }
  }
  async function start() {
    if (commandLock.current || !paired || !navigator.onLine) return;
    commandLock.current = true;
    const ctrl = new AbortController();
    operation.current = ctrl;
    setBusy(true);
    setIssue("");
    try {
      await qc.cancelQueries({ queryKey: key });
      const { data, error } = await runCinema(
        scope,
        async (bearer, requestSignal) =>
          await api
            .rpc("ne_cinema_start", {
              _cid: cid,
              _partner: partner,
              _movie: movie.id,
            })
            .setHeader("Authorization", bearer)
            .abortSignal(requestSignal),
        ctrl.signal,
      );
      if (error) throw error;
      const result = decodeRoom(first(data), uid, cid, partner, movie.id);
      if (!result) throw Error("Sala no válida");
      if (alive.current && !ctrl.signal.aborted) {
        qc.setQueryData(key, (previous: CinemaRoom | null) => newerRoom(previous, result));
        void query.refetch();
      }
    } catch {
      if (alive.current)
        setIssue("No se pudo abrir la sala. Comprueba el vínculo y vuelve a intentar.");
    } finally {
      commandLock.current = false;
      if (operation.current === ctrl) operation.current = null;
      if (alive.current) setBusy(false);
    }
  }
  async function send(request: Request) {
    if (
      commandLock.current ||
      individual ||
      !room ||
      request._room !== room.id ||
      !navigator.onLine
    )
      return;
    commandLock.current = true;
    const ctrl = new AbortController();
    operation.current = ctrl;
    setBusy(true);
    setIssue("");
    try {
      await qc.cancelQueries({ queryKey: key });
      const { data, error } = await runCinema(
        scope,
        async (bearer, requestSignal) =>
          await api
            .rpc("ne_cinema_change", request)
            .setHeader("Authorization", bearer)
            .abortSignal(requestSignal),
        ctrl.signal,
      );
      if (!alive.current || ctrl.signal.aborted) return;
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
      if (alive.current && !ctrl.signal.aborted) {
        qc.setQueryData(key, (prev: CinemaRoom | null) => newerRoom(prev, result));
        setPending(null);
      }
    } catch {
      if (alive.current && !ctrl.signal.aborted) {
        setPending(request);
        setIssue("No se confirmó el control. Puedes reintentar la misma solicitud sin duplicarla.");
      }
    } finally {
      commandLock.current = false;
      if (operation.current === ctrl) operation.current = null;
      if (alive.current) {
        setBusy(false);
        void query.refetch();
      }
    }
  }
  function command(action: Action, nextPosition?: number, nextLanguage?: CinemaLanguage) {
    if (!room || pending || busy || !navigator.onLine) return;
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
  async function syncLocal() {
    const el = video.current;
    if (!el || !room || !ready || !playable) return;
    el.currentTime = targetPosition(room, Date.now(), el.duration);
    setFinished(false);
    try {
      if (room.playing) await el.play();
      else el.pause();
      setIssue("");
    } catch {
      setIssue("No se pudo iniciar localmente. Pulsa de nuevo.");
    }
  }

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
          {query.isError || query.isPaused || (!!query.data && !room) ? (
            <p role="alert" className="text-sm">
              No se pudo comprobar el estado de la sala.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Abre la sala. Tu pareja puede entrar desde esta misma película en su cuenta. Cada
              dispositivo reproduce su propia conexión al archivo.
            </p>
          )}
          <Button
            disabled={busy || query.isFetching || query.isPaused}
            onClick={() => void start()}
          >
            {busy ? "Abriendo…" : "Abrir sala compartida"}
          </Button>
          {(query.isError || query.isPaused || (!!query.data && !room)) && (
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
              {" · "}
              {finished
                ? "Fin local"
                : buffering
                  ? "Cargando video local"
                  : ready
                    ? "Tu video está listo"
                    : "Video sin cargar"}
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
                  ref={attachVideo}
                  src={playable}
                  controls={individual}
                  playsInline
                  preload="metadata"
                  className="aspect-video w-full max-h-[65vh] object-contain"
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration;
                    if (!Number.isFinite(d) || d <= 0) {
                      setSource(null);
                      setReady(false);
                      setIssue("La duración no es compatible con esta sala.");
                      return;
                    }
                    setDuration(d);
                    setReady(true);
                    e.currentTarget.volume = volume;
                    e.currentTarget.muted = muted;
                  }}
                  onWaiting={() => setBuffering(true)}
                  onCanPlay={() => setBuffering(false)}
                  onPlaying={() => {
                    setFinished(false);
                    setBuffering(false);
                  }}
                  onEnded={() => setFinished(true)}
                  onTimeUpdate={(e) => {
                    if (!scrubbing.current) setPosition(e.currentTarget.currentTime);
                  }}
                  onError={() => {
                    setReady(false);
                    setSource(null);
                    setBuffering(false);
                    setIssue(
                      "No se pudo reproducir el video. Comprueba el formato o vuelve a cargar para renovar el acceso.",
                    );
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
                    {cinemaClock(position)} / {cinemaClock(duration)}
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
                    onPointerDown={() => {
                      scrubbing.current = true;
                    }}
                    onPointerCancel={() => {
                      scrubbing.current = false;
                      setPosition(video.current?.currentTime ?? 0);
                    }}
                    onPointerUp={(e) => {
                      scrubbing.current = false;
                      command("seek", Number(e.currentTarget.value));
                    }}
                    onKeyDown={() => {
                      scrubbing.current = true;
                    }}
                    onBlur={() => {
                      scrubbing.current = false;
                    }}
                    onKeyUp={(e) => {
                      scrubbing.current = false;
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
                    <Button variant="outline" onClick={() => void syncLocal()}>
                      Reproducir aquí
                    </Button>
                  )}
                </div>
              </div>
            )}
            {playable && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border p-3">
                <Button
                  variant="outline"
                  size="icon"
                  className="size-11"
                  aria-label={muted ? "Activar audio local" : "Silenciar audio local"}
                  onClick={() => setMuted((v) => !v)}
                >
                  {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
                </Button>
                <label className="min-w-0 flex-1 text-sm">
                  Volumen local
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    aria-label="Volumen local"
                    value={volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    className="block w-full accent-primary"
                  />
                </label>
                {!individual && room && ready && (
                  <Button variant="outline" className="min-h-11" onClick={() => void syncLocal()}>
                    <RefreshCw className="size-4" />
                    Sincronizar aquí
                  </Button>
                )}
                <p className="w-full text-xs text-muted-foreground">
                  Volumen, carga y sincronización local solo afectan este dispositivo. No indican si
                  tu pareja está reproduciendo.
                </p>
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
                    sourceEpoch.invalidate();
                    sourceOperation.current?.abort();
                    setSource(null);
                    setReady(false);
                    setBuffering(false);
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
