import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarHeart,
  Flame,
  Heart,
  Hourglass,
  Images,
  Laugh,
  Loader2,
  Mail,
  Music,
  NotebookPen,
  Quote,
  Search,
  Star,
  Stars,
  Video,
  X,
  ArrowUpRight,
  SearchX,
  Compass,
  ListChecks,
  Target,
  Clapperboard,
  ChefHat,
  MapPin,
  Gift,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { escapeLike, searchSections, safeInternalHref } from "@/lib/lumen";
import { Input } from "@/components/ui/input";
import { useCouple } from "@/hooks/use-couple";
import { isSearchScopeCurrent, privateSearchPolicy, purgeSearchScope, scopePrivateSearch } from "@/lib/private-search";

type Result = {
  kind: string;
  label: string;
  icon: typeof NotebookPen;
  id: string;
  title: string;
  sub?: string | null;
  to: string;
};

const KIND_ORDER = [
  "Notas",
  "Dedicatorias",
  "Fotos",
  "Videos",
  "Citas",
  "Deseos",
  "Diversión",
  "Canciones",
  "Frases",
  "Cápsulas",
  "Retos",
  "Diario",
  "Rituales",
  "Cuidarnos",
  "Tareas",
  "Metas",
  "Pelis",
  "Recetas",
  "Lugares",
  "Promesas",
  "Cartas",
  "Cupones",
  "Cumplidos",
  "Sorpresas",
];

