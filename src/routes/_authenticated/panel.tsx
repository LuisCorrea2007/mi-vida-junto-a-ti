import { useEffect, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  CalendarHeart,
  Clapperboard,
  Heart,
  HandHeart,
  MessageCircleHeart,
  ArrowRight,
  Camera,
  ChevronRight,
  Dices,
  ListChecks,
  BookOpen,
  Flag,
  Gift,
  Hourglass,
  Images,
  MapPin,
  NotebookPen,
  Sparkles,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useRealtime } from "@/hooks/use-realtime";
import { Recuerdos } from "@/components/recuerdos";
import { MoodBar, NextCapsule } from "@/components/romance-widgets";
import { anniversaryOf, useProfiles } from "@/hooks/use-profiles";
import { DAILY_QUESTIONS, ROMANTIC_QUOTES, pickOfTheDay } from "@/lib/content";
import { CHALLENGE_IDEAS, daysToAnniversary, greeting } from "@/lib/romance";
import { useSignedUrl } from "@/lib/media";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { localDateKey } from "@/lib/flow";
import { safeInternalHref } from "@/lib/lumen";
import { HomeCustomization } from "@/components/home-customization";
import { toast } from "sonner";
import {
  DEFAULT_HOME,
  WIDGETS,
  SHORTCUTS,
  readHomePreferences,
  saveHomePreferences,
  upcomingLabel,
  taskDueLabel,
  type WidgetId,
  type ShortcutId,
  type HomePreferences,
} from "@/lib/home-layout";
import "@/components/home-dashboard.css";

export const Route = createFileRoute("/_authenticated/panel")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Inicio — Nuestro Espacio" },
      {
        name: "description",
        content: "Resumen del día: tiempo juntos, próximas citas y últimos recuerdos.",
      },
      { property: "og:title", content: "Inicio — Nuestro Espacio" },
      { property: "og:description", content: "Resumen diario de la pareja." },
    ],
  }),
  component: Panel,
});

function useElapsed(since: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    let timer: ReturnType<typeof setInterval> | undefined;
    const adjust = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
      if (document.visibilityState === "visible") {
        tick();
        timer = setInterval(tick, 1000);
      }
    };
    adjust();
    document.addEventListener("visibilitychange", adjust);
    return () => {
      if (timer !== undefined) clearInterval(timer);
      document.removeEventListener("visibilitychange", adjust);
    };
  }, []);
  if (!since) return null;
  const start = new Date(`${since}T00:00:00`).getTime();
  if (!Number.isFinite(start)) return null;
  const diff = Math.max(0, now - start);
  return {
    dias: Math.floor(diff / 86_400_000),
    horas: Math.floor(diff / 3_600_000) % 24,
    minutos: Math.floor(diff / 60_000) % 60,
    segundos: Math.floor(diff / 1000) % 60,
  };
}

function ElapsedHero({ since }: { since: string }) {
  const elapsed = useElapsed(since);
  if (!elapsed) return <h1 className="font-display text-3xl font-semibold">Cada día cuenta</h1>;
  return (
    <>
      <p className="lumen-together-label">Nuestra historia, día a día</p>
      <h1 className="lumen-elapsed mt-2 text-4xl font-bold tracking-tight sm:text-6xl">
        <span className="lumen-elapsed-number">{elapsed.dias.toLocaleString("es")}</span>{" "}
        <span className="lumen-elapsed-unit">días juntos</span>
      </h1>
      <div
        className="lumen-clock mt-3 flex gap-2 tabular-nums"
        aria-label={`${elapsed.horas} horas, ${elapsed.minutos} minutos, ${elapsed.segundos} segundos`}
      >
        {(
          [
            [elapsed.horas, "horas"],
            [elapsed.minutos, "min"],
            [elapsed.segundos, "seg"],
          ] as const
        ).map(([v, label]) => (
          <span key={label}>
            <b>{String(v).padStart(2, "0")}</b>
            <small>{label}</small>
          </span>
        ))}
      </div>
    </>
  );
}
function PhotoTile({ id, path, caption }: { id: string; path: string; caption: string | null }) {
  const { data: url } = useSignedUrl(path);
  return (
    <Link
      to="/galeria"
      search={{ foto: id }}
      aria-label={caption ? "Abrir recuerdo: " + caption : "Abrir recuerdo compartido"}
      className="lumen-photo-tile block aspect-square overflow-hidden rounded-xl bg-muted"
    >
      {url ? (
        <img
          src={url}
          alt={caption ?? "Recuerdo"}
          loading="lazy"
          decoding="async"
          className="size-full object-cover transition-transform duration-500 hover:scale-105"
        />
      ) : (
        <Skeleton className="size-full" />
      )}
    </Link>
  );
}

