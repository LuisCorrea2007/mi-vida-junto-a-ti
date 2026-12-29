import { BrandMark } from "@/components/brand-mark";
import { useEffect, useState, type ReactNode } from "react";
import { ThinkingOfYou } from "@/components/thinking-of-you";
import { MusicPlayer } from "@/components/music-player";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellRing, LogOut, MapPin, Settings, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useLiveLocation } from "@/hooks/use-live-location";
import { useRealtime } from "@/hooks/use-realtime";
import { screenDesign } from "@/lib/screen-design";
import { AreaNav, FamilyTabs } from "@/components/area-navigation";
import { useMyProfile } from "@/hooks/use-profiles";
import { useSignedUrl } from "@/lib/media";
import { enablePush, pushSupported, reconcilePushOwner } from "@/lib/notify";
import { GlobalSearch } from "@/components/global-search";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { safeInternalHref, unreadLabel } from "@/lib/lumen";

function PushBanner({ userId }: { userId: string }) {
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!pushSupported() || Notification.permission !== "default") return;
    if (window.localStorage.getItem("push-banner-dismissed")) return;
    setShow(true);
  }, []);
  if (!show) return null;
  return (
    <div className="border-b border-primary/30 bg-primary/10">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-2 text-xs">
        <BellRing className="size-4 text-primary" />
        <span className="flex-1">
          Activa los avisos para enterarte al instante de lo que haga tu pareja.
        </span>
        <Button
          size="sm"
          className="h-7 rounded-full px-3 text-xs"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const ok = await enablePush(userId).catch(() => false);
            setBusy(false);
            setShow(false);
            if (ok) toast.success("Listo: te avisaremos en este dispositivo");
            else toast.error("No se dio permiso para los avisos");
          }}
        >
          Activar
        </Button>
        <button
          className="text-muted-foreground hover:text-foreground"
          aria-label="Cerrar"
          onClick={() => {
            window.localStorage.setItem("push-banner-dismissed", "1");
            setShow(false);
          }}
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

type NotificationRow = {
  id: string;
  title: string;
  message: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
};

/** Navega a la ruta interna de un aviso (con su ancla si la tiene). */
export function goToLink(navigate: ReturnType<typeof useNavigate>, link: string) {
  const href = safeInternalHref(link, window.location.origin);
  if (href) navigate({ href });
}

