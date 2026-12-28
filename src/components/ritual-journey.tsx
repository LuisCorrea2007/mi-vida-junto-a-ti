import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CalendarDays,
  Check,
  ChevronDown,
  Heart,
  History,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useRealtime } from "@/hooks/use-realtime";
import { celebrate } from "@/lib/celebrate";
import { notifySaved } from "@/lib/notify";
import { ritualPeriod } from "@/lib/ritual-period";
import {
  decodeRitualScope,
  groupRitualHistory,
  ritualCurrentStatus,
  ritualHistoryWindow,
  ritualMarkRequest,
  ritualSearchFilter,
  type RitualMark,
  type RitualScope,
} from "@/lib/ritual-history";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const api = supabase as unknown as SupabaseClient;
const PAGE = 20;
type Ritual = {
  id: string;
  user_id: string;
  title: string;
  detail: string | null;
  cadence: string;
  created_at: string;
};
const emptyForm = { title: "", detail: "", cadence: "daily" };
const dateLabel = new Intl.DateTimeFormat("es", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const displayDate = (value: string) => dateLabel.format(new Date(value + "T00:00:00Z"));
// Stable non-private heading in loading, offline/error and verified scope.
function RitualHeader({ onNew, unpaired = false }: { onNew?: () => void; unpaired?: boolean }) {
  return (
    <header className="feature-header surface warm-gradient space-y-4 p-5 sm:p-8">
      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-primary">
        <Heart className="size-4 shrink-0" aria-hidden="true" /> Elegirnos en lo cotidiano
      </p>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
            Nuestros rituales
          </h1>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">
            Pequeños hábitos que queremos volver a vivir, cada uno a su ritmo.
          </p>
        </div>
        {onNew && (
          <Button className="h-auto min-h-11 whitespace-normal" onClick={onNew}>
            <Plus aria-hidden="true" /> Nuevo ritual
          </Button>
        )}
      </div>
      {onNew && unpaired && (
        <p className="text-sm text-muted-foreground">
          Puedes registrar tus momentos. Cuando tengas una pareja vinculada, podrán ver sus marcas
          compartidas.
        </p>
      )}
    </header>
  );
}
export function RitualJourney() {
  const { user, loading } = useAuth(),
    uid = user?.id ?? "";
  useRealtime("couple_members");
  const qc = useQueryClient();
  const scope = useQuery({
    queryKey: ["couple_members", "ritual-authority", uid],
    enabled: !!uid,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("couple_members")
        .select("couple_id,user_id")
        .abortSignal(signal);
      if (error) throw error;
      const result = decodeRitualScope(data, uid);
      if (!result) throw Error("No se pudo verificar el vínculo");
      return result;
    },
    refetchOnMount: "always",
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
    staleTime: 0,
    retry: 1,
  });
  useEffect(() => {
    if (!scope.isFetchedAfterMount || !scope.isSuccess || !scope.data) return;
    const assigned = scope.data;
    qc.removeQueries({
      predicate: (q) => {
        const [table, owner, cid, partner] = q.queryKey;
        return (
          (table === "couple_rituals" || table === "ritual_completions") &&
          owner === uid &&
          (cid !== assigned.coupleId || partner !== assigned.partnerId)
        );
      },
    });
  }, [
    qc,
    uid,
    scope.isFetchedAfterMount,
    scope.isSuccess,
    scope.data?.coupleId,
    scope.data?.partnerId,
  ]);
  if (loading || !uid || (!scope.isFetchedAfterMount && !scope.isError && !scope.isPaused))
    return (
      <div className="min-w-0 space-y-5">
        <RitualHeader />
        <section role="status" aria-busy="true" className="surface p-5">
          Preparando nuestros rituales…
        </section>
      </div>
    );
  if (scope.isError || scope.isPaused || !scope.data)
    return (
      <div className="min-w-0 space-y-5">
        <RitualHeader />
        <section className="surface space-y-3 p-5">
          <p role="alert">
            No pudimos comprobar tu vínculo. Protegemos sus marcas mientras se recupera la conexión.
          </p>
          <Button variant="outline" onClick={() => void scope.refetch()}>
            Reintentar
          </Button>
        </section>
      </div>
    );
  const current = scope.data;
  return (
    <ScopedRituals
      key={JSON.stringify([current.uid, current.coupleId, current.partnerId])}
      scope={current}
    />
  );
}
function ScopedRituals({ scope }: { scope: RitualScope }) {
  const qc = useQueryClient();
  const { uid, coupleId, partnerId } = scope;
  const actors = useMemo(() => (partnerId ? [uid, partnerId] : [uid]), [uid, partnerId]);
  const ritualKey = useMemo(
    () => ["couple_rituals", uid, coupleId, partnerId] as const,
    [uid, coupleId, partnerId],
  );
  const markKey = useMemo(
    () => ["ritual_completions", uid, coupleId, partnerId] as const,
    [uid, coupleId, partnerId],
  );
  useRealtime("couple_rituals", "ritual_completions");
  const [now, setNow] = useState(() => new Date()),
    [form, setForm] = useState(emptyForm),
    [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [search, setSearch] = useState(""),
    [queryText, setQueryText] = useState("");
  const [filter, setFilter] = useState<"all" | "mine" | "daily" | "weekly">("all"),
    [page, setPage] = useState(0);
  const [historyId, setHistoryId] = useState<string | null>(null),
    [deleteId, setDeleteId] = useState<string | null>(null);
  const lock = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = setInterval(tick, 30_000);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      setQueryText(search.trim());
      setPage(0);
    }, 200);
    return () => clearTimeout(t);
  }, [search]);
  const list = useQuery({
    queryKey: [...ritualKey, page, queryText, filter],
    refetchInterval: 10000,
    refetchIntervalInBackground: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    staleTime: 0,
    retry: 1,
    queryFn: async ({ signal }) => {
      let q = supabase
        .from("couple_rituals")
        .select("id,user_id,title,detail,cadence,created_at")
        .in("user_id", actors);
      if (filter === "mine") q = q.eq("user_id", uid);
      if (filter === "daily" || filter === "weekly") q = q.eq("cadence", filter);
      const searchFilter = ritualSearchFilter(queryText);
      if (searchFilter) q = q.or(searchFilter);
      const { data, error } = await q
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(page * PAGE, page * PAGE + PAGE)
        .abortSignal(signal);
      if (error) throw error;
      return (data ?? []) as Ritual[];
    },
  });
  const rows = (list.data ?? []).slice(0, PAGE);
  const ids = rows.map((r) => r.id).sort();
  const daily = ritualPeriod("daily", now),
    weekly = ritualPeriod("weekly", now);
  const marks = useQuery({
    queryKey: [...markKey, "current", ids, daily, weekly],
    enabled: !!ids.length && list.isFetchedAfterMount && !list.isError && !list.isPaused,
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    staleTime: 0,
    retry: 1,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("ritual_completions")
        .select("ritual_id,user_id,period")
        .in("ritual_id", ids)
        .in("user_id", actors)
        .in("period", [...new Set([daily, weekly])])
        .abortSignal(signal);
      if (error) throw error;
      return (data ?? []) as RitualMark[];
    },
  });
  const marksReady = marks.isFetchedAfterMount && !marks.isError && !marks.isPaused;
  const currentMarks = marksReady ? (marks.data ?? []) : [];
  const sharedCount = partnerId
    ? rows.filter((r) => {
        const x = ritualCurrentStatus(currentMarks, r.id, scope, r.cadence, now);
        return x.mine && x.partner;
      }).length
    : 0;
  const myCount = rows.filter(
    (r) => ritualCurrentStatus(currentMarks, r.id, scope, r.cadence, now).mine,
  ).length;
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ritualKey }),
      qc.invalidateQueries({ queryKey: markKey }),
    ]);
  };
  const reset = () => {
    setForm(emptyForm);
    setEditing(null);
    setOpen(false);
  };
  function begin(r?: Ritual) {
    setEditing(r?.id ?? null);
    setForm(r ? { title: r.title, detail: r.detail ?? "", cadence: r.cadence } : emptyForm);
    setOpen(true);
    setDeleteId(null);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (lock.current || !form.title.trim() || !["daily", "weekly"].includes(form.cadence)) return;
    lock.current = true;
    setBusy(true);
    try {
      const payload = {
        title: form.title.trim().slice(0, 160),
        detail: form.detail.trim().slice(0, 3000),
        cadence: form.cadence,
      };
      const result = editing
        ? await supabase
            .from("couple_rituals")
            .update(payload)
            .eq("id", editing)
            .eq("user_id", uid)
            .select("id")
            .maybeSingle()
        : await supabase
            .from("couple_rituals")
            .insert({ id: crypto.randomUUID(), user_id: uid, ...payload })
            .select("id")
            .maybeSingle();
      if (result.error || !result.data) throw Error("No se confirmó el guardado");
      if (!alive.current) return;
      const created = !editing;
      reset();
      if (created) setPage(0);
      toast.success("Ritual guardado");
      await refresh();
      if (created && partnerId && alive.current)
        void notifySaved({
          toUserId: partnerId,
          type: "care",
          title: "Un nuevo ritual para los dos",
          message: null,
          link: "/rituales",
        });
    } catch {
      if (alive.current) {
        toast.error(
          "No se confirmó el guardado. Revisa la lista antes de volver a intentarlo; conservamos tu texto.",
        );
        void refresh();
      }
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function remove(r: Ritual) {
    if (lock.current || deleteId !== r.id || r.user_id !== uid) return;
    lock.current = true;
    setBusy(true);
    try {
      const { data, error } = await supabase
        .from("couple_rituals")
        .delete()
        .eq("id", r.id)
        .eq("user_id", uid)
        .select("id")
        .maybeSingle();
      if (error || !data) throw Error("No se confirmó");
      if (alive.current) {
        setDeleteId(null);
        if (historyId === r.id) setHistoryId(null);
        toast.success("Ritual eliminado");
        await refresh();
      }
    } catch {
      if (alive.current) {
        toast.error("No se confirmó la eliminación. Actualiza la lista.");
        void refresh();
      }
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function setMark(r: Ritual, done: boolean, renderedPeriod: string) {
    if (lock.current || !marksReady) return;
    const clickDate = new Date();
    if (ritualPeriod(r.cadence, clickDate) !== renderedPeriod) {
      setNow(clickDate);
      toast.info("Cambió el período. Revisa tu marca antes de continuar.");
      return;
    }
    const request = ritualMarkRequest(r, scope, done, clickDate);
    if (!request) {
      toast.error("El ritual ya no está disponible.");
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      const { data, error } = await api.rpc("ne_set_ritual_completion_v1", request);
      if (error || typeof data !== "boolean" || data !== done) throw Error("No se confirmó");
      if (alive.current) {
        if (done) celebrate(12);
        toast.success(done ? "Marca registrada" : "Marca deshecha");
      }
    } catch {
      if (alive.current)
        toast.error(
          "No se confirmó la marca. Actualizamos el estado; no se reintentará automáticamente.",
        );
    } finally {
      if (alive.current) {
        await qc.invalidateQueries({ queryKey: markKey });
        if (alive.current) setBusy(false);
      }
      lock.current = false;
    }
  }
  return (
    <div className="space-y-5 min-w-0">
      <RitualHeader onNew={() => begin()} unpaired={!partnerId} />
      {!!rows.length && list.isFetchedAfterMount && !list.isError && !list.isPaused && (
        <section
          aria-label="Resumen del período actual"
          className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2"
        >
          <div className="surface p-4">
            <p className="text-xs font-medium text-muted-foreground">Mis marcas · página actual</p>
            <p className="mt-1 font-display text-3xl tabular-nums">
              {marksReady ? myCount : "—"}{" "}
              <span className="text-base text-muted-foreground">de {rows.length}</span>
            </p>
          </div>
          {partnerId && (
            <div className="surface p-4">
              <p className="text-xs font-medium text-muted-foreground">
                Vividos por ambos · página actual
              </p>
              <p className="mt-1 font-display text-3xl tabular-nums">
                {marksReady ? sharedCount : "—"}{" "}
                <span className="text-base text-muted-foreground">de {rows.length}</span>
              </p>
            </div>
          )}
        </section>
      )}
      {open && (
        <form className="surface grid min-w-0 gap-4 p-4 sm:p-6" onSubmit={save}>
          <div className="flex items-start justify-between gap-3">
            <h2 className="font-display text-xl">
              {editing ? "Editar nuestro ritual" : "Un momento que merece repetirse"}
            </h2>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Cerrar formulario"
              onClick={reset}
            >
              <X />
            </Button>
          </div>
          <label className="grid min-w-0 gap-2 text-sm font-medium">
            Título
            <Input
              aria-label="Título"
              maxLength={160}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Desayunar sin prisas"
              required
            />
          </label>
          <label className="grid min-w-0 gap-2 text-sm font-medium">
            Detalle
            <Textarea
              aria-label="Detalle"
              maxLength={3000}
              value={form.detail}
              onChange={(e) => setForm({ ...form, detail: e.target.value })}
              placeholder="Cómo queremos vivir este momento"
            />
          </label>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Frecuencia</legend>
            <div className="flex flex-wrap gap-2">
              {[
                { value: "daily", label: "Cada día" },
                { value: "weekly", label: "Cada semana" },
              ].map((v) => (
                <Button
                  type="button"
                  key={v.value}
                  variant={form.cadence === v.value ? "default" : "outline"}
                  aria-pressed={form.cadence === v.value}
                  onClick={() => setForm({ ...form, cadence: v.value })}
                  className="h-auto min-h-11 whitespace-normal"
                >
                  {v.label}
                </Button>
              ))}
            </div>
          </fieldset>
          <p className="text-xs text-muted-foreground">
            La frecuencia cambia los próximos períodos; no convertimos ni borramos sus marcas
            anteriores.
          </p>
          <Button type="submit" disabled={busy} className="h-auto min-h-11 whitespace-normal">
            {busy ? "Guardando…" : editing ? "Guardar cambios" : "Guardar para los dos"}
          </Button>
        </form>
      )}
      <section className="surface space-y-3 p-4 sm:p-5" aria-label="Buscar y filtrar rituales">
        <div className="relative min-w-0">
          <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
          <Input
            className="pl-9"
            aria-label="Buscar ritual"
            placeholder="Buscar título o detalle"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: "all", label: "De los dos" },
              { id: "mine", label: "Los míos" },
              { id: "daily", label: "Diarios" },
              { id: "weekly", label: "Semanales" },
            ] as const
          ).map((x) => (
            <Button
              key={x.id}
              size="sm"
              className="h-auto min-h-9 whitespace-normal"
              variant={filter === x.id ? "secondary" : "ghost"}
              aria-pressed={filter === x.id}
              onClick={() => {
                setFilter(x.id);
                setPage(0);
              }}
            >
              {x.label}
            </Button>
          ))}
        </div>
      </section>
      {list.isError || list.isPaused ? (
        <section className="surface space-y-2 p-4">
          <p role="alert">No pudimos cargar los rituales.</p>
          <Button variant="outline" onClick={() => void list.refetch()}>
            Reintentar
          </Button>
        </section>
      ) : !list.isFetchedAfterMount ? (
        <p role="status" className="surface p-4">
          Abriendo nuestro espacio…
        </p>
      ) : !rows.length ? (
        <section className="surface p-6 text-center">
          <Heart className="mx-auto mb-3 size-9 text-primary" aria-hidden="true" />
          <p>
            {search || filter !== "all"
              ? "No encontramos rituales para estos filtros."
              : "Todavía no han creado un ritual."}
          </p>
        </section>
      ) : (
        <>
          {(marks.isError || marks.isPaused) && (
            <section className="surface space-y-2 p-4">
              <p role="alert">
                No pudimos verificar las marcas. No se pueden modificar hasta actualizarlas.
              </p>
              <Button variant="outline" onClick={() => void marks.refetch()}>
                Reintentar marcas
              </Button>
            </section>
          )}
          <div className="grid gap-4 min-w-0 sm:grid-cols-2">
            {rows.map((r) => {
              const current = ritualCurrentStatus(currentMarks, r.id, scope, r.cadence, now),
                expanded = historyId === r.id;
              return (
                <article key={r.id} className="surface flex min-w-0 flex-col gap-4 p-4 sm:p-5">
                  <div className="flex items-start gap-3">
                    <span className="shrink-0 rounded-xl bg-primary/10 p-2 text-primary">
                      <Heart aria-hidden="true" className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-muted-foreground">
                        {r.user_id === uid ? "De mí para nosotros" : "De mi pareja"} ·{" "}
                        {r.cadence === "weekly" ? "Cada semana" : "Cada día"}
                      </p>
                      <h2 className="mt-1 break-words font-display text-xl">{r.title}</h2>
                    </div>
                  </div>
                  {r.detail && (
                    <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
                      {r.detail}
                    </p>
                  )}
                  <div className="space-y-2 rounded-xl border border-border/60 bg-background/55 p-3">
                    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
                      {r.cadence === "weekly" ? "Semana desde" : "Período"}{" "}
                      <time dateTime={current.period}>{displayDate(current.period)}</time>
                    </p>
                    {!marksReady ? (
                      <p role="status" className="text-sm">
                        Marcas por comprobar
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <span
                          className={`rounded-lg px-2 py-1 text-xs ${current.mine ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}
                        >
                          Tú: {current.mine ? "vivido" : "pendiente"}
                        </span>
                        {partnerId && (
                          <span
                            className={`rounded-lg px-2 py-1 text-xs ${current.partner ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}
                          >
                            Tu amor: {current.partner ? "vivido" : "pendiente"}
                          </span>
                        )}
                      </div>
                    )}
                    <Button
                      className="w-full h-auto min-h-11 whitespace-normal"
                      variant={current.mine ? "secondary" : "default"}
                      disabled={busy || !marksReady}
                      onClick={() => void setMark(r, !current.mine, current.period)}
                      aria-label={
                        current.mine
                          ? `Deshacer mi marca de ${r.title}`
                          : `${r.cadence === "weekly" ? "Lo viví esta semana" : "Lo viví hoy"}: ${r.title}`
                      }
                    >
                      <Check aria-hidden="true" />
                      {current.mine
                        ? "Deshacer mi marca"
                        : r.cadence === "weekly"
                          ? "Lo viví esta semana"
                          : "Lo viví hoy"}
                    </Button>
                  </div>
                  <Button
                    className="h-auto min-h-11 w-full whitespace-normal justify-between"
                    variant="outline"
                    aria-expanded={expanded}
                    aria-controls={`ritual-history-${r.id}`}
                    onClick={() => setHistoryId(expanded ? null : r.id)}
                  >
                    <span className="inline-flex items-center text-left gap-2">
                      <History aria-hidden="true" /> Historial de marcas
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={`transition-transform motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`}
                    />
                  </Button>
                  {expanded && <RitualHistory key={r.id} scope={scope} record={r} now={now} />}
                  {r.user_id === uid && (
                    <div className="mt-auto flex flex-wrap justify-end gap-2">
                      <Button
                        disabled={busy}
                        size="icon"
                        variant="ghost"
                        aria-label={`Editar ${r.title}`}
                        onClick={() => {
                          begin(r);
                          window.scrollTo({ top: 0, behavior: "auto" });
                        }}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        disabled={busy}
                        size="icon"
                        variant="ghost"
                        aria-label={`Eliminar ${r.title}`}
                        onClick={() => setDeleteId(r.id)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  )}
                  {deleteId === r.id && (
                    <div className="space-y-3 rounded-xl border border-destructive/30 p-3">
                      <p className="text-sm">
                        Eliminar este ritual también elimina sus marcas guardadas. ¿Continuar?
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          className="h-auto min-h-11 whitespace-normal"
                          variant="destructive"
                          disabled={busy}
                          onClick={() => void remove(r)}
                        >
                          Eliminar ritual
                        </Button>
                        <Button variant="outline" disabled={busy} onClick={() => setDeleteId(null)}>
                          Cancelar
                        </Button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
      {(page > 0 || (list.data?.length ?? 0) > PAGE) && (
        <nav
          aria-label="Páginas de rituales"
          className="flex flex-wrap items-center justify-center gap-3"
        >
          <Button
            variant="outline"
            disabled={!page || list.isFetching}
            onClick={() => {
              setPage((p) => p - 1);
              setHistoryId(null);
            }}
          >
            Anterior
          </Button>
          <span className="text-sm">Página {page + 1}</span>
          <Button
            variant="outline"
            disabled={(list.data?.length ?? 0) <= PAGE || list.isFetching}
            onClick={() => {
              setPage((p) => p + 1);
              setHistoryId(null);
            }}
          >
            Siguiente
          </Button>
        </nav>
      )}
    </div>
  );
}
function RitualHistory({ scope, record, now }: { scope: RitualScope; record: Ritual; now: Date }) {
  const window = ritualHistoryWindow(now),
    actors = scope.partnerId ? [scope.uid, scope.partnerId] : [scope.uid];
  const history = useQuery({
    queryKey: [
      "ritual_completions",
      scope.uid,
      scope.coupleId,
      scope.partnerId,
      "history",
      record.id,
      window.from,
      window.through,
    ],
    refetchInterval: 10000,
    refetchIntervalInBackground: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    staleTime: 0,
    retry: 1,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("ritual_completions")
        .select("ritual_id,user_id,period")
        .eq("ritual_id", record.id)
        .in("user_id", actors)
        .gte("period", window.from)
        .lte("period", window.through)
        .order("period", { ascending: false })
        .limit(61)
        .abortSignal(signal);
      if (error || (data?.length ?? 0) > 60) throw Error("No se pudo verificar historial");
      return groupRitualHistory((data ?? []) as RitualMark[], record.id, scope, window);
    },
  });
  const days =
    history.isFetchedAfterMount && !history.isError && !history.isPaused
      ? (history.data ?? [])
      : [];
  return (
    <section
      id={`ritual-history-${record.id}`}
      className="min-w-0 space-y-3 rounded-xl border border-border/60 bg-background/60 p-3 sm:p-4"
      aria-label={`Historial de ${record.title}`}
    >
      <div>
        <h3 className="font-semibold text-sm">Últimos 30 días</h3>
        <p className="text-xs text-muted-foreground">
          <time dateTime={window.from}>{displayDate(window.from)}</time> –{" "}
          <time dateTime={window.through}>{displayDate(window.through)}</time>
        </p>
      </div>
      <p className="text-xs text-muted-foreground">
        Fechas tal como se registraron. Si cambiaron la frecuencia, no se convierten las marcas
        anteriores.
      </p>
      {history.isError || history.isPaused ? (
        <div className="space-y-2">
          <p role="alert" className="text-sm">
            No se pudo comprobar el historial.
          </p>
          <Button size="sm" variant="outline" onClick={() => void history.refetch()}>
            Reintentar historial
          </Button>
        </div>
      ) : !history.isFetchedAfterMount ? (
        <p role="status" className="text-sm">
          Cargando marcas…
        </p>
      ) : !days.length ? (
        <p className="text-sm text-muted-foreground">No hay marcas registradas en estas fechas.</p>
      ) : (
        <ul className="space-y-2">
          {days.map((day) => (
            <li
              key={day.period}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-border/40 p-2 text-xs"
            >
              <time className="grow font-medium" dateTime={day.period}>
                {displayDate(day.period)}
              </time>
              {day.mine && (
                <span className="rounded-md bg-primary/10 px-2 py-1 text-primary">Tú</span>
              )}
              {scope.partnerId && day.partner && (
                <span className="rounded-md bg-primary/10 px-2 py-1 text-primary">Tu amor</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