const shortcutIcons: Record<ShortcutId, typeof Heart> = {
  messages: MessageCircleHeart,
  connection: HandHeart,
  gallery: Camera,
  calendar: CalendarHeart,
  tasks: ListChecks,
  cinema: Clapperboard,
  notes: NotebookPen,
  goals: Flag,
  memories: Images,
  wishes: Sparkles,
  letters: Heart,
  capsules: Hourglass,
  places: MapPin,
  games: Dices,
  plans: Gift,
  diary: BookOpen,
};

function Panel() {
  const { user } = useAuth();
  // The key immediately resets draft/layout on a change of identity.
  if (!user) return <Skeleton className="h-60 w-full" />;
  return <AccountPanel key={user.id} userId={user.id} />;
}

function useLocalDay() {
  const [today, setToday] = useState(() => localDateKey(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      clearTimeout(timer);
      const now = new Date();
      setToday(localDateKey(now));
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 100);
      timer = setTimeout(update, Math.max(1000, midnight.getTime() - now.getTime()));
    };
    update();
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
    };
  }, []);
  return today;
}

function AccountPanel({ userId }: { userId: string }) {
  const { data: profiles } = useProfiles();
  const today = useLocalDay();
  const [preferences, setPreferences] = useState<HomePreferences>(() => {
    try {
      return readHomePreferences(window.localStorage, userId);
    } catch {
      return DEFAULT_HOME;
    }
  });
  const visiblePhotos = preferences.widgets.some((w) => w.id === "photos" && w.visible);
  const { data: photos } = useRecentPhotos(userId, visiblePhotos);
  const { data: cover } = useSignedUrl(visiblePhotos ? photos?.[0]?.file_path : null);
  const since = anniversaryOf(profiles);
  const quote = pickOfTheDay(ROMANTIC_QUOTES);
  const anniversaryIn = daysToAnniversary(since);
  const me = profiles?.find((p) => p.id === userId);
  const widgets: Record<WidgetId, ReactNode> = {
    events: <EventsWidget userId={userId} today={today} />,
    tasks: <TasksWidget userId={userId} today={today} />,
    notes: <NotesWidget userId={userId} />,
    photos: <PhotosWidget userId={userId} />,
    mood: <MoodBar />,
    activity: <ActivityWidget userId={userId} />,
    capsule: <NextCapsule />,
    challenge: <ChallengeWidget />,
    memories: <Recuerdos />,
    stats: <StatsWidget userId={userId} />,
    question: <QuestionWidget />,
  };
  function save(next: HomePreferences) {
    setPreferences(next);
    let saved = false;
    try {
      saved = saveHomePreferences(window.localStorage, userId, next);
    } catch {
      /* storage may be blocked */
    }
    if (saved) toast.success("Inicio personalizado");
    else toast.warning("Cambios aplicados por ahora; no se pudieron guardar en este dispositivo.");
  }

  return (
    <div className="prisma-dashboard space-y-6 lg:space-y-8">
      <section className="glass-panel-hero">
        <div className="glass-hero-row">
          <div className="glass-hero-copy">
            <p className="hub-eyebrow">{greeting(me?.name)}</p>
            {since ? (
              <ElapsedHero since={since} />
            ) : (
              <div className="mt-3">
                <h1 className="font-display text-3xl font-semibold">¿Desde cuándo son ustedes?</h1>
                <Button
                  asChild
                  className="mt-4 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  <Link to="/ajustes">Añadir fecha de aniversario</Link>
                </Button>
              </div>
            )}
            {anniversaryIn !== null && (
              <p className="mt-4 anniversary-badge">
                {anniversaryIn === 0
                  ? "¡Hoy es su aniversario!"
                  : `Faltan ${anniversaryIn} ${anniversaryIn === 1 ? "día" : "días"} para su aniversario`}
              </p>
            )}
          </div>
          <div className={cover ? "glass-hero-art has-photo" : "glass-hero-art"} aria-hidden="true">
            <div className="glass-ring glass-ring-one" />
            <div className="glass-ring glass-ring-two" />
            <Heart className="glass-ring-heart" />
            {cover && (
              <img
                src={cover}
                alt=""
                className="glass-cover"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
            )}
          </div>
        </div>
        <p className="hero-quote">
          <span className="hero-quote-mark" aria-hidden="true">“</span>
          <span className="hero-quote-text">{quote}</span>
          <span className="hero-quote-mark" aria-hidden="true">”</span>
        </p>
      </section>

      <section className="prisma-quick-panel" aria-label="Accesos rápidos">
        <div className="home-section-header">
          <div className="min-w-0">
            <p className="hub-eyebrow">A tu medida</p>
            <h2 className="text-xl font-bold">Hoy, juntos</h2>
          </div>
          <HomeCustomization value={preferences} onSave={save} />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-muted-foreground">Tus favoritos</h3>
          <Link to="/nosotros" className="text-sm font-semibold text-primary">
            Ver más <ChevronRight className="inline size-4" aria-hidden="true" />
          </Link>
        </div>
        {preferences.shortcuts.length ? (
          <div
            className="lumen-quick-grid prisma-shortcuts mt-3 grid grid-cols-2 gap-3 md:grid-cols-3"
            data-home-favorites
          >
            {preferences.shortcuts.map((id) => {
              const a = SHORTCUTS.find((item) => item.id === id)!;
              const Icon = shortcutIcons[id];
              return (
                <Link key={id} data-home-favorite={id} to={a.to} className="glass-shortcut">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="prisma-shortcut-label">{a.label}</span>
                  <ChevronRight className="prisma-shortcut-arrow size-4" aria-hidden="true" />
                </Link>
              );
            })}
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">
            Añade tus accesos favoritos en Personalizar inicio.
          </p>
        )}
      </section>
      {preferences.widgets.some((w) => w.visible) ? (
        <div className="home-widgets" data-home-widgets>
          {preferences.widgets
            .filter((w) => w.visible)
            .map(({ id }) => {
              const config = WIDGETS.find((w) => w.id === id)!;
              return (
                <div
                  key={id}
                  className="home-widget"
                  data-home-widget={id}
                  data-wide={"wide" in config && config.wide ? "true" : undefined}
                >
                  {widgets[id]}
                </div>
              );
            })}
        </div>
      ) : (
        <section className="surface p-6 text-center">
          <h2 className="font-display text-xl font-semibold">Un inicio despejado</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Puedes volver a mostrar cualquier bloque desde Personalizar inicio.
          </p>
        </section>
      )}
    </div>
  );
}

