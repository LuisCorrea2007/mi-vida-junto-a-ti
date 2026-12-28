import { useState, useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarHeart, Check, Plus, Trash2, X, Clock, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useRealtime } from "@/hooks/use-realtime";
import { useProfiles } from "@/hooks/use-profiles";
import { notifyPartner } from "@/lib/notify";
import { EVENT_CATEGORIES, labelFor } from "@/lib/content";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { calendarDates, localDateKey, makeIcs, notifyAfterSave } from "@/lib/flow";

export const Route = createFileRoute("/_authenticated/calendario")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Citas — Nuestro Espacio" },
      { name: "description", content: "Calendario de citas, planes y aniversarios de la pareja." },
      { property: "og:title", content: "Citas — Nuestro Espacio" },
      { property: "og:description", content: "Planes y fechas importantes de los dos." },
    ],
  }),
  component: CalendarPage,
});

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];

function monthMatrix(year: number, month: number) {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = Array(offset).fill(null);
  for (let d = 1; d <= days; d++) {
    cells.push(`${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  return cells;
}

function Countdown({ targetDate, time }: { targetDate: string; time?: string | null }) {
  const [remaining, setRemaining] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });

  useEffect(() => {
    const calculate = () => {
      const target = new Date(`${targetDate}T${time || "23:59:00"}`);
      const now = new Date();
      const diff = target.getTime() - now.getTime();

      if (diff <= 0) {
        setRemaining({ days: 0, hours: 0, minutes: 0, seconds: 0 });
        return;
      }

      setRemaining({
        days: Math.floor(diff / (1000 * 60 * 60 * 24)),
        hours: Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)),
        minutes: Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60)),
        seconds: Math.floor((diff % (1000 * 60)) / 1000),
      });
    };

    calculate();
    const interval = setInterval(calculate, 1000);
    return () => clearInterval(interval);
  }, [targetDate, time]);

  return (
    <div className="flex items-center gap-2 text-sm">
      <Clock className="size-4 text-primary" />
      <span className="font-medium">
        {remaining.days}d {remaining.hours}h {remaining.minutes}m {remaining.seconds}s
      </span>
    </div>
  );
}

function CalendarPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data: profiles } = useProfiles();
  useRealtime("events", "event_responses");
  const today = new Date();
  const [cursor, setCursor] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState("todas");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    title: "",
    description: "",
    date: localDateKey(today),
    time: "",
    location: "",
    category: "romantica",
  });

  const {
    data: events,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["events"],
    refetchOnMount: "always",
    queryFn: async () => {
      const { data, error } = await supabase
        .from("events")
        .select(
          "id, title, description, date, time, location, category, user_id, countdown_enabled",
        )
        .order("date");
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: responses } = useQuery({
    queryKey: ["event-responses"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("event_responses")
        .select("id, event_id, user_id, response_status");
      if (error) throw error;
      return data ?? [];
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Sin sesión");
      if (!form.title.trim()) throw new Error("Ponle un título al plan");
      if (!form.date) throw new Error("Elige una fecha");
      const { error } = await supabase.from("events").insert({
        user_id: user.id,
        title: form.title.trim().slice(0, 140),
        description: form.description.slice(0, 2000) || null,
        date: form.date,
        time: form.time || null,
        location: form.location.slice(0, 160) || null,
        category: form.category,
      });
      if (error) throw error;
      const other = profiles?.find((p) => p.id !== user.id);
      if (other) {
        await notifyAfterSave(
          () =>
            notifyPartner({
              toUserId: other.id,
              type: "cita",
              title: "Nueva propuesta de cita",
              message: form.title.trim().slice(0, 140),
              link: "/calendario",
            }),
          () => toast.warning("Plan guardado, pero no se pudo enviar el aviso"),
        );
      }
    },
    onSuccess: () => {
      toast.success("Plan propuesto");
      setOpen(false);
      setForm({ ...form, title: "", description: "", time: "", location: "" });
      qc.invalidateQueries({ queryKey: ["events"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const respond = useMutation({
    mutationFn: async ({ eventId, status }: { eventId: string; status: string }) => {
      if (!user) return;
      const mine = responses?.find((r) => r.event_id === eventId && r.user_id === user.id);
      const result = mine
        ? await supabase
            .from("event_responses")
            .update({ response_status: status })
            .eq("id", mine.id)
        : await supabase
            .from("event_responses")
            .insert({ event_id: eventId, user_id: user.id, response_status: status });
      if (result.error) throw result.error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["event-responses"] });
      toast.success("Respuesta guardada");
    },
    onError: () => toast.error("No se pudo guardar tu respuesta"),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("events").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["events"] });
      toast.success("Plan eliminado");
    },
    onError: () => toast.error("Solo quien creó el plan puede eliminarlo"),
  });

  function exportToGoogleCalendar(event: Parameters<typeof makeIcs>[0]) {
    const { start, end } = calendarDates(event.date, event.time);
    const params = new URLSearchParams({
      action: "TEMPLATE",
      text: event.title,
      details: event.description || "",
      location: event.location || "",
      dates: start + "/" + end,
    });
    window.open(
      "https://calendar.google.com/calendar/render?" + params.toString(),
      "_blank",
      "noopener,noreferrer",
    );
  }
  function addToDeviceCalendar(event: Parameters<typeof makeIcs>[0]) {
    const blob = new Blob([makeIcs(event)], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "nuestro-plan.ics";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const cells = monthMatrix(cursor.y, cursor.m);
  const monthLabel = new Date(cursor.y, cursor.m, 1).toLocaleDateString("es", {
    month: "long",
    year: "numeric",
  });
  const todayStr = localDateKey(today);
  const dayEvents = (d: string) => (events ?? []).filter((e) => e.date === d);
  const listed = (
    selected ? dayEvents(selected) : (events ?? []).filter((e) => e.date >= todayStr)
  ).filter((e) => filter === "todas" || e.category === filter);

  const nextDate = (events ?? [])
    .filter((e) => new Date(`${e.date}T${e.time || "23:59:00"}`) > today)
    .sort((a, b) => `${a.date}${a.time ?? ""}`.localeCompare(`${b.date}${b.time ?? ""}`))[0];

  return (
    <div className="space-y-6">
      <header className="feature-header flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-primary">Nuestras citas</p>
          <h1 className="font-display text-3xl font-semibold">
            Los días que esperamos con ilusión
          </h1>
          <p className="text-sm text-muted-foreground">
            Propón un plan y deja que la cuenta regresiva haga latir el corazón más rápido.
          </p>
        </div>
        <Dialog
          open={open}
          onOpenChange={(value) => {
            if (value && selected) setForm((prev) => ({ ...prev, date: selected }));
            setOpen(value);
          }}
        >
          <DialogTrigger asChild>
            <Button className="rounded-full">
              <Plus className="mr-1 size-4" /> Proponer plan
            </Button>
          </DialogTrigger>
          <DialogContent presentation="sheet">
            <DialogHeader>
              <DialogTitle className="font-display">Nuevo plan</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="et">Título</Label>
                <Input
                  id="et"
                  maxLength={140}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="ed">Fecha</Label>
                  <Input
                    id="ed"
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="eh">Hora</Label>
                  <Input
                    id="eh"
                    type="time"
                    value={form.time}
                    onChange={(e) => setForm({ ...form, time: e.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="el">Lugar</Label>
                <Input
                  id="el"
                  maxLength={160}
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Categoría</Label>
                <Select
                  value={form.category}
                  onValueChange={(v) => setForm({ ...form, category: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EVENT_CATEGORIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edesc">Detalles</Label>
                <Textarea
                  id="edesc"
                  rows={3}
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
                Proponer
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </header>

      {nextDate && (
        <section className="surface warm-gradient animate-fade-up flex flex-wrap items-center justify-between gap-4 p-6">
          <div>
            <p className="text-xs uppercase tracking-[0.25em] text-gold">Nuestra próxima cita</p>
            <p className="mt-2 font-display text-2xl font-semibold">{nextDate.title}</p>
            <p className="text-sm text-muted-foreground">
              {new Date(`${nextDate.date}T00:00:00`).toLocaleDateString("es", {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
              {nextDate.time ? ` · ${nextDate.time.slice(0, 5)}` : ""}
              {nextDate.location ? ` · ${nextDate.location}` : ""}
            </p>
          </div>
          <Countdown targetDate={nextDate.date} time={nextDate.time} />
        </section>
      )}

      <section className="calendar-board surface p-5">
        <div className="flex items-center justify-between">
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              setCursor(({ y, m }) => (m === 0 ? { y: y - 1, m: 11 } : { y, m: m - 1 }))
            }
          >
            Anterior
          </Button>
          <div className="flex flex-col items-center">
            <p
              key={monthLabel}
              className="font-display text-lg font-semibold calendar-month flow-reveal"
            >
              {monthLabel}
            </p>
            <button
              className="text-xs text-primary hover:underline"
              onClick={() => {
                setCursor({ y: today.getFullYear(), m: today.getMonth() });
                setSelected(null);
              }}
            >
              Ir a hoy
            </button>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              setCursor(({ y, m }) => (m === 11 ? { y: y + 1, m: 0 } : { y, m: m + 1 }))
            }
          >
            Siguiente
          </Button>
        </div>
        <div className="mt-4 grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">
          {WEEKDAYS.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div key={monthLabel} className="mt-1 grid grid-cols-7 gap-1 flow-reveal">
          {cells.map((d, i) =>
            d === null ? (
              <span key={`e${i}`} />
            ) : (
              <button
                key={d}
                aria-pressed={selected === d}
                aria-label={new Date(`${d}T00:00:00`).toLocaleDateString("es", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
                onClick={() => setSelected(selected === d ? null : d)}
                className={cn(
                  "calendar-day flex aspect-square flex-col items-center justify-center rounded-lg text-sm transition-colors hover:bg-accent",
                  d === todayStr && "border border-primary",
                  selected === d && "bg-primary text-primary-foreground",
                )}
              >
                {Number(d.slice(-2))}
                {dayEvents(d).length > 0 && (
                  <span
                    className={cn(
                      "mt-0.5 size-1.5 rounded-full",
                      selected === d ? "bg-primary-foreground" : "bg-primary",
                    )}
                  />
                )}
              </button>
            ),
          )}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-semibold">
            {selected
              ? new Date(`${selected}T00:00:00`).toLocaleDateString("es", {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                })
              : "Próximos planes"}
          </h2>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              {listed.length} {listed.length === 1 ? "plan" : "planes"}
            </span>
            <Select value={filter} onValueChange={setFilter}>
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas</SelectItem>
                {EVENT_CATEGORIES.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {isError ? (
          <div role="alert" className="surface p-5">
            No se pudieron cargar los planes.{" "}
            <Button variant="outline" onClick={() => refetch()}>
              Reintentar
            </Button>
          </div>
        ) : isLoading ? (
          <Skeleton className="h-24 rounded-2xl" />
        ) : listed.length === 0 ? (
          <div className="surface flex flex-col items-center gap-2 p-8 text-center sm:p-12">
            <CalendarHeart className="size-7 text-primary" />
            <p className="text-sm text-muted-foreground">No hay planes en esta selección.</p>
            <Button
              variant="outline"
              onClick={() => {
                setForm((prev) => ({ ...prev, date: selected || todayStr }));
                setOpen(true);
              }}
            >
              Proponer un plan
            </Button>
          </div>
        ) : (
          listed.map((e) => {
            const mine = responses?.find((r) => r.event_id === e.id && r.user_id === user?.id);
            return (
              <article
                key={e.id}
                id={e.id}
                className="surface animate-fade-up p-5 target:ring-2 target:ring-primary"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">{labelFor(EVENT_CATEGORIES, e.category)}</Badge>
                  <span className="text-xs text-muted-foreground">
                    {new Date(`${e.date}T00:00:00`).toLocaleDateString("es", {
                      day: "numeric",
                      month: "long",
                    })}
                    {e.time ? ` · ${e.time}` : ""}
                    {e.location ? ` · ${e.location}` : ""}
                  </span>
                  {e.user_id === user?.id && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="ml-auto"
                      aria-label="Eliminar plan"
                      onClick={() => remove.mutate(e.id)}
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  )}
                </div>
                <h3 className="mt-2 font-display text-lg font-semibold">{e.title}</h3>
                {e.description && (
                  <p className="mt-1 text-sm text-muted-foreground">{e.description}</p>
                )}
                {/* Cuenta regresiva para eventos futuros */}
                {new Date(`${e.date}T${e.time || "00:00:00"}`) > new Date() &&
                  e.countdown_enabled !== false && (
                    <div className="mt-2">
                      <Countdown targetDate={e.date} time={e.time} />
                    </div>
                  )}
                {/* Botones de calendario */}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => exportToGoogleCalendar(e)}
                  >
                    <ExternalLink className="mr-1 size-4" /> Google Calendar
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => addToDeviceCalendar(e)}
                  >
                    <CalendarHeart className="mr-1 size-4" /> Descargar .ics
                  </Button>
                </div>
                {e.user_id !== user?.id && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant={mine?.response_status === "aceptada" ? "default" : "outline"}
                      className="rounded-full"
                      disabled={respond.isPending}
                      aria-pressed={mine?.response_status === "aceptada"}
                      onClick={() => respond.mutate({ eventId: e.id, status: "aceptada" })}
                    >
                      <Check className="mr-1 size-4" /> Acepto
                    </Button>
                    <Button
                      size="sm"
                      variant={mine?.response_status === "rechazada" ? "default" : "outline"}
                      className="rounded-full"
                      disabled={respond.isPending}
                      aria-pressed={mine?.response_status === "rechazada"}
                      onClick={() => respond.mutate({ eventId: e.id, status: "rechazada" })}
                    >
                      <X className="mr-1 size-4" /> Ahora no
                    </Button>
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
