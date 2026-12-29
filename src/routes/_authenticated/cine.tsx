import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Clapperboard, Heart, Play, Plus, Search, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useRealtime } from "@/hooks/use-realtime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CinemaPlayer } from "@/components/cinema-player";
import {
  cinemaWatchId,
  cinemaCandidates,
  boundedCinemaRead,
  cinemaFreshLease,
  sameCinemaScope,
  type CinemaScope,
} from "@/lib/cinema-night";
import {
  runCinema,
  useCinemaScope,
  uploadCinemaSource,
  readCinemaScope,
} from "@/lib/cinema-session";
import {
  availableLanguages,
  CINEMA_MAX_BYTES,
  detectVideo,
  directCinemaUrl,
  type CinemaMovie,
} from "@/lib/cinema";

export const Route = createFileRoute("/_authenticated/cine")({
  head: () => ({
    meta: [
      { title: "Cine juntos — Nuestro Espacio" },
      {
        name: "description",
        content: "Una sala de cine privada para sus propios videos autorizados.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>) => {
    const watch = cinemaWatchId(search["watch"]);
    return watch ? { watch } : {};
  },
  component: CinemaPage,
});
function CinemaPage() {
  const { user, loading } = useAuth(),
    uid = user?.id ?? "";
  useRealtime("couple_members", "cinema_movies");
  const membership = useCinemaScope(uid);
  const { watch } = Route.useSearch();
  // Only a movie UUID for local reconnect, never source/title/private bytes.
  const [selection, setSelection] = useState<{
    actor: string;
    signature: string;
    session: number;
    id: string;
  } | null>(null);
  const scope = membership.data;
  const initialSelection =
    selection &&
    scope &&
    selection.actor === uid &&
    selection.signature === scope.signature &&
    selection.session === membership.sessionEpoch
      ? selection.id
      : null;
  useEffect(() => {
    if (
      selection &&
      (!uid ||
        selection.actor !== uid ||
        selection.session !== membership.sessionEpoch ||
        (membership.verified && scope && selection.signature !== scope.signature))
    )
      setSelection(null);
  }, [uid, membership.sessionEpoch, membership.verified, scope, selection]);
  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      <header className="feature-header surface warm-gradient space-y-4 p-5 sm:p-9">
        <span className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
          <Clapperboard className="size-4" aria-hidden="true" /> Una noche para los dos
        </span>
        <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-5xl">
          Cine juntos
        </h1>
        <p className="max-w-xl text-sm text-muted-foreground sm:text-base">
          Su biblioteca privada, con películas y videos autorizados. Compartir los controles no
          transmite el archivo desde el dispositivo de la otra persona.
        </p>
        <Button asChild variant="outline">
          <Link to="/pelis">Ideas para ver</Link>
        </Button>
      </header>
      {membership.isError || !membership.online ? (
        <section className="surface space-y-3 p-5">
          <p role="alert">No se pudo comprobar su vínculo. La biblioteca se mantiene cerrada.</p>
          <Button onClick={() => void membership.refetch()}>Reintentar</Button>
        </section>
      ) : loading || !uid || !membership.verified || !membership.data ? (
        <p role="status" className="surface p-5">
          Preparando su cine…
        </p>
      ) : (
        <CinemaLibrary
          key={JSON.stringify([uid, membership.generation, membership.data.signature])}
          scope={membership.data}
          watchId={watch ?? null}
          initialSelection={initialSelection}
          remember={(id) =>
            setSelection(
              id
                ? {
                    actor: uid,
                    signature: membership.data!.signature,
                    session: membership.sessionEpoch,
                    id,
                  }
                : null,
            )
          }
        />
      )}
    </div>
  );
}
function CinemaLibrary({
  scope,
  watchId,
  initialSelection,
  remember,
}: {
  scope: CinemaScope;
  watchId: string | null;
  initialSelection: string | null;
  remember: (id: string | null) => void;
}) {
  const { actor: uid, cid, partner } = scope;
  const operation = useRef<AbortController | null>(null);
  const qc = useQueryClient();
  const key = useMemo(
    () => ["cinema_movies", uid, scope.signature] as const,
    [uid, scope.signature],
  );
  const [selected, setSelectedState] = useState<string | null>(initialSelection);
  const setSelected = (id: string | null) => {
    setSelectedState(id);
    remember(id);
  };
  const [adding, setAdding] = useState(false);
  /* source form */
  const [title, setTitle] = useState(""),
    [es, setEs] = useState(""),
    [en, setEn] = useState("");
  const [file, setFile] = useState<File | null>(null),
    [consent, setConsent] = useState(false);
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all"),
    [busy, setBusy] = useState(false),
    [page, setPage] = useState(0);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const lock = useRef(false),
    alive = useRef(true),
    fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      operation.current?.abort();
    };
  }, []);
  const library = useQuery({
    queryKey: [...key, page, search, filter],
    refetchOnMount: "always",
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
    refetchInterval: 5000,
    retry: 0,
    gcTime: 0,
    staleTime: 0,
    queryFn: ({ signal }) =>
      runCinema(
        scope,
        async (bearer, requestSignal) => {
          let q = supabase
            .from("cinema_movies")
            .select("id,user_id,title,source_es,source_en,file_path,is_favorite,watched,created_at")
            .in("user_id", partner ? [uid, partner] : [uid]);
          if (search.trim()) q = q.ilike("title", `%${search.trim().replace(/[%_\\]/g, "\\$&")}%`);
          if (filter === "favorite") q = q.eq("is_favorite", true);
          if (filter === "pending" || filter === "watched")
            q = q.eq("watched", filter === "watched");
          const { data, error } = await q
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(page * 30, page * 30 + 30)
            .setHeader("Authorization", bearer)
            .abortSignal(requestSignal);
          if (error) throw error;
          return (data ?? []).filter((row) => scope.owners.includes(row.user_id)) as CinemaMovie[];
        },
        signal,
      ),
  });
  const chosenKey = [...key, "selected", selected];
  const chosen = useQuery({
    queryKey: chosenKey,
    enabled: !!selected,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: 5000,
    retry: 0,
    gcTime: 0,
    queryFn: ({ signal }) =>
      boundedCinemaRead(signal, (boundedSignal) =>
        runCinema(
          scope,
          async (bearer, requestSignal) => {
            const { data, error } = await supabase
              .from("cinema_movies")
              .select("*")
              .eq("id", selected!)
              .in("user_id", partner ? [uid, partner] : [uid])
              .setHeader("Authorization", bearer)
              .abortSignal(requestSignal)
              .maybeSingle();
            if (error) throw error;
            return data && data.id === selected && scope.owners.includes(data.user_id)
              ? (data as CinemaMovie)
              : null;
          },
          boundedSignal,
        ),
      ),
  });
  const chosenLease = useRef({ key: "", updated: 0, at: null as number | null });
  const [, chosenTick] = useState(0);
  const chosenKeyId = JSON.stringify(chosenKey);
  if (chosenLease.current.key !== chosenKeyId)
    chosenLease.current = { key: chosenKeyId, updated: 0, at: null };
  if (
    chosen.isSuccess &&
    chosen.dataUpdatedAt &&
    chosenLease.current.updated !== chosen.dataUpdatedAt
  )
    chosenLease.current = {
      key: chosenKeyId,
      updated: chosen.dataUpdatedAt,
      at: performance.now(),
    };
  useEffect(() => {
    const off = qc.getQueryCache().subscribe((e) => {
      if (
        e.type === "updated" &&
        e.action.type === "invalidate" &&
        JSON.stringify(e.query.queryKey) === chosenKeyId
      )
        chosenTick((n) => n + 1);
    });
    return off;
  }, [qc, chosenKeyId]);
  useEffect(() => {
    if (chosenLease.current.at === null) return;
    const timer = setTimeout(
      () => chosenTick((n) => n + 1),
      Math.max(0, 10000 - (performance.now() - chosenLease.current.at)) + 1,
    );
    return () => clearTimeout(timer);
  }, [chosenKeyId, chosen.dataUpdatedAt]);
  const chosenVerified = cinemaFreshLease(
    {
      verified: chosen.isSuccess && chosen.isFetchedAfterMount && !chosen.isPaused,
      invalidated: !!qc.getQueryState(chosenKey)?.isInvalidated,
      observedAt: chosenLease.current.at,
    },
    performance.now(),
  );
  const ideas = useQuery({
    queryKey: [...key, "watch-idea", watchId],
    enabled: !!watchId,
    gcTime: 0,
    retry: 0,
    refetchOnMount: "always",
    refetchInterval: 5000,
    queryFn: ({ signal }) =>
      runCinema(
        scope,
        async (bearer, requestSignal) => {
          const { data: idea, error } = await supabase
            .from("watchlist")
            .select("id,user_id,title")
            .eq("id", watchId!)
            .in("user_id", scope.owners)
            .setHeader("Authorization", bearer)
            .abortSignal(requestSignal)
            .maybeSingle();
          if (error) throw error;
          if (!idea || idea.id !== watchId || !scope.owners.includes(idea.user_id)) return null;
          const {
            data,
            count,
            error: movieError,
          } = await supabase
            .from("cinema_movies")
            .select(
              "id,user_id,title,source_es,source_en,file_path,is_favorite,watched,created_at",
              { count: "exact" },
            )
            .in("user_id", scope.owners)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(61)
            .setHeader("Authorization", bearer)
            .abortSignal(requestSignal);
          if (movieError) throw movieError;
          return {
            title: idea.title,
            ...cinemaCandidates(idea.title, (data ?? []) as CinemaMovie[], scope.owners, count),
          };
        },
        signal,
      ),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  async function save(event: FormEvent) {
    event.preventDefault();
    if (lock.current || !consent) return;
    lock.current = true;
    setBusy(true);
    const ctrl = new AbortController();
    operation.current = ctrl;
    let path: string | null = null;
    const movieId = crypto.randomUUID();
    let insertAttempted = false;
    try {
      const safeTitle = (title.trim() || file?.name.replace(/\.[^.]+$/, "") || "").slice(0, 160);
      if (!safeTitle) throw Error("Escribe un título.");
      const source_es = es.trim() ? directCinemaUrl(es) : null,
        source_en = en.trim() ? directCinemaUrl(en) : null;
      if (!file && !source_es && !source_en) throw Error("Añade al menos una fuente autorizada.");
      await runCinema(
        scope,
        async (bearer, requestSignal) => {
          if (file) {
            if (!file.size || file.size > CINEMA_MAX_BYTES)
              throw Error("El video debe pesar hasta 50 MB.");
            const mime = detectVideo(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
            if (!mime) throw Error("El contenido no es un video compatible.");
            if (!alive.current) throw Error("Vista cerrada");
            path = `${uid}/${crypto.randomUUID()}.${mime.split("/")[1]}`;
            await uploadCinemaSource(uid, path, file, mime, bearer, requestSignal);
          }
          if (
            !alive.current ||
            requestSignal.aborted ||
            !sameCinemaScope(scope, await readCinemaScope(uid, bearer, requestSignal))
          )
            throw Error("Espacio sin verificar.");
          insertAttempted = true;
          const { error } = await supabase
            .from("cinema_movies")
            .insert({
              id: movieId,
              user_id: uid,
              title: safeTitle,
              source_es,
              source_en,
              file_path: path,
            })
            .setHeader("Authorization", bearer)
            .abortSignal(requestSignal);
          if (error) throw error;
        },
        ctrl.signal,
      );
      if (alive.current && !ctrl.signal.aborted) {
        setAdding(false);
        setTitle("");
        setEs("");
        setEn("");
        setFile(null);
        setConsent(false);
        setPage(0);
        void refresh();
        toast.success("Película añadida");
      }
    } catch (error) {
      // An interrupted insert's response is not proof of failure. Never remove
      // a file after an ambiguous response, because a late insert could
      // reference it. A fresh owner read can confirm the committed entry.
      if (ctrl.signal.aborted || !alive.current) return;
      if (insertAttempted) {
        try {
          const { data, error: checkError } = await runCinema(
            scope,
            async (bearer, requestSignal) =>
              await supabase
                .from("cinema_movies")
                .select("id")
                .eq("id", movieId)
                .eq("user_id", uid)
                .setHeader("Authorization", bearer)
                .abortSignal(requestSignal)
                .maybeSingle(),
            ctrl.signal,
          );
          if (!checkError && data) {
            if (alive.current) {
              setAdding(false);
              setTitle("");
              setEs("");
              setEn("");
              setFile(null);
              setConsent(false);
              setPage(0);
              void refresh();
              toast.success("Película añadida");
            }
            return;
          }
          // Absence could race a still-running request after a disconnect;
          // retain private staged file rather than make a valid entry unusable.
        } catch {
          /* unknown outcome: retain private staged file */
        }
        if (alive.current)
          toast.error(
            "No se confirmó el guardado. Revisa tu biblioteca antes de volver a añadirlo.",
          );
      } else if (alive.current) {
        // A failed upload response is not proof that its object was newly
        // created. Never delete by path as compensation (collision, retry or
        // a legacy reference may predate this attempt).
        const message = error instanceof Error ? error.message : "No se pudo añadir la película.";
        toast.error(
          path
            ? message + " Si el archivo llegó a subirse, se conserva privado para revisión."
            : message,
        );
      }
    } finally {
      lock.current = false;
      if (operation.current === ctrl) operation.current = null;
      if (alive.current) setBusy(false);
    }
  }
  async function change(movie: CinemaMovie, updates: { watched?: boolean; is_favorite?: boolean }) {
    if (lock.current || movie.user_id !== uid) return;
    lock.current = true;
    setBusy(true);
    const ctrl = new AbortController();
    operation.current = ctrl;
    try {
      const { data, error } = await runCinema(
        scope,
        async (bearer, requestSignal) =>
          await supabase
            .from("cinema_movies")
            .update(updates)
            .eq("id", movie.id)
            .eq("user_id", uid)
            .select("id")
            .setHeader("Authorization", bearer)
            .abortSignal(requestSignal)
            .maybeSingle(),
        ctrl.signal,
      );
      if (!alive.current || ctrl.signal.aborted) return;
      if (error || !data) throw Error("No se guardó el cambio.");
      void refresh();
    } catch {
      if (alive.current && !ctrl.signal.aborted) toast.error("No se guardó el cambio.");
    } finally {
      lock.current = false;
      if (operation.current === ctrl) operation.current = null;
      if (alive.current) setBusy(false);
    }
  }
  async function remove(movie: CinemaMovie) {
    if (lock.current || movie.user_id !== uid || deleteId !== movie.id) return;
    lock.current = true;
    setBusy(true);
    const ctrl = new AbortController();
    operation.current = ctrl;
    try {
      const { data, error } = await runCinema(
        scope,
        async (bearer, requestSignal) =>
          await supabase
            .from("cinema_movies")
            .delete()
            .eq("id", movie.id)
            .eq("user_id", uid)
            .select("id")
            .setHeader("Authorization", bearer)
            .abortSignal(requestSignal)
            .maybeSingle(),
        ctrl.signal,
      );
      if (!alive.current || ctrl.signal.aborted) return;
      if (error || !data) throw Error("No se pudo eliminar.");
      // Removing a library row is distinct from deleting media bytes. A
      // historical or concurrent row may reference the same object. Retain
      // private objects until a verified maintenance process can identify
      // unreferenced files; a client snapshot cannot establish that.
      if (selected === movie.id) setSelected(null);
      setDeleteId(null);
      void refresh();
      toast.success(
        movie.file_path
          ? "Entrada eliminada. El archivo permanece privado hasta revisar sus referencias."
          : "Entrada eliminada",
      );
    } catch {
      if (alive.current && !ctrl.signal.aborted) toast.error("No se pudo eliminar.");
    } finally {
      lock.current = false;
      if (operation.current === ctrl) operation.current = null;
      if (alive.current) setBusy(false);
    }
  }
  const movies = (library.data ?? []).slice(0, 30);
  return (
    <>
      {!partner && (
        <p className="surface p-4 text-sm text-muted-foreground">
          Puedes ver tus videos individualmente. Vincula a tu pareja para compartir una sala
          privada.
        </p>
      )}
      {watchId && (
        <section className="surface space-y-3 p-4 sm:p-6" aria-label="Idea de la lista">
          <p className="text-xs uppercase tracking-wider text-primary">De su lista por ver</p>
          {!ideas.isFetchedAfterMount && !ideas.isError ? (
            <p role="status">Comprobando idea privada…</p>
          ) : ideas.isError || ideas.isPaused ? (
            <p role="alert">
              No se pudo comprobar la idea.{" "}
              <Button variant="outline" onClick={() => void ideas.refetch()}>
                Reintentar
              </Button>
            </p>
          ) : !ideas.data ? (
            <p>La idea no está disponible en este espacio.</p>
          ) : (
            <>
              <h2 className="font-display text-xl break-words">{ideas.data.title}</h2>
              <p className="text-sm text-muted-foreground">
                Una idea no es un archivo. Elige un video autorizado de su propia biblioteca; no
                conectamos la plataforma anotada ni marcamos la idea como vista.
              </p>
              {ideas.data.partial && (
                <p role="status" className="text-xs">
                  Muestra limitada a 60 videos. Puede haber más coincidencias en la biblioteca.
                </p>
              )}
              {ideas.data.matches.length ? (
                <ul className="space-y-2">
                  {ideas.data.matches.map((movie) => (
                    <li
                      key={movie.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"
                    >
                      <span className="min-w-0 break-words">
                        {movie.title} · {movie.user_id === uid ? "Tu video" : "Compartido"} ·{" "}
                        {availableLanguages(movie).join(" / ")}
                      </span>
                      <Button
                        variant="outline"
                        onClick={() => setSelected(movie.id)}
                        className="min-h-11"
                      >
                        Abrir este video
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>
                  No encontramos una coincidencia compatible en esta muestra. Busca manualmente o
                  añade un archivo autorizado.
                </p>
              )}
            </>
          )}
          <Button asChild variant="ghost">
            <Link to="/pelis">Volver a ideas</Link>
          </Button>
        </section>
      )}
      {selected && (
        <section className="surface space-y-3 p-4 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-xl">Su sala</h2>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSelected(null)}
              aria-label="Cerrar sala"
            >
              <X className="size-5" />
            </Button>
          </div>
          {chosen.isError || chosen.isPaused ? (
            <p role="alert">No se pudo verificar el acceso a esta película.</p>
          ) : !chosenVerified ? (
            <div role="status" className="space-y-2">
              <p>Comprobando el acceso a esta película…</p>
              <Button
                variant="outline"
                onClick={() => void chosen.refetch()}
                disabled={chosen.isFetching}
              >
                Reintentar
              </Button>
            </div>
          ) : !chosen.data ? (
            <p role="status">La película ya no está disponible.</p>
          ) : (
            <CinemaPlayer
              key={JSON.stringify([chosen.data.id, scope.signature])}
              scope={scope}
              movie={chosen.data}
              uid={uid}
              cid={cid}
              partner={partner}
            />
          )}
          <Button asChild variant="outline">
            <Link to="/mensajes">Conversar con tu pareja</Link>
          </Button>
        </section>
      )}
      <section className="surface space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl">Nuestra biblioteca</h2>
            <p className="text-sm text-muted-foreground">
              Videos propios o con permiso, sin catálogo de estrenos.
            </p>
          </div>
          <Button onClick={() => setAdding(!adding)}>
            <Plus className="size-4" /> Añadir película
          </Button>
        </div>
        {adding && (
          <form
            onSubmit={save}
            className="grid min-w-0 gap-4 rounded-2xl border border-border bg-background/60 p-4 sm:grid-cols-2"
          >
            <label className="space-y-2 text-sm sm:col-span-2">
              <span>Título</span>
              <Input
                aria-label="Título"
                value={title}
                maxLength={160}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className="space-y-2 text-sm min-w-0">
              <span>Video en español</span>
              <Input
                type="url"
                aria-label="Video en español"
                value={es}
                onChange={(e) => setEs(e.target.value)}
                placeholder="https://…/video.mp4"
              />
            </label>
            <label className="space-y-2 text-sm min-w-0">
              <span>Video en inglés</span>
              <Input
                type="url"
                aria-label="Video en inglés"
                value={en}
                onChange={(e) => setEn(e.target.value)}
                placeholder="https://…/video.webm"
              />
            </label>
            <div className="space-y-2 sm:col-span-2">
              <input
                ref={fileInput}
                aria-label="Archivo de video"
                type="file"
                accept="video/mp4,video/webm,video/ogg,.mp4,.webm,.ogg"
                className="sr-only"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <Button type="button" variant="outline" onClick={() => fileInput.current?.click()}>
                <Upload className="size-4" /> Elegir video · 50 MB
              </Button>
              {file && (
                <p className="break-all text-sm">
                  {file.name} ({(file.size / 1048576).toFixed(1)} MB)
                </p>
              )}
            </div>
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                className="mt-1 size-5 shrink-0 accent-primary"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                Confirmo que tengo derecho a compartir estos archivos o enlaces con mi pareja y sus
                derechos de audio y video lo permiten.
              </span>
            </label>
            <p className="text-xs text-muted-foreground sm:col-span-2">
              Cada idioma requiere su propio archivo o enlace. La app no traduce ni elude
              restricciones de plataformas.
            </p>
            <Button type="submit" disabled={busy || !consent} className="sm:col-span-2">
              {busy ? "Guardando…" : "Guardar película"}
            </Button>
          </form>
        )}
        <div className="flex flex-wrap gap-3">
          <div className="relative min-w-0 grow">
            <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
            <Input
              className="pl-9"
              aria-label="Buscar película"
              value={search}
              placeholder="Buscar película…"
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
            />
          </div>
          <select
            aria-label="Filtrar películas"
            className="min-h-10 max-w-full rounded-xl border border-border bg-background px-3 text-sm"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(0);
            }}
          >
            <option value="all">Todas</option>
            <option value="favorite">Favoritas</option>
            <option value="pending">Por ver</option>
            <option value="watched">Vistas</option>
          </select>
        </div>
      </section>
      {library.isError || library.isPaused ? (
        <section className="surface p-5">
          <p role="alert">No se pudo cargar la biblioteca.</p>
          <Button variant="outline" onClick={() => void library.refetch()}>
            Reintentar
          </Button>
        </section>
      ) : !library.isFetchedAfterMount ? (
        <p role="status" className="surface p-5">
          Cargando películas…
        </p>
      ) : movies.length === 0 ? (
        <section className="surface p-7 text-center">
          <Clapperboard className="mx-auto mb-4 size-10 text-primary" />
          <p>
            {search || filter !== "all"
              ? "No hay películas para estos filtros."
              : "Aún no han añadido su primera película."}
          </p>
        </section>
      ) : (
        <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {movies.map((movie) => (
            <article key={movie.id} className="surface min-w-0 space-y-3 p-4 sm:p-5">
              <div className="flex aspect-video items-center justify-center rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/20 via-background to-accent/30">
                <Clapperboard className="size-9 text-primary" aria-hidden="true" />
              </div>
              <h3 className="break-words font-display text-xl">{movie.title}</h3>
              <p className="break-words text-xs text-muted-foreground">
                {movie.watched ? "Vista" : "Por ver"} ·{" "}
                {availableLanguages(movie)
                  .map((x) => (x === "es" ? "Español" : x === "en" ? "English" : "Archivo"))
                  .join(" · ") || "Fuente no compatible"}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={!availableLanguages(movie).length}
                  onClick={() => setSelected(movie.id)}
                >
                  <Play className="size-4" />
                  {partner ? "Ver juntos" : "Ver video"}
                </Button>
                {movie.user_id === uid && (
                  <>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={movie.is_favorite ? "Quitar favorita" : "Marcar favorita"}
                      aria-pressed={movie.is_favorite}
                      disabled={busy}
                      onClick={() => void change(movie, { is_favorite: !movie.is_favorite })}
                    >
                      <Heart
                        className={
                          movie.is_favorite ? "size-5 fill-primary text-primary" : "size-5"
                        }
                      />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void change(movie, { watched: !movie.watched })}
                    >
                      {movie.watched ? "Por ver" : "Marcar vista"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={busy}
                      aria-label="Eliminar película"
                      onClick={() => setDeleteId(movie.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </>
                )}
              </div>
              {deleteId === movie.id && (
                <div className="rounded-xl border border-destructive/25 p-3 text-sm space-y-2">
                  <p>
                    ¿Eliminar esta entrada y su sala privada? Si tiene un archivo, se conserva
                    privado hasta comprobar que no tenga otras referencias.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={busy}
                      onClick={() => void remove(movie)}
                    >
                      Eliminar
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setDeleteId(null)}>
                      Cancelar
                    </Button>
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {page > 0 || (library.data?.length ?? 0) > 30 ? (
        <nav aria-label="Páginas de películas" className="flex flex-wrap justify-center gap-3">
          <Button disabled={!page} variant="outline" onClick={() => setPage((p) => p - 1)}>
            Anterior
          </Button>
          <span className="self-center text-sm">Página {page + 1}</span>
          <Button
            disabled={(library.data?.length ?? 0) <= 30}
            variant="outline"
            onClick={() => setPage((p) => p + 1)}
          >
            Siguiente
          </Button>
        </nav>
      ) : null}
    </>
  );
}