function NotificationBell({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(30);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [busy, setBusy] = useState(false);
  const feed = useQuery({
    queryKey: ["notifications", userId, limit, onlyUnread],
    enabled: open,
    queryFn: async (): Promise<NotificationRow[]> => {
      let q = supabase
        .from("notifications")
        .select("id,title,message,link,is_read,created_at")
        .eq("user_id", userId);
      if (onlyUnread) q = q.eq("is_read", false);
      const { data, error } = await q.order("created_at", { ascending: false }).limit(limit);
      if (error) throw error;
      return data ?? [];
    },
  });
  const countQuery = useQuery({
    queryKey: ["notifications-count", userId],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("is_read", false);
      if (error) throw error;
      return count ?? 0;
    },
  });
  const data = feed.data ?? [],
    unread = countQuery.data ?? 0;
  const badge = unreadLabel(unread);
  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["notifications", userId] }),
      qc.invalidateQueries({ queryKey: ["notifications-count", userId] }),
    ]);
  }
  async function openNotification(n: NotificationRow) {
    if (busy) return;
    setBusy(true);
    try {
      if (!n.is_read) {
        const { data, error } = await supabase
          .from("notifications")
          .update({ is_read: true })
          .eq("id", n.id)
          .eq("user_id", userId)
          .select("id")
          .maybeSingle();
        if (error || !data) throw Error("No se pudo marcar el aviso");
        await refresh();
      }
      setOpen(false);
      if (n.link) goToLink(navigate, n.link);
    } catch {
      toast.error("No se pudo actualizar el aviso. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }
  async function markAll() {
    if (busy) return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("user_id", userId)
        .eq("is_read", false);
      if (error) throw error;
      await refresh();
      toast.success("Avisos marcados como leídos");
    } catch {
      toast.error("No se pudieron marcar los avisos");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) {
          setLimit(30);
          setOnlyUnread(false);
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative rounded-full transition-transform hover:scale-105"
          aria-label={badge.label}
        >
          <Bell className="size-5" />
          {!!unread && (
            <Badge
              className="absolute -right-1 -top-1 min-w-4 h-4 justify-center rounded-full px-1 text-[10px]"
              aria-hidden="true"
            >
              {badge.badge}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="lumen-notifications w-[min(23rem,calc(100vw-1rem))] p-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div>
            <p className="font-display text-base font-semibold">Notificaciones</p>
            <p className="text-xs text-muted-foreground">
              {unread ? unread + " sin leer" : "Estás al día"}
            </p>
          </div>
          {unread > 0 && (
            <Button variant="ghost" size="sm" disabled={busy} onClick={markAll}>
              Marcar todas
            </Button>
          )}
          <div className="flex w-full gap-2">
            <Button
              variant={!onlyUnread ? "default" : "outline"}
              size="sm"
              aria-pressed={!onlyUnread}
              onClick={() => {
                setOnlyUnread(false);
                setLimit(30);
              }}
            >
              Todas
            </Button>
            <Button
              variant={onlyUnread ? "default" : "outline"}
              size="sm"
              aria-pressed={onlyUnread}
              onClick={() => {
                setOnlyUnread(true);
                setLimit(30);
              }}
            >
              Sin leer
            </Button>
          </div>
        </div>
        <ScrollArea className="max-h-[min(56dvh,28rem)]">
          {feed.isPending ? (
            <p role="status" className="p-6 text-sm text-muted-foreground">
              Cargando avisos…
            </p>
          ) : feed.isError ? (
            <div role="alert" className="p-4 text-sm">
              No se pudieron cargar los avisos.{" "}
              <Button variant="outline" size="sm" onClick={() => feed.refetch()}>
                Reintentar
              </Button>
            </div>
          ) : data.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              {onlyUnread ? "No tienes avisos sin leer." : "Todo tranquilo por aquí."}
            </p>
          ) : (
            <ul className="divide-y divide-border/60">
              {data.map((n) => (
                <li key={n.id}>
                  <button
                    disabled={busy}
                    onClick={() => openNotification(n)}
                    className={cn(
                      "block w-full px-4 py-3 text-left transition-colors hover:bg-accent/60",
                      !n.is_read && "bg-accent/40",
                    )}
                  >
                    <p className="flex items-center gap-2 text-sm font-medium">
                      {!n.is_read && (
                        <span
                          className="size-2 shrink-0 rounded-full bg-primary"
                          aria-label="Sin leer"
                        />
                      )}
                      {n.title}
                    </p>
                    {n.message && (
                      <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">
                        {n.message}
                      </p>
                    )}
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {new Date(n.created_at).toLocaleString("es", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      {n.link && <span className="text-primary"> · Ver</span>}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {data.length === limit && limit < 150 && (
            <div className="p-3 text-center">
              <Button
                variant="outline"
                size="sm"
                disabled={feed.isFetching}
                onClick={() => setLimit((v) => Math.min(150, v + 30))}
              >
                Cargar más avisos
              </Button>
            </div>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const design = screenDesign(pathname);
  const { data: profile } = useMyProfile(user?.id);
  const { data: avatar } = useSignedUrl(profile?.avatar_url);
  const locationError = useLiveLocation(profile);
  useRealtime(
    "profiles",
    "couple_members",
    "notifications",
    "notes",
    "photos",
    "albums",
    "events",
    "wishes",
    "private_messages",
    "private_message_reactions",
    "moods",
    "time_capsules",
    "challenges",
    "songs",
    "quotes",
    "couple_tasks",
    "couple_goals",
    "goal_contributions",
    "dedications",
    "milestones",
    "coupons",
    "places",
    "compliments",
    "promises",
    "surprises",
    "couple_checkins",
    "couple_agreements",
    "deep_questions",
    "question_responses",
    "couple_plans",
    "love_letters",
    "couple_rituals",
    "ritual_completions",
    "care_cards",
  );
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const hash = useRouterState({ select: (s) => s.location.hash });

  useEffect(() => {
    if (!hash) return;
    const targetId = hash.startsWith("#") ? hash.slice(1) : hash;
    let timer = 0;
    let attempts = 0;

    const scrollWhenReady = () => {
      const target = document.getElementById(targetId);
      if (target) {
        target.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
          block: "center",
        });
        return;
      }
      attempts += 1;
      if (attempts < 6) timer = window.setTimeout(scrollWhenReady, 220);
    };

    timer = window.setTimeout(scrollWhenReady, 80);
    return () => window.clearTimeout(timer);
  }, [hash, pathname]);

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    reconcilePushOwner(null);
    const { error } = await supabase.auth.signOut();
    if (error) {
      if (user) reconcilePushOwner(user.id);
      toast.error("No pudimos cerrar la sesión. Reintenta.");
      return;
    }
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="min-h-screen glass-app lumen-app prisma-app">
      <a
        href="#contenido-principal"
        className="shell-skip-link"
        onClick={(event) => {
          const main = document.getElementById("contenido-principal");
          if (!main) return;
          event.preventDefault();
          main.focus({ preventScroll: true });
          main.scrollIntoView({ block: "start", behavior: "auto" });
        }}
      >
        Ir al contenido
      </a>
      <header className="glass-header">
        <div className="lumen-header-inner mx-auto flex min-h-16 max-w-6xl min-w-0 items-center gap-2 px-4 py-2 sm:px-6">
          <Link
            to="/panel"
            className="flex min-w-0 items-center gap-2"
            aria-label="Nuestro Espacio · Inicio"
          >
            <BrandMark size={38} className="glass-brand rounded-xl" />
            <span className="min-w-0 font-semibold leading-tight text-foreground">
              <span className="block truncate text-sm sm:text-lg">Nuestro Espacio</span>
              <span className="hidden text-[11px] font-normal text-muted-foreground sm:block">
                Solo para ustedes
              </span>
            </span>
          </Link>
          <div className="lumen-breadcrumb hidden lg:flex" aria-hidden="true">
            {" "}
            <span>Tu espacio</span>
            <span> / </span>
            <strong>{design?.chapter ?? "Inicio"}</strong>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1">
            {mounted && user && <ThinkingOfYou userId={user.id} name={profile?.name} />}
            {mounted && user && <GlobalSearch owner={user.id} />}
            {mounted && user && <NotificationBell userId={user.id} />}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  aria-label="Mi perfil"
                  className="ml-1 rounded-full ring-offset-background transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  <Avatar className="size-9 border border-border">
                    <AvatarImage src={avatar ?? undefined} alt={profile?.name ?? "Perfil"} />
                    <AvatarFallback className="bg-secondary text-secondary-foreground text-xs">
                      {(profile?.name ?? "?").slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="font-normal">
                  <p className="text-sm font-medium">{profile?.name}</p>
                  <p className="text-xs text-muted-foreground">{profile?.email}</p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link to="/ajustes">
                    <Settings className="mr-2 size-4" /> Ajustes
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/cerca">
                    <MapPin className="mr-2 size-4" /> Ubicación voluntaria
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={signOut}>
                  <LogOut className="mr-2 size-4" /> Cerrar sesión
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>
      {mounted && user && <PushBanner userId={user.id} />}
      {locationError && (
        <div
          role="status"
          className="border-b border-border bg-accent/40 px-4 py-2 text-xs text-muted-foreground"
        >
          {locationError}{" "}
          <Link to="/cerca" className="text-primary underline">
            Ver ubicación
          </Link>
        </div>
      )}

      <main
        id="contenido-principal"
        tabIndex={-1}
        data-screen={design?.key ?? "unknown"}
        data-archetype={design?.archetype ?? "default"}
        data-chapter={design?.chapter ?? ""}
        className="screen-shell lumen-main prisma-main mx-auto min-w-0 max-w-6xl px-4 pb-28 pt-5 sm:px-6 sm:pt-8 lg:px-8"
      >
        <FamilyTabs pathname={pathname} />
        <div key={pathname} className="screen-content prisma-flow">
          {children}
        </div>
      </main>
      <MusicPlayer />
      <AreaNav pathname={pathname} />
    </div>
  );
}
