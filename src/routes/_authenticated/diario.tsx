import { localDateKey } from "@/lib/flow";
import { calendarAge, formatMemoryDate, milestonePatch } from "@/lib/memory-edit";
import { normalizeSearch } from "@/lib/lumen";
import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Heart, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useCouple } from "@/hooks/use-couple";
import { useRealtime } from "@/hooks/use-realtime";
import { DAILY_QUESTIONS, pickOfTheDay } from "@/lib/content";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/diario")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Diario — Nuestro Espacio" },
      { name: "description", content: "Línea de tiempo con los hitos importantes de la relación." },
      { property: "og:title", content: "Diario — Nuestro Espacio" },
      { property: "og:description", content: "Los momentos que marcaron la relación." },
    ],
  }),
  component: DiaryPage,
});

type Version = { id: string; user_id: string; updated_at: string };

function DiaryPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  useRealtime("milestones", "couple_members");
  const membership = useCouple(user?.id, true);
  const partnerId = membership.isSuccess ? membership.data.partnerId : null;
  const ready =
    !!user &&
    membership.isSuccess &&
    membership.isFetchedAfterMount &&
    membership.fetchStatus === "idle";
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Version | null>(null);
  const [deleting, setDeleting] = useState<(Version & { title: string }) | null>(null);
  const [query, setQuery] = useState("");
  const [yearFilter, setYearFilter] = useState("todos");
  const [order, setOrder] = useState<"recientes" | "antiguos">("recientes");
  const [form, setForm] = useState({
    title: "",
    description: "",
    date: localDateKey(new Date()),
  });

  const {
    data: storedMilestones,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["milestones", "diary", user?.id, partnerId],
    enabled: ready,
    refetchOnMount: "always",
    queryFn: async ({ signal }) => {
      if (!user) return [];
      const { data, error } = await supabase
        .from("milestones")
        .select("id, title, description, date, user_id, updated_at")
        .in("user_id", partnerId ? [user.id, partnerId] : [user.id])
        .order("date", { ascending: false })
        .abortSignal(signal);
      if (error) throw error;
      return data ?? [];
    },
  });

  const milestones = ready && !isError ? storedMilestones : undefined;

  const create = useMutation({
    mutationFn: async () => {
      if (!user || !ready) throw new Error("Verifica tu sesión y espacio primero");
      const patch = milestonePatch(form);
      if (editing) {
        if (editing.user_id !== user.id) throw new Error("Solo quien lo añadió puede editarlo");
        const { data, error } = await supabase
          .from("milestones")
          .update({
            ...patch,
            updated_at: new Date(
              Math.max(Date.now(), Date.parse(editing.updated_at) + 1),
            ).toISOString(),
          })
          .eq("id", editing.id)
          .eq("user_id", user.id)
          .eq("updated_at", editing.updated_at)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data) {
          void qc.invalidateQueries({ queryKey: ["milestones"] });
          throw new Error("El momento cambió o ya no está disponible. Cierra y vuelve a abrirlo.");
        }
      } else {
        const { error } = await supabase.from("milestones").insert({ user_id: user.id, ...patch });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success(editing ? "Momento actualizado" : "Momento guardado");
      setEditing(null);
      setOpen(false);
      setForm({ title: "", description: "", date: localDateKey(new Date()) });
      qc.invalidateQueries({ queryKey: ["milestones"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async (target: Version) => {
      if (!ready || !user || target.user_id !== user.id)
        throw new Error("Solo quien lo añadió puede eliminarlo");
      const { data, error } = await supabase
        .from("milestones")
        .delete()
        .eq("id", target.id)
        .eq("user_id", user.id)
        .eq("updated_at", target.updated_at)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        void qc.invalidateQueries({ queryKey: ["milestones"] });
        throw new Error("El momento cambió o ya no está disponible. Revisa el diario de nuevo.");
      }
    },
    onSuccess: () => {
      toast.success("Momento eliminado");
      setDeleting(null);
      void qc.invalidateQueries({ queryKey: ["milestones"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function resetForm() {
    setEditing(null);
    setForm({ title: "", description: "", date: localDateKey(new Date()) });
  }

  const years = useMemo(
    () =>
      Array.from(new Set((milestones ?? []).map((m) => m.date.slice(0, 4))))
        .sort()
        .reverse(),
    [milestones],
  );

  const visible = useMemo(() => {
    let list = [...(milestones ?? [])];
    if (yearFilter !== "todos") list = list.filter((m) => m.date.startsWith(yearFilter));
    const q = normalizeSearch(query);
    if (q) {
      list = list.filter((m) => normalizeSearch(`${m.title} ${m.description ?? ""}`).includes(q));
    }
    list.sort((a, b) =>
      order === "recientes" ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date),
    );
    return list;
  }, [milestones, yearFilter, query, order]);
  const today = new Date();
  const todayKey = localDateKey(today).slice(5, 10);
  const onThisDay = (milestones ?? []).filter(
    (m) => m.date.slice(5, 10) === todayKey && Number(m.date.slice(0, 4)) < today.getFullYear(),
  );
  const ago = (iso: string) => calendarAge(iso, localDateKey(today));

  return (
    <div className="space-y-6">
      <header className="feature-header flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-primary">Nuestro diario</p>
          <h1 className="font-display text-3xl font-semibold">
            Cada capítulo que escribimos juntos
          </h1>
          <p className="text-sm text-muted-foreground">
            Lo que vivimos no se pierde: se guarda aquí, con la fecha exacta en que el corazón lo
            supo.
          </p>
        </div>
        <Dialog
          open={open && ready}
          onOpenChange={(value) => {
            if (create.isPending) return;
            if (!value) resetForm();
            setOpen(value);
          }}
        >
          <DialogTrigger asChild>
            <Button className="rounded-full" onClick={resetForm} disabled={!ready}>
              <Plus className="mr-1 size-4" /> Añadir momento
            </Button>
          </DialogTrigger>
          <DialogContent presentation="sheet" className="grid-cols-1 min-w-0">
            <DialogHeader className="min-w-0 pr-[clamp(36px,3rem,64px)] text-left sm:text-left">
              <DialogTitle className="font-display min-w-0 [overflow-wrap:anywhere]">
                {editing ? "Editar momento" : "Nuevo momento"}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="mt">¿Qué pasó?</Label>
                <Input
                  id="mt"
                  maxLength={140}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="md">Fecha</Label>
                <Input
                  id="md"
                  type="date"
                  value={form.date}
                  onChange={(e) => setForm({ ...form, date: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="mdesc">Cómo lo recuerdan</Label>
                <Textarea
                  id="mdesc"
                  rows={4}
                  maxLength={2000}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>
            </div>
            <DialogFooter className="min-w-0 gap-2">
              <Button
                className="h-auto min-h-11 min-w-0 max-w-full whitespace-normal break-words rounded-full"
                disabled={create.isPending || !form.title.trim() || !form.date}
                onClick={() => create.mutate()}
              >
                {editing ? "Guardar cambios" : "Guardar"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog
          open={!!deleting && ready}
          onOpenChange={(value) => {
            if (!value && !remove.isPending) setDeleting(null);
          }}
        >
          <DialogContent presentation="sheet" className="grid-cols-1 min-w-0">
            <DialogHeader className="min-w-0 pr-[clamp(36px,3rem,64px)] text-left sm:text-left">
              <DialogTitle className="min-w-0 [overflow-wrap:anywhere]">
                ¿Eliminar este momento?
              </DialogTitle>
            </DialogHeader>
            <p className="min-w-0 [overflow-wrap:anywhere]">
              Se eliminará «{deleting?.title}» del diario de ambos. No se puede deshacer.
            </p>
            <DialogFooter className="min-w-0 gap-2">
              <Button
                variant="outline"
                className="h-auto min-h-11 min-w-0 max-w-full whitespace-normal"
                disabled={remove.isPending}
                onClick={() => setDeleting(null)}
              >
                Cancelar
              </Button>
              <Button
                variant="destructive"
                className="h-auto min-h-11 min-w-0 max-w-full whitespace-normal break-words"
                disabled={remove.isPending}
                onClick={() => deleting && remove.mutate(deleting)}
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">Eliminar definitivamente</span>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </header>

      {onThisDay.length > 0 && (
        <section className="surface warm-gradient animate-fade-up p-6">
          <p className="text-xs uppercase tracking-[0.25em] text-gold">Un día como hoy</p>
          <ul className="mt-3 space-y-2">
            {onThisDay.map((m) => (
              <li key={m.id} className="font-display text-lg">
                {m.title} <span className="text-sm text-muted-foreground">· {ago(m.date)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="surface p-6 text-center">
        <p className="text-xs uppercase tracking-[0.25em] text-primary">
          Para conversar esta noche
        </p>
        <p className="mt-3 font-display text-xl">{pickOfTheDay(DAILY_QUESTIONS, 3)}</p>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar momento…"
          className="max-w-xs rounded-full"
        />
        <div className="flex flex-wrap gap-2">
          {["todos", ...years].map((y) => (
            <button
              key={y}
              onClick={() => setYearFilter(y)}
              className={
                yearFilter === y
                  ? "rounded-full border border-primary bg-primary/15 px-4 py-1.5 text-xs font-medium text-primary"
                  : "rounded-full border border-border px-4 py-1.5 text-xs text-muted-foreground hover:bg-accent"
              }
            >
              {y === "todos" ? "Todos" : y}
            </button>
          ))}
        </div>
        <Button
          variant="outline"
          className="rounded-full"
          onClick={() => setOrder(order === "recientes" ? "antiguos" : "recientes")}
        >
          {order === "recientes" ? "Más recientes" : "Desde el inicio"}
        </Button>
        <p className="text-xs text-muted-foreground">
          {visible.length} {visible.length === 1 ? "momento" : "momentos"}
        </p>
      </div>

      {membership.isError || isError ? (
        <div role="alert" className="surface p-5">
          No se pudo cargar el diario.{" "}
          <Button
            variant="outline"
            onClick={() => {
              void membership.refetch();
              void refetch();
            }}
          >
            Reintentar
          </Button>
        </div>
      ) : isLoading || !ready ? (
        <Skeleton className="h-40 rounded-2xl" />
      ) : !visible.length ? (
        <div className="surface flex flex-col items-center gap-3 p-14 text-center">
          <Heart className="size-8 text-primary" />
          <p className="font-display text-xl">
            {query.trim() || yearFilter !== "todos"
              ? "No encontramos momentos con esos filtros"
              : "Su historia empieza aquí"}
          </p>
          <p className="text-sm text-muted-foreground">
            {query.trim() || yearFilter !== "todos"
              ? "Prueba otra búsqueda o cambia el año."
              : "Añadan el primer día, el primer viaje, el primer “te quiero”."}
          </p>
        </div>
      ) : (
        <ol className="relative space-y-6 border-l border-border pl-6">
          {visible.map((m) => (
            <li
              key={m.id}
              id={m.id}
              className="animate-fade-up relative scroll-mt-24 target:ring-2 target:ring-primary"
            >
              <span className="absolute -left-[31px] top-2 size-3 rounded-full bg-primary ring-4 ring-background" />
              <div className="timeline-memory surface p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 break-words">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">
                      {formatMemoryDate(m.date)}
                      <span className="ml-2 normal-case text-primary">{ago(m.date)}</span>
                    </p>
                    <h2 className="mt-1 font-display text-xl font-semibold">{m.title}</h2>
                  </div>
                  {m.user_id === user?.id && (
                    <div className="flex flex-wrap gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Editar momento"
                        onClick={() => {
                          setEditing(m);
                          setForm({
                            title: m.title,
                            description: m.description ?? "",
                            date: m.date,
                          });
                          setOpen(true);
                        }}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Eliminar momento"
                        disabled={remove.isPending}
                        onClick={() => setDeleting(m)}
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </div>
                  )}
                </div>
                {m.description && (
                  <p className="mt-2 break-words whitespace-pre-wrap text-sm text-muted-foreground">
                    {m.description}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