function EventsWidget({ userId, today }: { userId: string; today: string }) {
  useRealtime("events");
  const {
    data: events,
    isPending: eventsLoading,
    isError: eventsError,
    refetch: retryEvents,
  } = useQuery({
    queryKey: ["events", "upcoming", userId, today],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("events")
        .select("id, title, date, time, location, category")
        .gte("date", today)
        .order("date")
        .order("time", { ascending: true, nullsFirst: false })
        .order("id")
        .limit(4);
      if (error) throw error;
      return data ?? [];
    },
  });
  return (
    <section className="surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold">Próximas citas</h2>
        <Link to="/calendario" className="text-xs text-primary hover:underline">
          Ver todo
        </Link>
      </div>
      <ul className="mt-4 space-y-3">
        {eventsLoading ? (
          <li>
            <Skeleton className="h-16" />
          </li>
        ) : eventsError ? (
          <li className="text-sm text-muted-foreground">
            No cargaron las citas.{" "}
            <Button variant="outline" size="sm" onClick={() => retryEvents()}>
              Reintentar
            </Button>
          </li>
        ) : events?.length ? (
          events.map((e) => (
            <li key={e.id}>
              <Link
                to="/calendario"
                hash={e.id}
                className="home-data-row rounded-xl bg-muted/50 p-3 hover:bg-accent"
              >
                <CalendarHeart className="mt-0.5 size-4 shrink-0 text-primary" />
                <div>
                  <p className="text-sm font-medium">{e.title}</p>
                  <p className="home-status">{upcomingLabel(e.date, today)}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(`${e.date}T00:00:00`).toLocaleDateString("es", {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                    })}
                    {e.time ? ` · ${e.time}` : ""}
                    {e.location ? ` · ${e.location}` : ""}
                  </p>
                </div>
              </Link>
            </li>
          ))
        ) : (
          <li className="py-6 text-center text-sm text-muted-foreground">
            Aún no hay planes. ¡Propón uno!
          </li>
        )}
      </ul>
    </section>
  );
}

