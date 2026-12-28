import { localDateKey } from "@/lib/flow";
import { normalizeSearch } from "@/lib/lumen";
import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Heart, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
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

function DiaryPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  useRealtime("milestones");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [yearFilter, setYearFilter] = useState("todos");
  const [order, setOrder] = useState<"recientes" | "antiguos">("recientes");
  const [form, setForm] = useState({
    title: "",
    description: "",
    date: localDateKey(new Date()),
  });

  const {
    data: milestones,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["milestones"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("milestones")
        .select("id, title, description, date, user_id")
        .order("date", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Sin sesión");
      if (!form.title.trim()) throw new Error("Ponle nombre al momento");
      if (!form.date) throw Error("Elige la fecha del recuerdo");
      const { error } = await supabase.from("milestones").insert({
        user_id: user.id,
        title: form.title.trim().slice(0, 140),
        description: form.description.slice(0, 2000) || null,
        date: form.date,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Momento guardado");
      setOpen(false);
      setForm({ title: "", description: "", date: localDateKey(new Date()) });
      qc.invalidateQueries({ queryKey: ["milestones"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("milestones").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["milestones"] }),
    onError: () => toast.error("Solo quien lo añadió puede eliminarlo"),
  });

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
  const ago = (iso: string) => {
    const days = Math.floor((today.getTime() - new Date(`${iso}T00:00:00`).getTime()) / 86_400_000);
    if (days < 0) return "Muy pronto";
    if (days === 0) return "Hoy mismo";
    if (days < 30) return `Hace ${days} ${days === 1 ? "día" : "días"}`;
    if (days < 365) {
      const m = Math.floor(days / 30);
      return `Hace ${m} ${m === 1 ? "mes" : "meses"}`;
    }
    const y = Math.floor(days / 365);
    return `Hace ${y} ${y === 1 ? "año" : "años"}`;
  };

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
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button className="rounded-full">
              <Plus className="mr-1 size-4" /> Añadir momento
            </Button>
          </DialogTrigger>
          <DialogContent presentation="sheet">
            <DialogHeader>
              <DialogTitle className="font-display">Nuevo momento</DialogTitle>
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
            <DialogFooter>
              <Button
                className="rounded-full"
                disabled={create.isPending || !form.title.trim() || !form.date}
                onClick={() => create.mutate()}
              >
                Guardar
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

      {isError ? (
        <div role="alert" className="surface p-5">
          No se pudo cargar el diario.{" "}
          <Button variant="outline" onClick={() => refetch()}>
            Reintentar
          </Button>
        </div>
      ) : isLoading ? (
        <Skeleton className="h-40 rounded-2xl" />
      ) : !visible.length ? (
        <div className="surface flex flex-col items-center gap-3 p-14 text-center">
          <Heart className="size-8 text-primary" />
          <p className="font-display text-xl">Su historia empieza aquí</p>
          <p className="text-sm text-muted-foreground">
            Añadan el primer día, el primer viaje, el primer “te quiero”.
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
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">
                      {new Date(`${m.date}T00:00:00`).toLocaleDateString("es", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                      <span className="ml-2 normal-case text-primary">{ago(m.date)}</span>
                    </p>
                    <h2 className="mt-1 font-display text-xl font-semibold">{m.title}</h2>
                  </div>
                  {m.user_id === user?.id && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Eliminar momento"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(m.id)}
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  )}
                </div>
                {m.description && (
                  <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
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
