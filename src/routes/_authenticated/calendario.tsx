import { useState, useEffect, useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarHeart,
  Check,
  Plus,
  Trash2,
  X,
  Clock,
  ExternalLink,
  Bell,
  Pencil,
  Repeat,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useRealtime } from "@/hooks/use-realtime";
import { useCouple } from "@/hooks/use-couple";
import { notifyPartner } from "@/lib/notify";
import { EVENT_CATEGORIES, labelFor } from "@/lib/content";
import { DatePlanner } from "@/components/date-planner";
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
import {
  occurrences,
  planWindow,
  recurrenceFor,
  RECURRENCES,
  REMINDERS,
  reminderDue,
  planCalendarIcs,
  type Recurrence,
  type EventPlan,
} from "@/lib/plans";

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

type PlanRow = EventPlan & {
  time: string | null;
  user_id: string;
  category: string;
  countdown_enabled: boolean;
  updated_at: string;
};

function CalendarPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data: couple } = useCouple(user?.id);
  useRealtime("events", "event_responses");
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setToday(new Date());
    const clock = setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(clock);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const [cursor, setCursor] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState("todas");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<PlanRow | null>(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    date: localDateKey(today),
    time: "",
    location: "",
    category: "romantica",
    recurrence: "none" as Recurrence | "legacy",
    reminder: "0",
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
          "id, title, description, date, time, location, category, user_id, countdown_enabled, is_recurring, recurrence_rule, reminder_minutes, updated_at",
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
      const payload = {
        title: form.title.trim().slice(0, 140),
        description: form.description.slice(0, 2000) || null,
        date: form.date,
        time: form.time || null,
        location: form.location.slice(0, 160) || null,
        category: form.category,
        is_recurring:
          form.recurrence === "legacy"
            ? Boolean(editing?.is_recurring)
            : form.recurrence !== "none",
        recurrence_rule:
          form.recurrence === "legacy"
            ? (editing?.recurrence_rule ?? null)
            : form.recurrence === "none"
              ? null
              : form.recurrence,
        reminder_minutes:
          form.reminder === "legacy"
            ? (editing?.reminder_minutes ?? null)
            : form.time && Number(form.reminder) > 0
              ? Number(form.reminder)
              : null,
      };
      if (editing) {
        const { data, error } = await supabase
          .from("events")
          .update(payload)
          .eq("id", editing.id)
          .eq("user_id", user.id)
          .eq("updated_at", editing.updated_at)
          .select("id")
          .maybeSingle();
        if (error || !data)
          throw new Error("El plan cambió o no se pudo guardar. Abre la edición de nuevo.");
        return "edited";
      }
      const { error } = await supabase.from("events").insert({ user_id: user.id, ...payload });
      if (error) throw error;
      const partnerId = couple?.partnerId;
      if (partnerId) {
        await notifyAfterSave(
          () =>
            notifyPartner({
              toUserId: partnerId,
              type: "cita",
              title: "Nueva propuesta de cita",
              message: form.title.trim().slice(0, 140),
              link: "/calendario",
            }),
          () => toast.warning("Plan guardado, pero no se pudo enviar el aviso"),
        );
      }
      return "created";
    },
    onSuccess: (result) => {
      toast.success(result === "edited" ? "Cambios guardados" : "Plan propuesto");
      setOpen(false);
      setEditing(null);
      setForm({
        title: "",
        description: "",
        time: "",
        location: "",
        date: selected || localDateKey(today),
        category: "romantica",
        recurrence: "none",
        reminder: "0",
      });
      qc.invalidateQueries({ queryKey: ["events"] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
      void qc.invalidateQueries({ queryKey: ["events"] });
    },
  });

  const respond = useMutation({
    mutationFn: async ({ eventId, status }: { eventId: string; status: string }) => {
      if (!user) return;
      const { error } = await supabase
        .from("event_responses")
        .upsert(
          { event_id: eventId, user_id: user.id, response_status: status },
          { onConflict: "event_id,user_id" },
        );
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["event-responses"] });
      toast.success("Respuesta guardada");
    },
    onError: () => toast.error("No se pudo guardar tu respuesta"),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase
        .from("events")
        .delete()
        .eq("id", id)
        .eq("user_id", user!.id)
        .select("id")
        .maybeSingle();
      if (error || !data) throw error || new Error("Plan no encontrado");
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
    const blob = new Blob([planCalendarIcs(event)], { type: "text/calendar;charset=utf-8" });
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
  const baseEvents = events ?? [];
  const [limit, setLimit] = useState(30);
  useEffect(() => setLimit(30), [selected, filter]);
  const upcomingEnd = planWindow(todayStr, today.getFullYear(), today.getMonth()).end;
  const upcoming = useMemo(
    () =>
      (events ?? [])
        .flatMap((e) => occurrences(e, todayStr, upcomingEnd, limit + 1))
        .sort(
          (a, b) =>
            `${a.date}${a.time || "23:59:00"}`.localeCompare(`${b.date}${b.time || "23:59:00"}`) ||
            a.id.localeCompare(b.id),
        ),
    [events, todayStr, upcomingEnd, limit],
  );
  // Only expand the selected month for the calendar; no unbounded series materialisation.
  const monthEvents = useMemo(() => {
    const first = localDateKey(new Date(cursor.y, cursor.m, 1)),
      last = localDateKey(new Date(cursor.y, cursor.m + 1, 0));
    const days = new Map<string, PlanRow[]>();
    for (const e of (events ?? []).flatMap((e) => occurrences(e, first, last))) {
      const previous = days.get(e.date) ?? [];
      previous.push(e);
      days.set(e.date, previous);
    }
    return days;
  }, [events, cursor.y, cursor.m]);
  const dayEvents = (d: string) => monthEvents.get(d) ?? [];
  const allListed = (selected ? dayEvents(selected) : upcoming).filter(
    (e) => filter === "todas" || e.category === filter,
  );
  const listed = allListed.slice(0, limit);
  const nextDate = upcoming.find((e) => new Date(`${e.date}T${e.time || "23:59:00"}`) > today);
  const reminders = upcoming.filter((e) => reminderDue(e, today));
  function editPlan(e: PlanRow) {
    const original = baseEvents.find((row) => row.id === e.id) ?? e;
    setEditing(original);
    setForm({
      title: original.title,
      description: original.description ?? "",
      date: original.date,
      time: original.time?.slice(0, 5) ?? "",
      location: original.location ?? "",
      category: original.category,
      recurrence:
        original.is_recurring && recurrenceFor(original) === "none"
          ? "legacy"
          : recurrenceFor(original),
      reminder: (REMINDERS as readonly number[]).includes(original.reminder_minutes ?? 0)
        ? String(original.reminder_minutes ?? 0)
        : "legacy",
    });
    setOpen(true);
  }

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
            if (!value && create.isPending) return;
            if (value && selected && !editing) setForm((prev) => ({ ...prev, date: selected }));
            if (!value) {
              setEditing(null);
              setForm((prev) => ({
                ...prev,
                title: "",
                description: "",
                time: "",
                location: "",
                recurrence: "none",
                reminder: "0",
              }));
            }
            setOpen(value);
          }}
        >
          <DialogTrigger asChild>
            <Button className="rounded-full">
              <Plus className="mr-1 size-4" /> Proponer plan
            </Button>
          </DialogTrigger>
          <DialogContent presentation="sheet" className="max-h-[85dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="font-display">
                {editing ? "Editar plan (toda la serie)" : "Nuevo plan"}
              </DialogTitle>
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
                    onChange={(e) =>
                      setForm({
                        ...form,
                        time: e.target.value,
                        reminder:
                          e.target.value && form.reminder !== "legacy" ? form.reminder : "0",
                      })
                    }
                  />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="plan-repeat">Repetición</Label>
                  <select
                    id="plan-repeat"
                    className="w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-sm"
                    value={form.recurrence}
                    onChange={(e) =>
                      setForm({ ...form, recurrence: e.target.value as Recurrence | "legacy" })
                    }
                  >
                    {form.recurrence === "legacy" && (
                      <option value="legacy">Regla anterior (conservar)</option>
                    )}
                    {RECURRENCES.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  {(form.recurrence === "FREQ=MONTHLY" || form.recurrence === "FREQ=YEARLY") && (
                    <p className="text-xs text-muted-foreground">
                      Solo se repite cuando esa fecha existe.
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="plan-reminder">Recordatorio</Label>
                  <select
                    id="plan-reminder"
                    className="w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-sm disabled:opacity-60"
                    disabled={!form.time}
                    value={form.reminder}
                    onChange={(e) => setForm({ ...form, reminder: e.target.value })}
                  >
                    {form.reminder === "legacy" && (
                      <option value="legacy">Aviso anterior (conservar)</option>
                    )}
                    {REMINDERS.map((m) => (
                      <option key={m} value={m}>
                        {m === 0
                          ? "Sin aviso"
                          : m === 1440
                            ? "1 día antes"
                            : m === 60
                              ? "1 hora antes"
                              : m + " min antes"}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground">
                    Con hora: aviso dentro del calendario abierto. Para alertas sin abrir la app,
                    descarga e importa el .ics en tu calendario.
                  </p>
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
                {editing ? "Guardar cambios" : "Proponer"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </header>

      {user && (
        <DatePlanner
          key={user.id}
          owner={user.id}
          initialDate={selected && selected >= todayStr ? selected : todayStr}
          onSaved={() => void qc.invalidateQueries({ queryKey: ["events"] })}
        />
      )}
      {reminders.length > 0 && (
        <section className="surface p-4" role="status">
          <h2 className="flex items-center gap-2 font-semibold">
            <Bell className="size-4 text-primary" /> Planes próximos
          </h2>
          {reminders.slice(0, 5).map((e) => (
            <p key={e.id + e.date} className="mt-1 break-words text-sm">
              {e.title} · {e.time?.slice(0, 5)}
            </p>
          ))}
          <p className="mt-2 text-xs text-muted-foreground">
            Avisos mientras el calendario está abierto.
          </p>
        </section>
      )}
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

      <section className="calendar-board surface p-3 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSelected(null);
              setCursor(({ y, m }) => (m === 0 ? { y: y - 1, m: 11 } : { y, m: m - 1 }));
            }}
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
            onClick={() => {
              setSelected(null);
              setCursor(({ y, m }) => (m === 11 ? { y: y + 1, m: 0 } : { y, m: m + 1 }));
            }}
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

      <section id="ne-calendar-events" className="space-y-3">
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
              {allListed.length > limit ? limit + "+" : allListed.length}{" "}
              {allListed.length === 1 ? "plan" : "planes"}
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
          listed.map((e, index) => {
            const original = baseEvents.find((row) => row.id === e.id) ?? e;
            const repeat = recurrenceFor(original);
            const mine = responses?.find((r) => r.event_id === e.id && r.user_id === user?.id);
            return (
              <article
                key={e.id + e.date}
                id={listed.findIndex((row) => row.id === e.id) === index ? e.id : undefined}
                className="companion-event-row surface animate-fade-up p-5 target:ring-2 target:ring-primary"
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
                  {repeat !== "none" && (
                    <Badge variant="outline">
                      <Repeat className="mr-1 size-3" />
                      {RECURRENCES.find(([r]) => r === repeat)?.[1]}
                    </Badge>
                  )}
                  {e.user_id === user?.id && (
                    <div className="ml-auto flex gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Editar plan"
                        onClick={() => editPlan(original)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={repeat === "none" ? "Eliminar plan" : "Eliminar toda la serie"}
                        disabled={remove.isPending}
                        onClick={() => {
                          if (
                            window.confirm(
                              repeat === "none"
                                ? "¿Eliminar este plan?"
                                : "¿Eliminar toda la serie de planes?",
                            )
                          )
                            remove.mutate(e.id);
                        }}
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </div>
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
                      <span className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Clock className="size-4 text-primary" />{" "}
                        {Math.max(
                          0,
                          Math.ceil(
                            (new Date(`${e.date}T${e.time || "23:59:00"}`).getTime() -
                              today.getTime()) /
                              86_400_000,
                          ),
                        )}{" "}
                        días o menos
                      </span>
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
                    <ExternalLink className="mr-1 size-4" /> Google Calendar (esta fecha)
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => addToDeviceCalendar(original)}
                  >
                    <CalendarHeart className="mr-1 size-4" />{" "}
                    {repeat === "none" ? "Descargar .ics" : "Descargar serie .ics"}
                  </Button>
                </div>
                {e.user_id === user?.id &&
                  couple?.partnerId &&
                  (() => {
                    const reply = responses?.find(
                      (r) => r.event_id === e.id && r.user_id === couple.partnerId,
                    );
                    return (
                      <p className="mt-2 text-sm text-muted-foreground">
                        Respuesta de tu pareja:{" "}
                        <strong>
                          {reply?.response_status === "aceptada"
                            ? "Aceptada"
                            : reply?.response_status === "rechazada"
                              ? "Ahora no"
                              : "Pendiente"}
                        </strong>
                      </p>
                    );
                  })()}
                {repeat !== "none" && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    La respuesta se aplica a toda la serie.
                  </p>
                )}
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
        {listed.length < allListed.length && (
          <Button variant="outline" className="w-full" onClick={() => setLimit((v) => v + 30)}>
            Mostrar más planes
          </Button>
        )}
        {!selected && (
          <p className="text-xs text-muted-foreground">
            Se muestran las próximas fechas del año; puedes navegar a cualquier mes.
          </p>
        )}
      </section>
    </div>
  );
}