function TasksWidget({ userId, today }: { userId: string; today: string }) {
  useRealtime("couple_tasks");
  const {
    data: tasks,
    isError,
    isPending,
    refetch,
  } = useQuery({
    queryKey: ["couple_tasks", "upcoming", userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("couple_tasks")
        .select("id,title,category,assigned_to,due_date")
        .eq("is_done", false)
        .order("due_date", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false })
        .order("id")
        .limit(4);
      if (error) throw error;
      return data ?? [];
    },
  });
  return (
    <section className="surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold">Pendientes de los dos</h2>
        <Link to="/tareas" className="text-xs text-primary hover:underline">
          Ver lista
        </Link>
      </div>
      <ul className="mt-4 space-y-3">
        {isPending ? (
          <li>
            <Skeleton className="h-16" />
          </li>
        ) : isError ? (
          <li className="text-sm text-muted-foreground">
            No cargaron los pendientes.{" "}
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Reintentar
            </Button>
          </li>
        ) : tasks?.length ? (
          tasks.map((task) => {
            const due = taskDueLabel(task.due_date, today);
            return (
              <li key={task.id}>
                <Link
                  to="/tareas"
                  className="home-data-row rounded-xl bg-muted/50 p-3 hover:bg-accent"
                >
                  <ListChecks className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-medium">{task.title}</p>
                    <p className="home-data-meta text-xs text-muted-foreground">
                      <span className="home-status" data-overdue={due.overdue}>
                        {due.label}
                      </span>
                      <span>
                        {task.assigned_to
                          ? task.assigned_to === userId
                            ? "Para ti"
                            : "Para tu pareja"
                          : "De los dos"}
                      </span>
                    </p>
                  </div>
                </Link>
              </li>
            );
          })
        ) : (
          <li className="py-6 text-center text-sm text-muted-foreground">
            ¡Todo al día! Anoten juntos el próximo pendiente.
          </li>
        )}
      </ul>
    </section>
  );
}

function NotesWidget({ userId }: { userId: string }) {
  useRealtime("notes");
  const {
    data: notes,
    isPending: notesLoading,
    isError: notesError,
    refetch: retryNotes,
  } = useQuery({
    queryKey: ["notes", "recent", userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("notes")
        .select("id, title, category, created_at, user_id")
        .eq("is_archived", false)
        .order("created_at", { ascending: false })
        .limit(4);
      if (error) throw error;
      return data ?? [];
    },
  });
  return (
    <section className="surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold">Últimas notas</h2>
        <Link to="/notas" className="text-xs text-primary hover:underline">
          Ver todo
        </Link>
      </div>
      <ul className="mt-4 space-y-3">
        {notesLoading ? (
          <li>
            <Skeleton className="h-16" />
          </li>
        ) : notesError ? (
          <li className="text-sm text-muted-foreground">
            No cargaron las notas.{" "}
            <Button variant="outline" size="sm" onClick={() => retryNotes()}>
              Reintentar
            </Button>
          </li>
        ) : notes?.length ? (
          notes.map((n) => (
            <li key={n.id}>
              <Link
                to="/notas/$id"
                params={{ id: n.id }}
                className="home-data-row rounded-xl bg-muted/50 p-3 transition-colors hover:bg-muted"
              >
                <Heart className="mt-0.5 size-4 shrink-0 text-primary" />
                <div>
                  <p className="text-sm font-medium">{n.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(n.created_at).toLocaleDateString("es", {
                      day: "numeric",
                      month: "long",
                    })}
                  </p>
                </div>
              </Link>
            </li>
          ))
        ) : (
          <li className="py-6 text-center text-sm text-muted-foreground">
            Escriban su primera nota.
          </li>
        )}
      </ul>
    </section>
  );
}

function useRecentPhotos(userId: string, enabled = true) {
  useRealtime(...(enabled ? ["photos"] : []));
  return useQuery({
    queryKey: ["photos", "recent", userId],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("photos")
        .select("id, file_path, caption")
        .order("created_at", { ascending: false })
        .limit(4);
      if (error) throw error;
      return data ?? [];
    },
  });
}

function PhotosWidget({ userId }: { userId: string }) {
  const {
    data: photos,
    isPending: photosLoading,
    isError: photosError,
    refetch: retryPhotos,
  } = useRecentPhotos(userId);
  return (
    <section className="surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold">Recuerdos recientes</h2>
        <Link to="/galeria" className="text-xs text-primary hover:underline">
          Ver galería
        </Link>
      </div>
      {photosLoading ? (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Skeleton className="aspect-square" />
          <Skeleton className="aspect-square" />
        </div>
      ) : photosError ? (
        <p className="py-6 text-sm">
          No cargaron los recuerdos.{" "}
          <Button variant="outline" size="sm" onClick={() => retryPhotos()}>
            Reintentar
          </Button>
        </p>
      ) : photos?.length ? (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {photos.map((p) => (
            <PhotoTile key={p.id} id={p.id} path={p.file_path} caption={p.caption} />
          ))}
        </div>
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">
          Suban su primera foto juntos.
        </p>
      )}
    </section>
  );
}