async function searchAll(
  q: string,
  signal: AbortSignal,
): Promise<{ results: Result[]; unavailable: number }> {
  const like = escapeLike(q);
  const [
    notes,
    deds,
    photos,
    videos,
    events,
    wishes,
    fun,
    songs,
    quotes,
    capsules,
    challenges,
    milestones,
    rituals,
    care,
    tasks,
    goals,
    movies,
    recipes,
    places,
    promises,
    letters,
    coupons,
    compliments,
    surprises,
  ] = await Promise.all([
    supabase
      .from("notes")
      .select("id, title, category")
      .ilike("title", like)
      .limit(6)
      .abortSignal(signal),
    supabase
      .from("dedications")
      .select("id, title, kind")
      .ilike("title", like)
      .limit(6)
      .abortSignal(signal),
    supabase
      .from("photos")
      .select("id, caption")
      .ilike("caption", like)
      .limit(6)
      .abortSignal(signal),
    supabase
      .from("videos_diarios")
      .select("id, titulo")
      .ilike("titulo", like)
      .limit(6)
      .abortSignal(signal),
    supabase
      .from("events")
      .select("id, title, date")
      .ilike("title", like)
      .limit(6)
      .abortSignal(signal),
    supabase.from("wishes").select("id, title").ilike("title", like).limit(6).abortSignal(signal),
    supabase
      .from("fun_items")
      .select("id, content, category")
      .ilike("content", like)
      .limit(6)
      .abortSignal(signal),
    supabase
      .from("songs")
      .select("id, title, artist")
      .ilike("title", like)
      .limit(6)
      .abortSignal(signal),
    supabase
      .from("quotes")
      .select("id, content, author")
      .ilike("content", like)
      .limit(6)
      .abortSignal(signal),
    supabase
      .from("time_capsules")
      .select("id, title, open_at")
      .ilike("title", like)
      .limit(6)
      .abortSignal(signal),
    supabase
      .from("challenges")
      .select("id, title, description")
      .ilike("title", like)
      .limit(6)
      .abortSignal(signal),
    supabase
      .from("milestones")
      .select("id, title, date")
      .ilike("title", like)
      .limit(6)
      .abortSignal(signal),
    supabase
      .from("couple_rituals")
      .select("id,title,detail")
      .ilike("title", like)
      .limit(6)
      .abortSignal(signal),
    supabase
      .from("care_cards")
      .select("id,title,detail")
      .ilike("title", like)
      .limit(6)
      .abortSignal(signal),
    supabase
      .from("couple_tasks")
      .select("id,title")
      .ilike("title", like)
      .limit(6)
      .abortSignal(signal),
    supabase
      .from("couple_goals")
      .select("id,title")
      .ilike("title", like)
      .limit(6)
      .abortSignal(signal),
    supabase
      .from("watchlist")
      .select("id,title,platform")
      .ilike("title", like)
      .limit(6)
      .abortSignal(signal),
    supabase.from("recipes").select("id,title").ilike("title", like).limit(6).abortSignal(signal),
    supabase.from("places").select("id,name").ilike("name", like).limit(6).abortSignal(signal),
    supabase.from("promises").select("id,title").ilike("title", like).limit(6).abortSignal(signal),
    supabase
      .from("love_letters")
      .select("id,title")
      .ilike("title", like)
      .limit(6)
      .abortSignal(signal),
    supabase.from("coupons").select("id,title").ilike("title", like).limit(6).abortSignal(signal),
    supabase.from("compliments").select("id,text").ilike("text", like).limit(6).abortSignal(signal),
    supabase.from("surprises").select("id,title").ilike("title", like).limit(6).abortSignal(signal),
  ]);
  const out: Result[] = [];
  for (const n of notes.data ?? [])
    out.push({
      kind: "Notas",
      label: "Nota",
      icon: NotebookPen,
      id: n.id,
      title: n.title,
      to: `/notas/${n.id}`,
    });
  for (const d of deds.data ?? [])
    out.push({
      kind: "Dedicatorias",
      label: "Dedicatoria",
      icon: Mail,
      id: d.id,
      title: d.title,
      to: `/dedicatorias#ded-${d.id}`,
    });
  for (const p of photos.data ?? [])
    out.push({
      kind: "Fotos",
      label: "Foto",
      icon: Images,
      id: p.id,
      title: p.caption ?? "Foto",
      to: `/galeria?foto=${p.id}`,
    });
  for (const v of videos.data ?? [])
    out.push({
      kind: "Videos",
      label: "Video",
      icon: Video,
      id: v.id,
      title: v.titulo,
      to: `/videos#video-${v.id}`,
    });
  for (const e of events.data ?? [])
    out.push({
      kind: "Citas",
      label: "Cita",
      icon: CalendarHeart,
      id: e.id,
      title: e.title,
      sub: new Date(`${e.date}T00:00:00`).toLocaleDateString("es", {
        day: "numeric",
        month: "long",
      }),
      to: `/calendario#${e.id}`,
    });
  for (const w of wishes.data ?? [])
    out.push({
      kind: "Deseos",
      label: "Deseo",
      icon: Stars,
      id: w.id,
      title: w.title,
      to: `/deseos#${w.id}`,
    });
  for (const f of fun.data ?? [])
    out.push({
      kind: "Diversión",
      label: "Diversión",
      icon: Laugh,
      id: f.id,
      title: f.content.slice(0, 60),
      to: `/diversion#fun-${f.id}`,
    });
  for (const s of songs.data ?? [])
    out.push({
      kind: "Canciones",
      label: "Canción",
      icon: Music,
      id: s.id,
      title: s.title,
      sub: s.artist,
      to: `/canciones#${s.id}`,
    });
  for (const q of quotes.data ?? [])
    out.push({
      kind: "Frases",
      label: "Frase",
      icon: Quote,
      id: q.id,
      title: q.content.slice(0, 70),
      sub: q.author,
      to: `/canciones#quote-${q.id}`,
    });
  for (const cap of capsules.data ?? [])
    out.push({
      kind: "Cápsulas",
      label: "Cápsula",
      icon: Hourglass,
      id: cap.id,
      title: cap.title,
      sub: new Date(cap.open_at).toLocaleDateString("es", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
      to: `/capsulas#${cap.id}`,
    });
  for (const challenge of challenges.data ?? [])
    out.push({
      kind: "Retos",
      label: "Reto",
      icon: Flame,
      id: challenge.id,
      title: challenge.title,
      sub: challenge.description,
      to: `/retos#${challenge.id}`,
    });
  for (const milestone of milestones.data ?? [])
    out.push({
      kind: "Diario",
      label: "Momento",
      icon: Heart,
      id: milestone.id,
      title: milestone.title,
      sub: new Date(`${milestone.date}T00:00:00`).toLocaleDateString("es", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
      to: `/diario#${milestone.id}`,
    });
  for (const r of rituals.data ?? [])
    out.push({
      kind: "Rituales",
      label: "Ritual",
      icon: Heart,
      id: r.id,
      title: r.title,
      sub: r.detail,
      to: "/rituales",
    });
  for (const r of care.data ?? [])
    out.push({
      kind: "Cuidarnos",
      label: "Cuidado",
      icon: Heart,
      id: r.id,
      title: r.title,
      sub: r.detail,
      to: "/cuidarnos",
    });
  for (const r of tasks.data ?? [])
    out.push({
      kind: "Tareas",
      label: "Pendiente",
      icon: ListChecks,
      id: r.id,
      title: r.title,
      to: `/tareas#${r.id}`,
    });
  for (const r of goals.data ?? [])
    out.push({
      kind: "Metas",
      label: "Meta",
      icon: Target,
      id: r.id,
      title: r.title,
      to: `/metas#${r.id}`,
    });
  for (const r of movies.data ?? [])
    out.push({
      kind: "Pelis",
      label: "Título",
      icon: Clapperboard,
      id: r.id,
      title: r.title,
      sub: r.platform,
      to: `/pelis#${r.id}`,
    });
  for (const r of recipes.data ?? [])
    out.push({
      kind: "Recetas",
      label: "Receta",
      icon: ChefHat,
      id: r.id,
      title: r.title,
      to: `/recetas#${r.id}`,
    });
  for (const r of places.data ?? [])
    out.push({
      kind: "Lugares",
      label: "Lugar",
      icon: MapPin,
      id: r.id,
      title: r.name,
      to: `/lugares#${r.id}`,
    });
  for (const r of promises.data ?? [])
    out.push({
      kind: "Promesas",
      label: "Promesa",
      icon: Heart,
      id: r.id,
      title: r.title,
      to: `/promesas#${r.id}`,
    });
  for (const r of letters.data ?? [])
    out.push({
      kind: "Cartas",
      label: "Carta",
      icon: Mail,
      id: r.id,
      title: r.title,
      to: `/cartas#${r.id}`,
    });
  for (const r of coupons.data ?? [])
    out.push({
      kind: "Cupones",
      label: "Cupón",
      icon: Gift,
      id: r.id,
      title: r.title,
      to: `/cupones#${r.id}`,
    });
  for (const r of compliments.data ?? [])
    out.push({
      kind: "Cumplidos",
      label: "Cumplido",
      icon: Heart,
      id: r.id,
      title: r.text.slice(0, 70),
      to: `/cumplidos#${r.id}`,
    });
  for (const r of surprises.data ?? [])
    out.push({
      kind: "Sorpresas",
      label: "Sorpresa",
      icon: Gift,
      id: r.id,
      title: r.title,
      to: `/sorpresas#${r.id}`,
    });
  const unavailable = [
    notes,
    deds,
    photos,
    videos,
    events,
    wishes,
    fun,
    songs,
    quotes,
    capsules,
    challenges,
    milestones,
    rituals,
    care,
    tasks,
    goals,
    movies,
    recipes,
    places,
    promises,
    letters,
    coupons,
    compliments,
    surprises,
  ].filter((r) => r.error).length;
  return { results: out, unavailable };
}

async function loadFavorites(
  signal: AbortSignal,
): Promise<{ results: Result[]; unavailable: number }> {
  const [notes, photos, deds] = await Promise.all([
    supabase
      .from("notes")
      .select("id, title")
      .eq("is_favorite", true)
      .limit(10)
      .abortSignal(signal),
    supabase
      .from("photos")
      .select("id, caption")
      .eq("is_favorite", true)
      .limit(10)
      .abortSignal(signal),
    supabase
      .from("dedications")
      .select("id, title")
      .eq("is_favorite", true)
      .limit(10)
      .abortSignal(signal),
  ]);
  const out: Result[] = [];
  for (const n of notes.data ?? [])
    out.push({
      kind: "Notas",
      label: "Nota",
      icon: NotebookPen,
      id: n.id,
      title: n.title,
      to: `/notas/${n.id}`,
    });
  for (const d of deds.data ?? [])
    out.push({
      kind: "Dedicatorias",
      label: "Dedicatoria",
      icon: Mail,
      id: d.id,
      title: d.title,
      to: `/dedicatorias#ded-${d.id}`,
    });
  for (const p of photos.data ?? [])
    out.push({
      kind: "Fotos",
      label: "Foto",
      icon: Images,
      id: p.id,
      title: p.caption ?? "Foto",
      to: `/galeria?foto=${p.id}`,
    });
  return { results: out, unavailable: [notes, photos, deds].filter((r) => r.error).length };
}

export function GlobalSearch({ owner }: { owner: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="rounded-full transition-transform hover:scale-110"
        aria-label="Buscar en todo"
        onClick={() => setOpen(true)}
      >
        <Search className="size-5" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        {open && <SearchPanel key={owner} owner={owner} close={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}

function SearchPanel({owner,close}:{owner:string;close:()=>void}) {
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [mode, setMode] = useState<"todo" | "secciones" | "favoritos">("todo");
  const navigate = useNavigate();
  const qc=useQueryClient();
  const membership=useCouple(owner,true);
  // QueryObserver exposes isStale, but invalidating an already time-stale
  // query with refetchType:none can leave its result otherwise unchanged.
  // Subscribe directly to this membership cache flag so the rendered gate
  // closes even without an immediate fetch.
  const subscribeMembership = useCallback((notify:()=>void) =>
    qc.getQueryCache().subscribe(event=>{
      const key=event.query.queryKey;
      if(key[0]==="couple" && key[1]===owner) notify();
    }),[qc,owner]);
  const invalidated = useSyncExternalStore(
    subscribeMembership,
    ()=>qc.getQueryState(["couple",owner])?.isInvalidated ?? true,
    ()=>true,
  );
  const [online, setOnline]=useState(()=>navigator.onLine);

  // On reconnect, do not display previous content until membership is re-read.
  const refetchMembership=membership.refetch;
  useEffect(() => {
    let generation=0;
    const offline=()=>{generation++;setOnline(false);};
    const reconnect=()=>{
      const epoch=++generation;
      setOnline(false);
      void refetchMembership().then(()=>{
        if(epoch===generation) setOnline(navigator.onLine);
      });
    };
    window.addEventListener("offline",offline);
    window.addEventListener("online",reconnect);
    return ()=>{
      generation++;
      window.removeEventListener("offline",offline);
      window.removeEventListener("online",reconnect);
    };
  },[refetchMembership]);

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedQ(q.trim()), 220);
    return () => window.clearTimeout(id);
  }, [q]);

  const scope=scopePrivateSearch(owner,{
    isSuccess:membership.isSuccess,
    isFetchedAfterMount:membership.isFetchedAfterMount,
    fetchStatus:membership.fetchStatus,
    data:membership.data,
    isInvalidated:invalidated,
  },online);
  const search=privateSearchPolicy(scope,mode,q,debouncedQ);
  const {data,isFetching,isError,refetch}=useQuery({
    queryKey:search.key,
    enabled:search.enabled,
    queryFn:({signal})=>{
      if(!scope || mode==="secciones" || !navigator.onLine || !isSearchScopeCurrent(qc,scope)) throw new Error("Privacidad: espacio sin verificar");
      return search.term?searchAll(search.term,signal):loadFavorites(signal);
    },
    gcTime:0,
    retry:1,
  });
  // Any uncertain membership must cancel/purge earlier content (including a same-scope cache).
  // Primitive dependencies avoid invalidating during ordinary input and result renders.
  useEffect(()=>{
    purgeSearchScope(qc,scope);
  },[qc,scope?.owner,scope?.coupleId,scope?.partnerId]);
  useEffect(()=>()=>purgeSearchScope(qc,null),[qc]);
  const showContent=search.showContent;
  const results = showContent ? data?.results : undefined;
  const sections = useMemo(
    () =>
      mode === "favoritos"
        ? []
        : searchSections(q).slice(0, mode === "secciones" ? 40 : q.trim() ? 10 : 6),
    [mode, q],
  );

  const grouped = useMemo(() => {
    const map = new Map<string, Result[]>();
    for (const r of results ?? []) {
      map.set(r.kind, [...(map.get(r.kind) ?? []), r]);
    }
    return KIND_ORDER.filter((k) => map.has(k)).map((k) => [k, map.get(k)!] as const);
  }, [results]);

  function go(r: Result) {
    if(!scope || !showContent || !navigator.onLine || !isSearchScopeCurrent(qc,scope)) return;
    close();
    const destination = safeInternalHref(r.to, window.location.origin);
    if (destination) navigate({ href: destination });
  }

  function goSection(to: string) {
    close();
    const href = safeInternalHref(to, window.location.origin);
    if (href) navigate({ href });
  }
  return (
        <DialogContent className="lumen-search-dialog top-4 max-w-lg translate-y-0 p-0 sm:top-[10%]">
          <DialogTitle className="lumen-search-heading px-5 pt-5 text-lg font-semibold">
            Encuentra lo nuestro
          </DialogTitle>
          <div className="lumen-search-field flex items-center gap-2 px-4 py-2">
            {isFetching ? (
              <Loader2 className="size-4 animate-spin text-primary" />
            ) : (
              <Search className="size-4 text-muted-foreground" />
            )}
            <Input
              autoFocus
              aria-label="Buscar en Nuestro Espacio"
              maxLength={100}
              onKeyDown={(e) => {
                if (e.key === "Enter" && sections.length === 1) goSection(sections[0]!.to);
              }}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Busca en todo su espacio…"
              className="min-w-0 flex-1 text-base"
            />
            {q && (
              <button onClick={() => setQ("")} aria-label="Limpiar">
                <X className="size-4 text-muted-foreground" />
              </button>
            )}
          </div>
          <div className="flex gap-2 px-4" role="group" aria-label="Buscar por tipo">
            {(
              [
                { value: "todo", label: "Todo" },
                { value: "secciones", label: "Secciones" },
                { value: "favoritos", label: "Favoritos" },
              ] as const
            ).map((x) => (
              <Button
                key={x.value}
                size="sm"
                variant={mode === x.value ? "default" : "outline"}
                aria-pressed={mode === x.value}
                onClick={() => setMode(x.value)}
              >
                {x.label}
              </Button>
            ))}
          </div>
          <div className="max-h-[55dvh] overflow-y-auto px-3 pb-3" aria-live="polite">
            {sections.length > 0 && (
              <div className="mb-2">
                <p className="px-3 pt-3 pb-1 text-xs font-semibold text-muted-foreground">
                  Ir a una sección
                </p>
                {sections.map((r) => (
                  <button
                    key={r.to}
                    type="button"
                    className="lumen-search-result flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left"
                    onClick={() => goSection(r.to)}
                  >
                    <Compass className="size-4 text-primary" />
                    <span className="flex-1 min-w-0">
                      <span className="block font-medium text-sm">{r.title}</span>
                      <span className="block text-xs truncate text-muted-foreground">{r.sub}</span>
                    </span>
                    <ArrowUpRight className="size-4 text-muted-foreground" />
                  </button>
                ))}
              </div>
            )}
            {mode !== "secciones" && !scope && (
              <p role="status" className="px-3 py-3 text-xs text-muted-foreground">
                {!online ? "Sin conexión. El contenido privado no está disponible." : membership.isError || (invalidated && membership.fetchStatus==="idle") ? "No pudimos comprobar tu espacio compartido." : "Comprobando tu espacio privado…"}
                {online && (membership.isError || (invalidated && membership.fetchStatus==="idle")) && (
                  <button className="ml-2 text-primary underline" onClick={() => void refetchMembership()}>
                    Reintentar
                  </button>
                )}
              </p>
            )}
            {showContent && (isError || !!data?.unavailable) && (
              <p role="status" className="text-xs text-muted-foreground px-3 py-2">
                {isError
                  ? "No pudimos consultar los recuerdos."
                  : `Algunas secciones (${data?.unavailable}) no respondieron.`}{" "}
                <button className="text-primary underline" onClick={() => refetch()}>
                  Reintentar
                </button>
              </p>
            )}

            {showContent && (!q.trim() || mode === "favoritos") && (
              <p className="flex items-center gap-1.5 px-3 pb-2 pt-1 text-xs font-medium text-muted-foreground">
                <Star className="size-3 fill-primary text-primary" /> Sus favoritos
              </p>
            )}
            {showContent &&
              grouped.length === 0 &&
              !isFetching &&
              !isError &&
              !data?.unavailable && (
                <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                  {q.trim() && mode !== "favoritos"
                    ? `No hay contenido que coincida con “${q}”.`
                    : "Aún no hay favoritos."}
                </p>
              )}
            {grouped.map(([kind, items]) => (
              <div key={kind} className="mb-1">
                {q.trim() && (
                  <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {kind}
                  </p>
                )}
                {items.map((r) => (
                  <button
                    key={`${r.kind}-${r.id}`}
                    onClick={() => go(r)}
                    className={cn(
                      "lumen-search-result flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-accent",
                    )}
                  >
                    <r.icon className="size-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{r.title}</span>
                      {r.sub && <span className="text-xs text-muted-foreground">{r.sub}</span>}
                    </span>
                    <span className="text-[10px] text-muted-foreground">{r.label}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </DialogContent>
  );
}
