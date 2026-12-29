import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarHeart, Download, Heart, Images, NotebookPen, Search, Video } from "lucide-react";
import { HistoryMonthRecap } from "@/components/history-month-recap";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useRealtime } from "@/hooks/use-realtime";
import { useHistoryViewport } from "@/hooks/use-history-viewport";
import { withHistorySession, readHistoryScope, useHistoryScope, useHistoryPhoto, fetchHistoryPhoto } from "@/lib/history-access";
import { sameHistoryScope, type HistoryScope } from "@/lib/history-scope";
import { historyCoverage, historyMonth, historyMonths, historyRecap, visibleHistoryRows } from "@/lib/history-recap";
import {
  filterMemories,
  memoryHistory,
  monthLabel,
  MAX_PDF_MEMORIES,
  type MemoryEntry,
  type MemoryKind,
} from "@/lib/memory-tools";
import { localDateKey } from "@/lib/flow";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

const types = {
  foto: { label: "Fotos", icon: Images },
  nota: { label: "Notas", icon: NotebookPen },
  video: { label: "Videos", icon: Video },
  cita: { label: "Citas", icon: CalendarHeart },
  hito: { label: "Hitos del diario", icon: Heart },
};
const PAGE_SIZE = 100;
const MAX_ROWS_PER_KIND = 1000;
function TimelineThumb({ entry, scope }: { entry: MemoryEntry; scope:HistoryScope }) {
  const { ref, near } = useHistoryViewport<HTMLSpanElement>();
  const {url,unavailable} = useHistoryPhoto(scope,entry.kind==="foto"?entry.path??null:null,near);
  const Icon = types[entry.kind].icon;
  return (
    <span
      ref={ref}
      className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-primary/10 text-primary"
    >
      {url && entry.kind === "foto" ? (
        <img src={url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
      ) : (
        <><Icon aria-hidden="true" className="size-6" />{unavailable&&<span className="sr-only">Vista previa no disponible; abre la foto original.</span>}</>
      )}
    </span>
  );
}
function TimelineRow({ entry, scope }: { entry: MemoryEntry;scope:HistoryScope }) {
  const label = types[entry.kind].label;
  const copy = (
    <>
      <TimelineThumb entry={entry} scope={scope} />
      <span className="min-w-0 flex-1">
        <span className="block break-words font-medium">{entry.title}</span>
        <span className="mt-1 block text-xs text-muted-foreground">
          {label} · {entry.date.split("-").reverse().join("/")}
        </span>
      </span>
      <Heart className="size-4 shrink-0 text-primary" aria-hidden="true" />
    </>
  );
  const className =
    "flex w-full min-w-0 items-center gap-3 rounded-2xl border border-border/50 bg-card/50 p-3 text-sm transition-colors hover:bg-card";
  switch (entry.kind) {
    case "foto":
      return (
        <Link className={className} to="/galeria" search={{ foto: entry.id }}>
          {copy}
        </Link>
      );
    case "nota":
      return (
        <Link className={className} to="/notas/$id" params={{ id: entry.id }}>
          {copy}
        </Link>
      );
    case "cita":
      return (
        <Link className={className} to="/calendario">
          {copy}
        </Link>
      );
    case "hito":
      return (
        <Link className={className} to="/diario">
          {copy}
        </Link>
      );
    case "video":
      return (
        <Link className={className} to="/videos">
          {copy}
        </Link>
      );
  }
}

/** Existing RLS-protected tables, no duplicated memory rows or public URLs. */
export function MemoryTimeline() {
  const { user } = useAuth();
  const membership = useHistoryScope(user?.id);
  useRealtime("couple_members");
  if (!user) return null;
  const verified=membership.historyVerified;
  const scope=membership.data;
  if(!membership.networkAvailable)return <section className="surface p-5" role="status">Necesitas conexión para consultar recuerdos privados.</section>;
  if(!scope)return membership.isError?<section className="surface p-5" role="alert">No se pudo verificar el espacio. <Button onClick={()=>void membership.refetch()}>Reintentar</Button></section>:<section className="surface p-5" aria-busy="true">Comprobando espacio privado…</section>;
  return <TimelineForUser key={scope.actor+":"+scope.signature} historyScope={scope} verified={verified}
    membershipError={membership.isError} retryMembership={()=>void membership.refetch()}/>;
}
function TimelineForUser({historyScope,verified,membershipError,retryMembership}:{
  historyScope:HistoryScope;verified:boolean;membershipError:boolean;retryMembership:()=>void;
}) {
  const userId=historyScope.actor,partnerId=historyScope.partnerId,scope=historyScope.userIds;
  const today = localDateKey(new Date());
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [month, setMonth] = useState("todos");
  const [kind, setKind] = useState<MemoryKind | "todos">("todos");
  const [term, setTerm] = useState("");
  const [visibleCount, setVisibleCount] = useState(30);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    if (!verified) operation.current?.abort();
  }, [verified]);
  useRealtime("photos", "notes", "videos_diarios", "events", "milestones");
  const photos = useQuery({
    queryKey: ["photos", "timeline", userId, partnerId, limit, historyScope.signature],
    enabled: verified, gcTime:0, retry:0, refetchOnMount:"always",
    queryFn: ({ signal }) => withHistorySession(userId,async(authorization,requestSignal)=>{
      const { data, error, count } = await supabase
        .from("photos")
        .select("id,caption,file_path,created_at,taken_at",{count:"exact"})
        .in("user_id", scope)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(0, limit - 1)
        .setHeader("Authorization",authorization)
        .abortSignal(requestSignal);
      if (error) throw error;
      const current=await readHistoryScope(userId,authorization,requestSignal);
      if(!sameHistoryScope(historyScope,current))throw Error("El vínculo cambió.");
      return {rows:data??[],count};
    },signal),
  });
  const notes = useQuery({
    queryKey: ["notes", "timeline", userId, partnerId, limit, historyScope.signature],
    enabled: verified, gcTime:0, retry:0, refetchOnMount:"always",
    queryFn: ({ signal }) => withHistorySession(userId,async(authorization,requestSignal)=>{
      const { data, error, count } = await supabase
        .from("notes")
        .select("id,title,created_at,is_archived,scheduled_date",{count:"exact"})
        .in("user_id", scope)
        .eq("is_archived", false)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(0, limit - 1)
        .setHeader("Authorization",authorization)
        .abortSignal(requestSignal);
      if (error) throw error;
      const current=await readHistoryScope(userId,authorization,requestSignal);
      if(!sameHistoryScope(historyScope,current))throw Error("El vínculo cambió.");
      return {rows:data??[],count};
    },signal),
  });
  const videos = useQuery({
    queryKey: ["videos_diarios", "timeline", userId, partnerId, limit, historyScope.signature],
    enabled: verified, gcTime:0, retry:0, refetchOnMount:"always",
    queryFn: ({ signal }) => withHistorySession(userId,async(authorization,requestSignal)=>{
      const { data, error, count } = await supabase
        .from("videos_diarios")
        .select("id,titulo,created_at",{count:"exact"})
        .in("user_id", scope)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(0, limit - 1)
        .setHeader("Authorization",authorization)
        .abortSignal(requestSignal);
      if (error) throw error;
      const current=await readHistoryScope(userId,authorization,requestSignal);
      if(!sameHistoryScope(historyScope,current))throw Error("El vínculo cambió.");
      return {rows:data??[],count};
    },signal),
  });
  const events = useQuery({
    queryKey: ["events", "timeline", userId, partnerId, limit, today, historyScope.signature],
    enabled: verified, gcTime:0, retry:0, refetchOnMount:"always",
    queryFn: ({ signal }) => withHistorySession(userId,async(authorization,requestSignal)=>{
      const { data, error, count } = await supabase
        .from("events")
        .select("id,title,date",{count:"exact"})
        .in("user_id", scope)
        .lte("date", today)
        .order("date", { ascending: false })
        .order("id", { ascending: false })
        .range(0, limit - 1)
        .setHeader("Authorization",authorization)
        .abortSignal(requestSignal);
      if (error) throw error;
      const current=await readHistoryScope(userId,authorization,requestSignal);
      if(!sameHistoryScope(historyScope,current))throw Error("El vínculo cambió.");
      return {rows:data??[],count};
    },signal),
  });
  const milestones = useQuery({
    queryKey: ["milestones", "timeline", userId, partnerId, limit, today, historyScope.signature],
    enabled: verified, gcTime:0, retry:0, refetchOnMount:"always",
    queryFn: ({ signal }) => withHistorySession(userId,async(authorization,requestSignal)=>{
      const { data, error, count } = await supabase
        .from("milestones")
        .select("id,title,date",{count:"exact"})
        .in("user_id", scope)
        .lte("date", today)
        .order("date", { ascending: false })
        .order("id", { ascending: false })
        .range(0, limit - 1)
        .setHeader("Authorization",authorization)
        .abortSignal(requestSignal);
      if (error) throw error;
      const current=await readHistoryScope(userId,authorization,requestSignal);
      if(!sameHistoryScope(historyScope,current))throw Error("El vínculo cambió.");
      return {rows:data??[],count};
    },signal),
  });
  const queries = [photos, notes, videos, events, milestones];
  const pending = queries.some((q) => q.fetchStatus!=="idle" || (!q.isFetchedAfterMount&&!q.isError));
  const error = queries.some((q) => q.isError);
  const ready=verified&&!pending&&!error;
  const coverage=historyCoverage(
    {foto:photos.data?.rows.length??-1,nota:notes.data?.rows.length??-1,video:videos.data?.rows.length??-1,cita:events.data?.rows.length??-1,hito:milestones.data?.rows.length??-1},limit,
    {foto:photos.data?.count??-1,nota:notes.data?.count??-1,video:videos.data?.count??-1,cita:events.data?.count??-1,hito:milestones.data?.count??-1},
  );
  const hasMore=!coverage.complete;
  const loadedRows = useMemo(
    () =>
      memoryHistory(
        {
          photos: photos.data?.rows ?? [],
          notes: notes.data?.rows ?? [],
          videos: videos.data?.rows ?? [],
          events: events.data?.rows ?? [],
          milestones: milestones.data?.rows ?? [],
        },
        today,
      ),
    [photos.data, notes.data, videos.data, events.data, milestones.data, today],
  );
  const rows=useMemo(()=>visibleHistoryRows(loadedRows,{verified,pending,error}),[loadedRows,verified,pending,error]);
  const months=useMemo(()=>historyMonths(rows,today),[rows,today]);
  const recapMonth=historyMonth(month==="todos"?(months[0]??today.slice(0,7)):month,today)??today.slice(0,7);
  const recap=useMemo(()=>historyRecap(rows,recapMonth,today,coverage),[rows,recapMonth,today,coverage.complete,coverage.partial.join(",")]);
  const goMonth=(next:string)=>{
    if(!historyMonth(next,today))return;
    setMonth(next);setKind("todos");setTerm("");setVisibleCount(30);
  };
  const filtered = useMemo(
    () => filterMemories(rows, { month, kind, term }),
    [rows, month, kind, term],
  );
  const groups = useMemo(() => {
    const map = new Map<string, MemoryEntry[]>();
    for (const entry of filtered.slice(0, visibleCount)) {
      const key = entry.date.slice(0, 7);
      const group = map.get(key) ?? [];
      group.push(entry);
      map.set(key, group);
    }
    return [...map.entries()];
  }, [filtered, visibleCount]);

  async function exportPdf() {
    if (
      !verified ||
      operation.current ||
      !filtered.length ||
      filtered.length > MAX_PDF_MEMORIES ||
      error ||
      pending
    )
      return;
    const ctrl = new AbortController();
    operation.current = ctrl;
    setExporting(true);
    setProgress(0);
    try {
      const output=await withHistorySession(userId,async(authorization,requestSignal)=>{
        const before=await readHistoryScope(userId,authorization,requestSignal);
        if(!sameHistoryScope(before,historyScope))throw Error("El vínculo cambió.");
      const ids = (k: MemoryKind) => filtered.filter((r) => r.kind === k).map((r) => r.id);
      const readSelection = async () => {
        const [p, n, v, e, h] = await Promise.all([
          ids("foto").length
            ? supabase
                .from("photos")
                .select("id,caption,file_path,created_at,taken_at")
                .in("user_id", scope)
                .in("id", ids("foto"))
                .setHeader("Authorization",authorization)
                .abortSignal(requestSignal)
            : Promise.resolve({ data: [], error: null }),
          ids("nota").length
            ? supabase
                .from("notes")
                .select("id,title,created_at,is_archived,scheduled_date")
                .in("user_id", scope)
                .in("id", ids("nota"))
                .setHeader("Authorization",authorization)
                .abortSignal(requestSignal)
            : Promise.resolve({ data: [], error: null }),
          ids("video").length
            ? supabase
                .from("videos_diarios")
                .select("id,titulo,created_at")
                .in("user_id", scope)
                .in("id", ids("video"))
                .setHeader("Authorization",authorization)
                .abortSignal(requestSignal)
            : Promise.resolve({ data: [], error: null }),
          ids("cita").length
            ? supabase
                .from("events")
                .select("id,title,date")
                .in("user_id", scope)
                .in("id", ids("cita"))
                .setHeader("Authorization",authorization)
                .abortSignal(requestSignal)
            : Promise.resolve({ data: [], error: null }),
          ids("hito").length
            ? supabase
                .from("milestones")
                .select("id,title,date")
                .in("user_id", scope)
                .in("id", ids("hito"))
                .setHeader("Authorization",authorization)
                .abortSignal(requestSignal)
            : Promise.resolve({ data: [], error: null }),
        ]);
        if (p.error || n.error || v.error || e.error || h.error)
          throw new Error("No se pudo verificar el acceso actual a los recuerdos.");
        const fresh = memoryHistory(
          {
            photos: p.data ?? [],
            notes: n.data ?? [],
            videos: v.data ?? [],
            events: e.data ?? [],
            milestones: h.data ?? [],
          },
          today,
        );
        const current = filterMemories(fresh, { month, kind, term });
        if (
          current.length !== filtered.length ||
          current.some((r) => !filtered.some((old) => old.id === r.id && old.kind === r.kind))
        )
          throw new Error(
            "Los recuerdos cambiaron. Actualiza la línea de tiempo antes de exportar.",
          );
        return current;
      };
        const current=await readSelection();
        const {buildMemoryPdf,downloadMemoryPdf}=await import("@/lib/memory-browser");
        const result=await buildMemoryPdf(current,
          (path)=>fetchHistoryPhoto(path,authorization,requestSignal),
          requestSignal,(done)=>{if(!requestSignal.aborted)setProgress(done);});
        const fresh=await readSelection();
        if(JSON.stringify(fresh)!==JSON.stringify(current))throw Error("Los recuerdos cambiaron durante la exportación.");
        const after=await readHistoryScope(userId,authorization,requestSignal);
        if(!sameHistoryScope(before,after))throw Error("El vínculo cambió durante la exportación.");
        return {result,downloadMemoryPdf};
      },ctrl.signal);
      if(ctrl.signal.aborted)return;
      output.downloadMemoryPdf(output.result.bytes,month==="todos"?"nuestros-recuerdos.pdf":`recuerdos-${month}.pdf`);
      if(output.result.skippedPhotos)toast.warning(`PDF descargado. ${output.result.skippedPhotos} fotos no estaban disponibles; se conservaron sus títulos y fechas.`);
      else toast.success("PDF descargado de forma privada.");
    } catch (err) {
      if (!ctrl.signal.aborted)
        toast.error("Los recuerdos cambiaron o no se pudo verificar su acceso. Actualiza la línea de tiempo antes de exportar.");
    } finally {
      if (operation.current === ctrl) {
        operation.current = null;
        setExporting(false);
      }
    }
  }

  if (membershipError)
    return (
      <section className="surface p-5" role="alert">
        No se pudo verificar el espacio. <Button onClick={retryMembership}>Reintentar</Button>
      </section>
    );
  if (!verified)
    return (
      <section className="surface p-5" aria-busy="true">
        Comprobando espacio privado…
      </section>
    );
  return (
    <section
      className="surface min-w-0 space-y-5 p-4 sm:p-6"
      aria-labelledby="memory-timeline-title"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">Su historia</p>
          <h2
            id="memory-timeline-title"
            tabIndex={-1}
            className="mt-1 scroll-mt-24 font-display text-2xl font-semibold"
          >
            Línea de tiempo
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Fotos, notas, videos, citas e hitos del diario en un solo lugar.
          </p>
        </div>
        <Link
          to="/galeria"
          className="flex min-h-11 items-center gap-2 rounded-full border border-border bg-card/60 px-4 text-sm font-medium"
        >
          <Images className="size-4 text-primary" aria-hidden="true" /> Abrir álbumes
        </Link>
      </header>
      {ready&&<HistoryMonthRecap scope={historyScope} recap={recap} today={today} selected={month!=="todos"} disabled={exporting}
        onMonth={goMonth} onAll={()=>{setMonth("todos");setVisibleCount(30);}}/>}
      <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="min-w-0 space-y-1">
          <Label htmlFor="memory-month">Mes</Label>
          <select
            id="memory-month"
            disabled={exporting}
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              setVisibleCount(30);
            }}
            className="min-h-11 w-full rounded-xl border bg-background px-3 text-sm"
          >
            <option value="todos">Todos los meses</option>
            {month!=="todos"&&!months.includes(month)&&historyMonth(month,today)&&<option value={month}>{monthLabel(month)}</option>}
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0 space-y-1">
          <Label htmlFor="memory-kind">Tipo de recuerdo</Label>
          <select
            id="memory-kind"
            disabled={exporting}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as MemoryKind | "todos");
              setVisibleCount(30);
            }}
            className="min-h-11 w-full rounded-xl border bg-background px-3 text-sm"
          >
            <option value="todos">Todos</option>
            {Object.entries(types).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0 space-y-1 sm:col-span-2 lg:col-span-1">
          <Label htmlFor="memory-search">Buscar por título</Label>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id="memory-search"
              disabled={exporting}
              className="min-h-11 pl-9"
              value={term}
              maxLength={180}
              onChange={(e) => {
                setTerm(e.target.value);
                setVisibleCount(30);
              }}
              placeholder="Ej. nuestro café…"
            />
          </div>
        </div>
      </div>
      {pending && (
        <p role="status" className="rounded-2xl bg-muted/50 p-4 text-sm">
          Cargando recuerdos…
        </p>
      )}
      {error && (
        <div role="alert" className="space-y-2 rounded-2xl bg-muted/50 p-4 text-sm">
          No se pudo comprobar el acceso a todos los recuerdos. Actualiza para volver a consultarlos.{" "}
          <Button
            variant="outline"
            onClick={() =>
              queries.forEach((q) => {
                if (q.isError) void q.refetch();
              })
            }
          >
            Reintentar
          </Button>
        </div>
      )}
      {ready && !filtered.length && (
        <div className="rounded-2xl bg-muted/50 p-6 text-center">
          <Heart className="mx-auto size-6 text-primary" aria-hidden="true" />
          <p className="mt-2 font-medium">{hasMore?"No hay recuerdos cargados con estos filtros":"Aún no hay recuerdos con estos filtros"}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {hasMore?"La búsqueda es parcial; carga recuerdos anteriores para comprobar más resultados.":"Suban una foto, creen una nota o prueben otro mes."}
          </p>
        </div>
      )}
      {ready && !!filtered.length && (
        <p className="text-sm text-muted-foreground" role="status">
          {filtered.length}{" "}
          {hasMore ? (filtered.length===1?"recuerdo cargado · búsqueda parcial":"recuerdos cargados · búsqueda parcial") : (filtered.length===1?"recuerdo encontrado":"recuerdos encontrados")}
        </p>
      )}
      {groups.map(([key, items]) => (
        <div key={key} className="min-w-0 space-y-2">
          <h3 className="text-sm font-semibold capitalize text-primary">{monthLabel(key)}</h3>
          <ul className="space-y-2">
            {items.map((entry) => (
              <li key={`${entry.kind}-${entry.id}`}>
                <TimelineRow entry={entry} scope={historyScope} />
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!pending && !error && visibleCount < filtered.length && (
        <Button variant="outline" onClick={() => setVisibleCount((v) => v + 30)} className="w-full">
          Mostrar más recuerdos
        </Button>
      )}
      {!pending && !error && hasMore && limit < MAX_ROWS_PER_KIND && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            Se muestran hasta {limit} registros recientes por tipo. Puedes ampliar la búsqueda.
          </p>
          <Button
            variant="outline"
            onClick={() => setLimit((v) => Math.min(v + PAGE_SIZE, MAX_ROWS_PER_KIND))}
            className="w-full"
          >
            Cargar recuerdos anteriores
          </Button>
        </div>
      )}
      {hasMore && limit === MAX_ROWS_PER_KIND && (
        <p className="text-xs text-muted-foreground">
          Se ha alcanzado el límite de {MAX_ROWS_PER_KIND} registros por tipo en esta vista. Los
          restantes siguen en sus secciones originales.
        </p>
      )}
      <div className="min-w-0 space-y-2 rounded-2xl border border-border/60 bg-card/50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Guardar recuerdos en PDF</p>
            <p className="text-xs text-muted-foreground">
              Copia privada de títulos, fechas y fotos de los resultados cargados y filtrados, hasta{" "}
              {MAX_PDF_MEMORIES} recuerdos. Se genera en este dispositivo.
            </p>
          </div>
          {exporting ? (
            <Button variant="outline" onClick={() => operation.current?.abort()}>
              Cancelar
            </Button>
          ) : (
            <Button
              className="rounded-full"
              disabled={pending || error || !filtered.length || filtered.length > MAX_PDF_MEMORIES}
              onClick={() => void exportPdf()}
            >
              <Download className="size-4" aria-hidden="true" /> Descargar PDF
            </Button>
          )}
        </div>
        {!exporting && filtered.length > MAX_PDF_MEMORIES && (
          <p className="text-xs text-muted-foreground">
            Filtra por mes, tipo o título hasta obtener {MAX_PDF_MEMORIES} resultados o menos.
          </p>
        )}
        {exporting && (
          <div role="status" className="text-sm">
            Generando {progress} de {filtered.length}…
            <progress className="flow-progress" value={progress} max={filtered.length} />
          </div>
        )}
      </div>
    </section>
  );
}