function ChallengeWidget() {
  const challengeIdea = pickOfTheDay(CHALLENGE_IDEAS, 1);
  return (
    <section className="surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold">Reto de hoy</h2>
        <Link to="/retos" className="text-xs text-primary hover:underline">
          Ver retos
        </Link>
      </div>
      {challengeIdea && (
        <>
          <p className="mt-4 font-display text-lg">{challengeIdea.title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{challengeIdea.description}</p>
        </>
      )}
      <Button asChild variant="outline" className="mt-4 rounded-full">
        <Link to="/canciones">Nuestras canciones y frases</Link>
      </Button>
    </section>
  );
}

function StatsWidget({ userId }: { userId: string }) {
  useRealtime("notes", "photos", "events", "wishes");
  const { data: stats } = useQuery({
    queryKey: ["stats", userId],
    queryFn: async () => {
      const [n, p, e, w] = await Promise.all([
        supabase.from("notes").select("id", { count: "exact", head: true }),
        supabase.from("photos").select("id", { count: "exact", head: true }),
        supabase.from("events").select("id", { count: "exact", head: true }),
        supabase.from("wishes").select("id", { count: "exact", head: true }),
      ]);
      const error = [n, p, e, w].find((r) => r.error)?.error;
      if (error) throw error;
      return {
        notas: n.count ?? 0,
        fotos: p.count ?? 0,
        citas: e.count ?? 0,
        deseos: w.count ?? 0,
      };
    },
  });
  return (
    <section className="surface p-4" aria-label="Nuestros números">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Nuestra historia en números</h2>
        <Link to="/estadisticas" className="text-xs font-semibold text-primary">
          Ver detalle <ArrowRight className="inline size-3" />
        </Link>
      </div>
      <div className="home-summary-numbers mt-3 grid grid-cols-4 gap-2 text-center">
        {[
          { label: "Notas", value: stats?.notas, to: "/notas" as const },
          { label: "Fotos", value: stats?.fotos, to: "/galeria" as const },
          { label: "Citas", value: stats?.citas, to: "/calendario" as const },
          { label: "Deseos", value: stats?.deseos, to: "/deseos" as const },
        ].map((v) => (
          <Link key={v.to} to={v.to} className="rounded-xl bg-muted p-2 hover:bg-accent">
            <span className="block text-xl font-bold tabular-nums">{v.value ?? "—"}</span>
            <span className="text-xs text-muted-foreground">{v.label}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
function QuestionWidget() {
  const question = pickOfTheDay(DAILY_QUESTIONS, 3);
  return (
    <section className="surface p-6 text-center">
      <p className="text-xs uppercase tracking-[0.25em] text-primary">Pregunta de hoy</p>
      <p className="mt-3 font-display text-xl">{question}</p>
      <Button asChild variant="outline" className="mt-5 rounded-full">
        <Link to="/notas">Responder en una nota</Link>
      </Button>
    </section>
  );
}

/** Qué ha hecho la otra persona últimamente (a partir de los avisos recibidos). */
function ActivityWidget({ userId }: { userId: string }) {
  const navigate = useNavigate();
  useRealtime("notifications");
  const {
    data: activity,
    isPending,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["activity", userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("notifications")
        .select("id, title, message, link, created_at, type")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(8);
      if (error) throw error;
      return data ?? [];
    },
  });

  return (
    <section className="surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold">Lo último de tu pareja</h2>
        <Link to="/mensajes" className="text-xs text-primary hover:underline">
          Mensajes
        </Link>
      </div>
      {isPending ? (
        <Skeleton className="mt-4 h-16" />
      ) : isError ? (
        <p className="mt-4 text-sm text-muted-foreground">
          No cargó la actividad.{" "}
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Reintentar
          </Button>
        </p>
      ) : activity?.length ? (
        <ul className="mt-4 divide-y divide-border/60">
          {activity.map((a) => (
            <li key={a.id}>
              <button
                className="flex w-full min-w-0 flex-wrap items-start gap-3 py-3 text-left hover:opacity-80 sm:flex-nowrap"
                onClick={() => {
                  const href = safeInternalHref(a.link, window.location.origin);
                  if (href) navigate({ href });
                }}
              >
                <Activity className="mt-0.5 size-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{a.title}</span>
                  {a.message && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {a.message}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {new Date(a.created_at).toLocaleString("es", {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">
          Aquí verás lo que tu pareja suba, comente o cambie.
        </p>
      )}
    </section>
  );
}
