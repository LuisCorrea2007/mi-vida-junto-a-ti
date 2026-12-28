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
  const qc = useQueryClient();
  useRealtime("watchlist");
  const [title, setTitle] = useState("");
  const [platform, setPlatform] = useState("");
  const [kind, setKind] = useState("pelicula");
  const [tab, setTab] = useState<"pendientes" | "vistas">("pendientes");
  const [pick, setPick] = useState<Item | null>(null);
  const [editing, setEditing] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);
  const guard = useRef(false);
  const [query, setQuery] = useState("");
  const hash = useRouterState({ select: (s) => s.location.hash });

  const {
    data: items = [],
    isPending,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["watchlist"],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("watchlist")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Item[];
    },
  });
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
  async function action(fn: () => Promise<void>) {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    try {
      await fn();
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar el cambio");
    } finally {
      guard.current = false;
      setBusy(false);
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
    await action(async () => {
      if (editing) {
        const { data, error } = await supabase
          .from("watchlist")
          .update(payload)
          .eq("id", editing.id)
          .eq("user_id", user.id)
          .select("id")
          .maybeSingle();
        if (error || !data) throw Error("No se pudo editar");
        toast.success("Título actualizado");
      } else {
        const { error } = await supabase.from("watchlist").insert({ user_id: user.id, ...payload });
        if (error) throw Error("No se pudo guardar");
        toast.success("Agregado a la lista");
      }
      clear();
    });
  }
  async function patch(id: string, v: Partial<Item>) {
    await action(async () => {
      const { data, error } = await supabase
        .from("watchlist")
        .update(v)
        .eq("id", id)
        .select("id")
        .maybeSingle();
      if (error || !data) throw Error("No se pudo actualizar");
    });
  }
  async function remove(id: string) {
    if (!user) return;
    await action(async () => {
      const { data, error } = await supabase
        .from("watchlist")
        .delete()
        .eq("id", id)
        .eq("user_id", user.id)
        .select("id")
        .maybeSingle();
      if (error || !data) throw Error("No se pudo borrar");
      if (pick?.id === id) setPick(null);
      toast.success("Título retirado");
    });
  }
  function choose() {
    const pending = items.filter((i) => !i.watched);
    if (!pending.length) {
      toast("Agreguen algo a la lista primero");
      return;
    }
    setPick(pending[Math.floor(Math.random() * pending.length)]!);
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
          <Button variant="outline" onClick={choose}>
            <Dices className="size-4" /> Elegir por nosotros
          </Button>
          <Button asChild>
            <Link to="/cine"><Clapperboard className="size-4" /> Cine juntos</Link>
          </Button>
        </div>
      </header>

      {pick && (
        <div className="surface warm-gradient animate-fade-up p-5 text-center">
          <p className="text-xs uppercase tracking-[0.2em] text-primary">Esta noche vemos</p>
          <p className="mt-2 font-display text-2xl font-semibold">{pick.title}</p>
          {pick.platform && <p className="text-sm text-muted-foreground">en {pick.platform}</p>}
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
          className="min-w-48 flex-1"
          aria-label="Título"
          maxLength={140}
          placeholder="Título"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Input
          className="w-40"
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
          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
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

      {isPending ? (
        <p role="status" className="surface p-6">
          Cargando lista…
        </p>
      ) : isError ? (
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
                <p className="truncate font-medium">{i.title}</p>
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
