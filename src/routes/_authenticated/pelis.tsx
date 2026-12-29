import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Clapperboard, Dices, Plus, Star, Trash2, Pencil, Search, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useRealtime } from "@/hooks/use-realtime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { normalizeSearch } from "@/lib/lumen";
import { useCinemaScope, runCinema } from "@/lib/cinema-session";
import type { CinemaScope } from "@/lib/cinema-night";

export const Route = createFileRoute("/_authenticated/pelis")({
  head: () => ({
    meta: [
      { title: "Noche de pelis — Nuestro Espacio" },
      { name: "description", content: "Las películas y series que queremos ver juntos." },
      { property: "og:title", content: "Noche de pelis — Nuestro Espacio" },
      {
        property: "og:description",
        content: "Lista compartida de películas y series de la pareja.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PelisPage,
});

const KINDS = [
  { value: "pelicula", label: "Película" },
  { value: "serie", label: "Serie" },
  { value: "anime", label: "Anime" },
  { value: "documental", label: "Documental" },
];

type Item = {
  id: string;
  user_id: string;
  title: string;
  kind: string;
  platform: string | null;
  watched: boolean;
  rating: number | null;
};

function PelisPage() {
  const { user } = useAuth();
  const membership = useCinemaScope(user?.id ?? "");
  useRealtime("couple_members", "watchlist");
  if (!membership.verified || !membership.data)
    return (
      <div className="space-y-4">
        <header className="feature-header">
          <p className="text-xs uppercase text-primary">Vida juntos</p>
          <h1 className="font-display text-3xl font-semibold">Noche de pelis</h1>
        </header>
        <section className="surface p-5 space-y-3" role={membership.isError ? "alert" : "status"}>
          {!membership.online
            ? "Necesitas conexión para consultar la lista privada."
            : membership.isError
              ? "No se pudo comprobar su vínculo."
              : "Verificando su espacio…"}
          {membership.online && membership.isError && (
            <Button onClick={() => void membership.refetch()}>Reintentar</Button>
          )}
        </section>
      </div>
    );
  return (
    <ScopedPelis
      key={membership.generation + ":" + membership.data.signature}
      scope={membership.data}
    />
  );
}
function ScopedPelis({ scope }: { scope: CinemaScope }) {
  const user = { id: scope.actor };
  const operation = useRef<AbortController | null>(null),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      operation.current?.abort();
    };
  }, []);
  const qc = useQueryClient();
  useRealtime("watchlist");
  const [title, setTitle] = useState("");
  const [platform, setPlatform] = useState("");
  const [kind, setKind] = useState("pelicula");
  const [tab, setTab] = useState<"pendientes" | "vistas">("pendientes");
  const [pickId, setPickId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);
  const guard = useRef(false);
  const [query, setQuery] = useState("");
  const hash = useRouterState({ select: (s) => s.location.hash });

  const {
    data: items = [],
    isPending,
    isFetchedAfterMount,
    isPaused,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["watchlist", "night", scope.actor, scope.signature],
    enabled: !!user,
    gcTime: 0,
    retry: 0,
    refetchOnMount: "always",
    queryFn: ({ signal }) =>
      runCinema(
        scope,
        async (bearer, requestSignal) => {
          const { data, error } = await supabase
            .from("watchlist")
            .select("id,user_id,title,kind,platform,watched,rating")
            .in("user_id", scope.owners)
            .order("created_at", { ascending: false })
            .setHeader("Authorization", bearer)
            .abortSignal(requestSignal);
          if (error) throw error;
          return (data ?? []).filter((item) => scope.owners.includes(item.user_id)) as Item[];
        },
        signal,
      ),
  });
  const pick = items.find((item) => item.id === pickId) ?? null;
  const refresh = () => qc.invalidateQueries({ queryKey: ["watchlist"] });
  const list = useMemo(
    () =>
      items.filter(
        (i) =>
          (tab === "vistas" ? i.watched : !i.watched) &&
          normalizeSearch(i.title + " " + (i.platform ?? "")).includes(normalizeSearch(query)),
      ),
    [items, tab, query],
  );
  useEffect(() => {
    if (hash) {
      const id = hash.replace(/^#/, "");
      const found = items.find((x) => x.id === id);
      if (found) {
        setTab(found.watched ? "vistas" : "pendientes");
        setQuery("");
      }
    }
  }, [hash, items]);
  async function action(fn: (bearer: string, signal: AbortSignal) => Promise<(() => void) | void>) {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    const ctrl = new AbortController();
    operation.current = ctrl;
    try {
      const commitUi = await runCinema(scope, fn, ctrl.signal);
      if (alive.current && !ctrl.signal.aborted) {
        commitUi?.();
        await refresh();
      }
    } catch (e) {
      if (alive.current && !ctrl.signal.aborted)
        toast.error(e instanceof Error ? e.message : "No se pudo guardar el cambio");
    } finally {
      guard.current = false;
      if (operation.current === ctrl) operation.current = null;
      if (alive.current) setBusy(false);
    }
  }
  function clear() {
    setTitle("");
    setPlatform("");
    setKind("pelicula");
    setEditing(null);
  }
  function edit(i: Item) {
    setEditing(i);
    setTitle(i.title);
    setPlatform(i.platform || "");
    setKind(i.kind);
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  async function add() {
    if (!title.trim() || !user) return;
    const payload = {
      title: title.trim().slice(0, 140),
      kind,
      platform: platform.trim().slice(0, 100) || null,
    };
    await action(async (bearer, signal) => {
      if (editing) {
        const { data, error } = await supabase
          .from("watchlist")
          .update(payload)
          .eq("id", editing.id)
          .eq("user_id", user.id)
          .select("id")
          .setHeader("Authorization", bearer)
          .abortSignal(signal)
          .maybeSingle();
        if (error || !data) throw Error("No se pudo editar");
        return () => {
          toast.success("Título actualizado");
          clear();
        };
      } else {
        const { error } = await supabase
          .from("watchlist")
          .insert({ user_id: user.id, ...payload })
          .setHeader("Authorization", bearer)
          .abortSignal(signal);
        if (error) throw Error("No se pudo guardar");
        return () => {
          toast.success("Agregado a la lista");
          clear();
        };
      }
    });
  }
  async function patch(id: string, v: Partial<Item>) {
    await action(async (bearer, signal) => {
      const { data, error } = await supabase
        .from("watchlist")
        .update(v)
        .eq("id", id)
        .in("user_id", scope.owners)
        .select("id")
        .setHeader("Authorization", bearer)
        .abortSignal(signal)
        .maybeSingle();
      if (error || !data) throw Error("No se pudo actualizar");
    });
  }
  async function remove(id: string) {
    if (!user) return;
    await action(async (bearer, signal) => {
      const { data, error } = await supabase
        .from("watchlist")
        .delete()
        .eq("id", id)
        .eq("user_id", user.id)
        .select("id")
        .setHeader("Authorization", bearer)
        .abortSignal(signal)
        .maybeSingle();
      if (error || !data) throw Error("No se pudo borrar");
      return () => {
        if (pickId === id) setPickId(null);
        toast.success("Título retirado");
      };
    });
  }
  function choose() {
    if (!isFetchedAfterMount || isError || isPaused) return;
    const pending = items.filter((i) => !i.watched);
    if (!pending.length) {
      toast("Agreguen algo a la lista primero");
      return;
    }
    setPickId(pending[Math.floor(Math.random() * pending.length)]!.id);
  }

  return (
    <div className="space-y-6">
      <header className="feature-header flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-primary">Vida juntos</p>
          <h1 className="font-display text-3xl font-semibold">Noche de pelis</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Lo que queremos ver abrazados en el sofá.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={choose}
            disabled={!isFetchedAfterMount || isError || isPaused}
          >
            <Dices className="size-4" /> Elegir por nosotros
          </Button>
          <Button asChild>
            <Link to="/cine">
              <Clapperboard className="size-4" /> Cine juntos
            </Link>
          </Button>
        </div>
      </header>

      {pick &&
        !isError &&
        !isPaused &&
        isFetchedAfterMount &&
        items.some((item) => item.id === pick.id) && (
          <div className="surface warm-gradient animate-fade-up p-5 text-center">
            <p className="text-xs uppercase tracking-[0.2em] text-primary">Esta noche vemos</p>
            <p className="mt-2 font-display text-2xl font-semibold">{pick.title}</p>
            {pick.platform && <p className="text-sm text-muted-foreground">en {pick.platform}</p>}
            <Button asChild variant="outline" className="mt-3 min-h-11">
              <Link to="/cine" search={{ watch: pick.id }}>
                Buscar en Cine
              </Link>
            </Button>
          </div>
        )}

      <form
        className="surface flex flex-wrap gap-2 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        {editing && <p className="w-full text-sm font-semibold">Editar título</p>}
        <Input
          className="w-full min-w-0 sm:min-w-48 sm:flex-1"
          aria-label="Título"
          maxLength={140}
          placeholder="Título"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Input
          className="w-full sm:w-40"
          aria-label="Plataforma"
          maxLength={100}
          placeholder="¿Dónde? (Netflix…)"
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
        />
        <select
          aria-label="Tipo de contenido"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          className="min-h-11 max-w-full rounded-xl border border-input bg-background px-3 text-sm"
        >
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
        <Button type="submit" disabled={!title.trim() || busy}>
          <Plus className="size-4" />
          {editing ? "Guardar cambios" : "Agregar"}
        </Button>
        {editing && (
          <Button type="button" variant="outline" onClick={clear} disabled={busy}>
            Cancelar
          </Button>
        )}
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="max-w-xs"
          aria-label="Buscar película o serie"
          placeholder="Buscar por título o plataforma"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {(["pendientes", "vistas"] as const).map((t) => (
          <Button
            key={t}
            size="sm"
            variant={tab === t ? "default" : "outline"}
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
          >
            {t === "pendientes"
              ? `Por ver (${items.filter((i) => !i.watched).length})`
              : `Vistas (${items.filter((i) => i.watched).length})`}
          </Button>
        ))}
      </div>

      {isPending || (!isFetchedAfterMount && !isError) ? (
        <p role="status" className="surface p-6">
          Cargando lista…
        </p>
      ) : isError || isPaused ? (
        <div role="alert" className="surface p-5">
          No se pudo cargar la lista.{" "}
          <Button variant="outline" onClick={() => refetch()}>
            Reintentar
          </Button>
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border p-10 text-center text-muted-foreground">
          <Clapperboard className="mx-auto mb-3 size-8 text-primary" />
          {query
            ? "No hay coincidencias con esta búsqueda."
            : tab === "pendientes"
              ? "Agreguen la primera peli para su próxima noche juntos."
              : "Aún no han marcado ninguna como vista."}
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {list.map((i) => (
            <li
              key={i.id}
              id={i.id}
              className="movie-row surface flex flex-wrap items-center gap-3 p-4"
            >
              <Clapperboard className="size-5 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium">{i.title}</p>
                <p className="text-xs text-muted-foreground">
                  {KINDS.find((k) => k.value === i.kind)?.label}
                  {i.platform ? ` · ${i.platform}` : ""}
                </p>
                {i.watched && (
                  <div className="mt-1 flex gap-0.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        aria-label={`${n} estrellas`}
                        aria-pressed={i.rating === n}
                        disabled={busy}
                        onClick={() => patch(i.id, { rating: n })}
                      >
                        <Star
                          className={cn(
                            "size-4",
                            (i.rating ?? 0) >= n ? "fill-gold text-gold" : "text-muted-foreground",
                          )}
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <Button asChild variant="outline" size="sm" className="min-h-11">
                <Link to="/cine" search={{ watch: i.id }}>
                  Buscar en Cine
                </Link>
              </Button>
              <Button
                size="sm"
                variant={i.watched ? "outline" : "default"}
                disabled={busy}
                onClick={() => patch(i.id, { watched: !i.watched })}
              >
                <Check className="size-4" /> {i.watched ? "Por ver" : "La vimos"}
              </Button>
              {i.user_id === user?.id && (
                <>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Editar título"
                    disabled={busy}
                    onClick={() => edit(i)}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Borrar"
                    disabled={busy}
                    onClick={() => remove(i.id)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
