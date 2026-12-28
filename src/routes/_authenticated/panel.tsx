import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  CalendarHeart,
  Heart,
  HandHeart,
  MessageCircleHeart,
  ArrowRight,
  Camera,
  ChevronRight,
  Dices,
  ListChecks,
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
        {elapsed.dias.toLocaleString("es")} <span>días juntos</span>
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

function Panel() {
  const { user } = useAuth();
  const { data: profiles } = useProfiles();
  useRealtime("notes", "photos", "events", "wishes", "notifications");
  const since = anniversaryOf(profiles);
  const quote = pickOfTheDay(ROMANTIC_QUOTES);
  const question = pickOfTheDay(DAILY_QUESTIONS, 3);
  const challengeIdea = pickOfTheDay(CHALLENGE_IDEAS, 1);
  const anniversaryIn = daysToAnniversary(anniversaryOf(profiles));

  const {
    data: notes,
    isPending: notesLoading,
    isError: notesError,
    refetch: retryNotes,
  } = useQuery({
    queryKey: ["notes", "recent"],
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

  const {
    data: photos,
    isPending: photosLoading,
    isError: photosError,
    refetch: retryPhotos,
  } = useQuery({
    queryKey: ["photos", "recent"],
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

  const {
    data: events,
    isPending: eventsLoading,
    isError: eventsError,
    refetch: retryEvents,
  } = useQuery({
    queryKey: ["events", "upcoming"],
    queryFn: async () => {
      const today = localDateKey(new Date());
      const { data, error } = await supabase
        .from("events")
        .select("id, title, date, time, location, category")
        .gte("date", today)
        .order("date")
        .limit(4);
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: stats } = useQuery({
    queryKey: ["stats"],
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

  const { data: cover } = useSignedUrl(photos?.[0]?.file_path);
  const me = profiles?.find((p) => p.id === user?.id);

  return (
    <div className="prisma-dashboard space-y-6 lg:space-y-8">
      <section className="glass-panel-hero">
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
          <p className="mt-6 max-w-xl hero-quote">“{quote}”</p>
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
      </section>

      <section className="prisma-quick-panel" aria-label="Accesos rápidos">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">Hoy, juntos</h2>
          <Link to="/nosotros" className="text-sm font-semibold text-primary">
            Ver más <ChevronRight className="inline size-4" />
          </Link>
        </div>
        <div className="lumen-quick-grid prisma-shortcuts mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">
          {[
            { label: "Enviar mensaje", to: "/mensajes" as const, icon: MessageCircleHeart },
            { label: "Compartir cómo estoy", to: "/conexion" as const, icon: HandHeart },
            { label: "Guardar recuerdo", to: "/galeria" as const, icon: Camera },
            { label: "Crear una cita", to: "/calendario" as const, icon: CalendarHeart },
            { label: "Nuestra lista", to: "/tareas" as const, icon: ListChecks },
            { label: "Sala retro", to: "/mundo" as const, icon: Dices },
          ].map((a) => (
            <Link key={a.to} to={a.to} className="glass-shortcut">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
                <a.icon className="size-5" />
              </span>
              <span className="prisma-shortcut-label">{a.label}</span>
              <ChevronRight className="prisma-shortcut-arrow size-4" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>
      <div className="prisma-dashboard-grid grid gap-6 lg:grid-cols-2">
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
                    className="flex items-start gap-3 rounded-xl bg-muted/50 p-3 hover:bg-accent"
                  >
                    <CalendarHeart className="mt-0.5 size-4 text-primary" />
                    <div>
                      <p className="text-sm font-medium">{e.title}</p>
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
                    className="flex items-start gap-3 rounded-xl bg-muted/50 p-3 transition-colors hover:bg-muted"
                  >
                    <Heart className="mt-0.5 size-4 text-primary" />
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
      </div>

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

      <MoodBar />
      {user && <ActivityWidget userId={user.id} />}

      <div className="grid gap-6 lg:grid-cols-2">
        <NextCapsule />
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
      </div>

      <Recuerdos />

      <section className="surface p-4" aria-label="Nuestros números">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Nuestra historia en números</h2>
          <Link to="/estadisticas" className="text-xs font-semibold text-primary">
            Ver detalle <ArrowRight className="inline size-3" />
          </Link>
        </div>
        <div className="mt-3 grid grid-cols-4 gap-2 text-center">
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
      <section className="surface p-6 text-center">
        <p className="text-xs uppercase tracking-[0.25em] text-primary">Pregunta de hoy</p>
        <p className="mt-3 font-display text-xl">{question}</p>
        <Button asChild variant="outline" className="mt-5 rounded-full">
          <Link to="/notas">Responder en una nota</Link>
        </Button>
      </section>
    </div>
  );
}

/** Qué ha hecho la otra persona últimamente (a partir de los avisos recibidos). */
function ActivityWidget({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const { data: activity } = useQuery({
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
      {activity?.length ? (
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
