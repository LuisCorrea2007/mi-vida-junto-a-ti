import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarHeart, Download, Heart, Images, NotebookPen, Search, Video } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useCouple } from "@/hooks/use-couple";
import { useRealtime } from "@/hooks/use-realtime";
import { useNearViewport } from "@/hooks/use-near-viewport";
import { MEDIA_BUCKET, useSignedUrl } from "@/lib/media";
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
function TimelineThumb({ entry }: { entry: MemoryEntry }) {
  const { ref, near } = useNearViewport<HTMLSpanElement>();
  const { data: url } = useSignedUrl(near ? entry.path : null);
  const Icon = types[entry.kind].icon;
  return (
    <span
      ref={ref}
      className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-primary/10 text-primary"
    >
      {url && entry.kind === "foto" ? (
        <img src={url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
      ) : (
        <Icon aria-hidden="true" className="size-6" />
      )}
    </span>
  );
}
function TimelineRow({ entry }: { entry: MemoryEntry }) {
  const label = types[entry.kind].label;
  const copy = (
    <>
      <TimelineThumb entry={entry} />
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
  const membership = useCouple(user?.id, true);
  useRealtime("couple_members");
  if (!user) return null;
  const verified =
    membership.isSuccess && membership.isFetchedAfterMount && membership.fetchStatus === "idle";
  const partnerId = membership.data?.partnerId ?? null;
  return (
    <TimelineForUser
      key={user.id + ":" + partnerId}
      userId={user.id}
      partnerId={partnerId}
      verified={verified}
      membershipError={membership.isError}
      retryMembership={() => {
        void membership.refetch();
      }}
    />
  );
}
function TimelineForUser({
  userId,
  partnerId,
  verified,
  membershipError,
  retryMembership,
}: {
  userId: string;
  partnerId: string | null;
  verified: boolean;
  membershipError: boolean;
  retryMembership: () => void;
}) {
  const scope = partnerId ? [userId, partnerId] : [userId];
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
    queryKey: ["photos", "timeline", userId, partnerId, limit],
    enabled: verified,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("photos")
        .select("id,caption,file_path,created_at,taken_at")
        .in("user_id", scope)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(0, limit - 1)
        .abortSignal(signal);
      if (error) throw error;
      return data ?? [];
    },
  });
  const notes = useQuery({
    queryKey: ["notes", "timeline", userId, partnerId, limit],
    enabled: verified,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("notes")
        .select("id,title,created_at,is_archived,scheduled_date")
        .in("user_id", scope)
        .eq("is_archived", false)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(0, limit - 1)
        .abortSignal(signal);
      if (error) throw error;
      return data ?? [];
    },
  });
  const videos = useQuery({
    queryKey: ["videos_diarios", "timeline", userId, partnerId, limit],
    enabled: verified,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("videos_diarios")
        .select("id,titulo,created_at")
        .in("user_id", scope)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(0, limit - 1)
        .abortSignal(signal);
      if (error) throw error;
      return data ?? [];
    },
  });
  const events = useQuery({
    queryKey: ["events", "timeline", userId, partnerId, limit, today],
    enabled: verified,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("events")
        .select("id,title,date")
        .in("user_id", scope)
        .lte("date", today)
        .order("date", { ascending: false })
        .order("id", { ascending: false })
        .range(0, limit - 1)
        .abortSignal(signal);
      if (error) throw error;
      return data ?? [];
    },
  });
  const milestones = useQuery({
    queryKey: ["milestones", "timeline", userId, partnerId, limit, today],
    enabled: verified,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("milestones")
        .select("id,title,date")
        .in("user_id", scope)
        .lte("date", today)
        .order("date", { ascending: false })
        .order("id", { ascending: false })
        .range(0, limit - 1)
        .abortSignal(signal);
      if (error) throw error;
      return data ?? [];
    },
  });
  const queries = [photos, notes, videos, events, milestones];
  const pending = queries.some((q) => q.isLoading);
  const error = queries.some((q) => q.isError);
  const hasMore = queries.some((q) => (q.data?.length ?? 0) >= limit);
  const rows = useMemo(
    () =>
      memoryHistory(
        {
          photos: photos.data ?? [],
          notes: notes.data ?? [],
          videos: videos.data ?? [],
          events: events.data ?? [],
          milestones: milestones.data ?? [],
        },
        today,
      ),
    [photos.data, notes.data, videos.data, events.data, milestones.data, today],
  );
  const months = useMemo(() => [...new Set(rows.map((r) => r.date.slice(0, 7)))], [rows]);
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
    const checkSession = async () => {
      if (ctrl.signal.aborted) throw new DOMException("Cancelada", "AbortError");
      const { data } = await supabase.auth.getSession();
      if (data.session?.user.id !== userId) {
        ctrl.abort();
        throw new DOMException("Sesión cerrada", "AbortError");
      }
    };
    try {
      await checkSession();
      // Never export cached titles after a membership change or deletion. Re-read only the
      // bounded selected records under current RLS, and abort rather than silently omit.
      const ids = (k: MemoryKind) => filtered.filter((r) => r.kind === k).map((r) => r.id);
      const readSelection = async () => {
        const [p, n, v, e, h] = await Promise.all([
          ids("foto").length
            ? supabase
                .from("photos")
                .select("id,caption,file_path,created_at,taken_at")
                .in("user_id", scope)
                .in("id", ids("foto"))
                .abortSignal(ctrl.signal)
            : Promise.resolve({ data: [], error: null }),
          ids("nota").length
            ? supabase
                .from("notes")
                .select("id,title,created_at,is_archived,scheduled_date")
                .in("user_id", scope)
                .in("id", ids("nota"))
                .abortSignal(ctrl.signal)
            : Promise.resolve({ data: [], error: null }),
          ids("video").length
            ? supabase
                .from("videos_diarios")
                .select("id,titulo,created_at")
                .in("user_id", scope)
                .in("id", ids("video"))
                .abortSignal(ctrl.signal)
            : Promise.resolve({ data: [], error: null }),
          ids("cita").length
            ? supabase
                .from("events")
                .select("id,title,date")
                .in("user_id", scope)
                .in("id", ids("cita"))
                .abortSignal(ctrl.signal)
            : Promise.resolve({ data: [], error: null }),
          ids("hito").length
            ? supabase
                .from("milestones")
                .select("id,title,date")
                .in("user_id", scope)
                .in("id", ids("hito"))
                .abortSignal(ctrl.signal)
            : Promise.resolve({ data: [], error: null }),
        ]);
        await checkSession();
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
      const current = await readSelection();
      // Lazy load local canvas/PDF code only on demand. The blob never leaves the browser.
      const { buildMemoryPdf, downloadMemoryPdf } = await import("@/lib/memory-browser");
      const result = await buildMemoryPdf(
        current,
        async (path) => {
          await checkSession();
          // A table-provided object path, authenticated storage download, not a public URL.
          if (
            !path.startsWith("photos/") ||
            path.includes("..") ||
            path.includes("\\") ||
            path.includes("://")
          )
            return null;
          const { data, error } = await supabase.storage
            .from(MEDIA_BUCKET)
            .download(path, {}, { cache: "no-store", signal: ctrl.signal });
          await checkSession();
          return error ? null : data;
        },
        ctrl.signal,
        (done) => {
          if (!ctrl.signal.aborted) setProgress(done);
        },
      );
      // Revalidate before creating the download URL too, in case a member revoked access
      // during rendering. A changed record invalidates this copy.
      await checkSession();
      const verified = await readSelection();
      if (JSON.stringify(verified) !== JSON.stringify(current))
        throw new Error("Los recuerdos cambiaron durante la exportación. Vuelve a intentarlo.");
      downloadMemoryPdf(
        result.bytes,
        month === "todos" ? "nuestros-recuerdos.pdf" : `recuerdos-${month}.pdf`,
      );
      if (result.skippedPhotos)
        toast.warning(
          `PDF descargado. ${result.skippedPhotos} fotos no estaban disponibles; se conservaron sus títulos y fechas.`,
        );
      else toast.success("PDF descargado de forma privada.");
    } catch (err) {
      if (!ctrl.signal.aborted)
        toast.error(err instanceof Error ? err.message : "No se pudo generar el PDF.");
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
          No se pudieron cargar todos los recuerdos. Los que aparecen podrían estar incompletos.{" "}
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
      {!pending && !filtered.length && !error && (
        <div className="rounded-2xl bg-muted/50 p-6 text-center">
          <Heart className="mx-auto size-6 text-primary" aria-hidden="true" />
          <p className="mt-2 font-medium">Aún no hay recuerdos con estos filtros</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Suban una foto, creen una nota o prueben otro mes.
          </p>
        </div>
      )}
      {!pending && !error && !!filtered.length && (
        <p className="text-sm text-muted-foreground" role="status">
          {filtered.length}{" "}
          {filtered.length === 1 ? "recuerdo encontrado" : "recuerdos encontrados"}
        </p>
      )}
      {groups.map(([key, items]) => (
        <div key={key} className="min-w-0 space-y-2">
          <h3 className="text-sm font-semibold capitalize text-primary">{monthLabel(key)}</h3>
          <ul className="space-y-2">
            {items.map((entry) => (
              <li key={`${entry.kind}-${entry.id}`}>
                <TimelineRow entry={entry} />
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
              Copia privada de títulos, fechas y fotos de los resultados filtrados, hasta{" "}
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
