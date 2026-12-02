import { useEffect, useState, type ReactNode } from "react";
import { AdvisorShortcut } from "@/components/advisor-shortcut";
import { ThinkingOfYou } from "@/components/thinking-of-you";
import { MusicPlayer } from "@/components/music-player";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Bell,
  Dices,
  BellRing,
  BookOpen,
  CalendarHeart,
  Mail,
  Dice5,
  Flame,
  Gift,
  HandHeart,
  Handshake,
  Hourglass,
  Heart,
  Home,
  Images,
  Laugh,
  LayoutGrid,
  ListChecks,
  LogOut,
  MapPin,
  PiggyBank,
  Quote,
  MessageCircleHeart,
  Music,
  NotebookPen,
  PartyPopper,
  ChefHat,
  Clapperboard,
  Brain,
  Settings,
  Sparkles,
  Stars,
  Ticket,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useLiveLocation } from "@/hooks/use-live-location";
import { useRealtime } from "@/hooks/use-realtime";
import { Input } from "@/components/ui/input";
import { useMyProfile } from "@/hooks/use-profiles";
import { useSignedUrl } from "@/lib/media";
import { enablePush, pushSupported } from "@/lib/notify";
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

const NAV = [
  { to: "/panel", label: "Panel", icon: Sparkles, cat: "Amor" },
  { to: "/mundo", label: "Nuestro Mundo", icon: Home, cat: "Amor" },
  { to: "/consejero", label: "Consejero", icon: MessageCircleHeart, cat: "Amor" },
  { to: "/mensajes", label: "Mensajes", icon: MessageCircleHeart, cat: "Amor" },
  { to: "/conexion", label: "Conexión", icon: Handshake, cat: "Amor" },
  { to: "/cartas", label: "Cartas", icon: Mail, cat: "Amor" },
  { to: "/cupones", label: "Cupones", icon: Ticket, cat: "Amor" },
  { to: "/cumplidos", label: "Cumplidos", icon: Quote, cat: "Amor" },
  { to: "/sorpresas", label: "Sorpresas", icon: PartyPopper, cat: "Amor" },
  { to: "/dedicatorias", label: "Dedicatorias", icon: Gift, cat: "Amor" },
  { to: "/libros", label: "Libros", icon: BookOpen, cat: "Amor" },
  { to: "/rituales", label: "Rituales", icon: Heart, cat: "Amor" },
  { to: "/cuidarnos", label: "Cuidarnos", icon: HandHeart, cat: "Amor" },
  { to: "/promesas", label: "Promesas", icon: HandHeart, cat: "Amor" },
  { to: "/calendario", label: "Citas", icon: CalendarHeart, cat: "Vida" },
  { to: "/cerca", label: "Ahora", icon: MapPin, cat: "Vida" },
  { to: "/metas", label: "Metas", icon: PiggyBank, cat: "Vida" },
  { to: "/tareas", label: "Lista", icon: ListChecks, cat: "Vida" },
  { to: "/deseos", label: "Deseos", icon: Stars, cat: "Vida" },
  { to: "/lugares", label: "Lugares", icon: MapPin, cat: "Vida" },
  { to: "/recetas", label: "Recetas", icon: ChefHat, cat: "Vida" },
  { to: "/pelis", label: "Pelis", icon: Clapperboard, cat: "Vida" },
  { to: "/notas", label: "Notas", icon: NotebookPen, cat: "Historia" },
  { to: "/galeria", label: "Galería", icon: Images, cat: "Historia" },
  { to: "/videos", label: "Videos", icon: Video, cat: "Historia" },
  { to: "/diario", label: "Diario", icon: Heart, cat: "Historia" },
  { to: "/canciones", label: "Canciones", icon: Music, cat: "Historia" },
  { to: "/capsulas", label: "Cápsulas", icon: Hourglass, cat: "Historia" },
  { to: "/libro", label: "Libro", icon: BookOpen, cat: "Historia" },
  { to: "/estadisticas", label: "Números", icon: BarChart3, cat: "Historia" },
  { to: "/juegos", label: "Juegos", icon: Dices, cat: "Risas" },
  { to: "/dados", label: "Dados", icon: Dice5, cat: "Risas" },
  { to: "/ruleta", label: "Ruleta", icon: Dices, cat: "Risas" },
  { to: "/retos", label: "Retos", icon: Flame, cat: "Risas" },
  { to: "/diversion", label: "Diversión", icon: Laugh, cat: "Risas" },
  { to: "/trivia", label: "Trivia", icon: Brain, cat: "Risas" },
] as const;

type NavItem = (typeof NAV)[number];

/** Secciones hermanas que se muestran como una sola entrada del menú, con pestañas arriba. */
const FAMILIES: { label: string; members: readonly string[] }[] = [
  { label: "Detalles y regalos", members: ["/cartas", "/cupones", "/cumplidos", "/sorpresas", "/dedicatorias"] },
  { label: "Proyectos juntos", members: ["/metas", "/tareas", "/deseos"] },
  { label: "Complicidad", members: ["/juegos", "/dados", "/ruleta", "/retos", "/diversion", "/trivia"] },
];
const FAMILY_LABEL: Record<string, string> = Object.fromEntries(FAMILIES.map((f) => [f.members[0], f.label]));
const HIDDEN_IN_MENU = new Set(FAMILIES.flatMap((f) => f.members.slice(1)));
const CATEGORIES = [
  { key: "Amor", label: "Amor e intimidad" },
  { key: "Vida", label: "Vida y planes" },
  { key: "Historia", label: "Nuestra historia" },
  { key: "Risas", label: "Risas" },
] as const;
const menuLabel = (item: NavItem) => FAMILY_LABEL[item.to] ?? item.label;
const familyOf = (pathname: string) => FAMILIES.find((f) => f.members.some((m) => isRouteActive(pathname, m)));
const isItemActive = (pathname: string, to: string) =>
  isRouteActive(pathname, to) || (!!FAMILY_LABEL[to] && familyOf(pathname)?.members[0] === to);

function FamilyTabs({ pathname }: { pathname: string }) {
  const family = familyOf(pathname);
  if (!family) return null;
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto rounded-2xl border border-border/70 bg-card/50 p-1 backdrop-blur">
      {family.members.map((to) => {
        const item = NAV.find((n) => n.to === to);
        if (!item) return null;
        const active = isRouteActive(pathname, to);
        return (
          <Link key={to} to={item.to} className={cn("flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-muted-foreground transition-all hover:text-foreground", active && "bg-primary/15 text-primary shadow-[var(--shadow-glow)]")}>
            <item.icon className="size-4" /> {item.label}
          </Link>
        );
      })}
    </div>
  );
}

/** En el celular: 4 accesos fijos y el resto dentro de "Más". */
const MOBILE_PRIMARY = ["/panel", "/mensajes", "/notas", "/galeria"] as const;

/** En escritorio mantenemos visibles las secciones más usadas y agrupamos el resto. */
const DESKTOP_PRIMARY = ["/panel", "/consejero", "/notas", "/galeria", "/calendario"] as const;

function isRouteActive(pathname: string, to: string) {
  return pathname === to || pathname.startsWith(`${to}/`);
}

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
        <span className="flex-1">Activa los avisos para enterarte al instante de lo que haga tu pareja.</span>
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
  const url = new URL(link, window.location.origin);
  if (url.origin !== window.location.origin) return;
  navigate({ href: `${url.pathname}${url.search}${url.hash}` });
}

function NotificationBell({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { data = [] } = useQuery({
    queryKey: ["notifications", userId],
    queryFn: async (): Promise<NotificationRow[]> => {
      const { data, error } = await supabase
        .from("notifications")
        .select("id, title, message, link, is_read, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return data ?? [];
    },
  });

  async function openNotification(n: NotificationRow) {
    if (!n.is_read) {
      await supabase.from("notifications").update({ is_read: true }).eq("id", n.id);
      qc.invalidateQueries({ queryKey: ["notifications", userId] });
    }
    setOpen(false);
    if (n.link) goToLink(navigate, n.link);
  }

  useEffect(() => {
    const channel = supabase
      .channel("notifications-feed")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications" },
        () => qc.invalidateQueries({ queryKey: ["notifications", userId] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [qc, userId]);

  const unread = data.filter((n) => !n.is_read).length;

  async function markAll() {
    await supabase.from("notifications").update({ is_read: true }).eq("user_id", userId);
    qc.invalidateQueries({ queryKey: ["notifications", userId] });
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative rounded-full transition-transform hover:scale-110"
          aria-label="Notificaciones"
        >
          <Bell className="size-5" />
          {unread > 0 && (
            <Badge className="absolute -right-0.5 -top-0.5 size-4 justify-center rounded-full p-0 text-[10px]">
              {unread}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(20rem,calc(100vw-1rem))] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="font-display text-sm font-semibold">Notificaciones</p>
          {unread > 0 && (
            <button
              onClick={markAll}
              className="text-xs text-primary underline-offset-2 hover:underline"
            >
              Marcar todas
            </button>
          )}
        </div>
        <ScrollArea className="max-h-80">
          {data.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              Todo tranquilo por aquí.
            </p>
          ) : (
            <ul className="divide-y">
              {data.map((n) => (
                <li key={n.id}>
                  <button
                    onClick={() => openNotification(n)}
                    className={cn(
                      "block w-full px-4 py-3 text-left transition-colors hover:bg-accent/60",
                      !n.is_read && "bg-accent/40",
                    )}
                  >
                    <p className="text-sm font-medium">{n.title}</p>
                    {n.message && (
                      <p className="mt-0.5 text-xs text-muted-foreground">{n.message}</p>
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
  const { data: profile } = useMyProfile(user?.id);
  const { data: avatar } = useSignedUrl(profile?.avatar_url);
  const locationError = useLiveLocation(profile);
  useRealtime("profiles", "couple_members", "notifications", "notes", "photos", "albums", "events", "wishes", "private_messages", "private_message_reactions", "moods", "time_capsules", "challenges", "songs", "quotes", "couple_tasks", "couple_goals", "goal_contributions", "dedications", "milestones", "coupons", "places", "compliments", "promises", "surprises", "couple_checkins", "couple_agreements", "deep_questions", "question_responses", "couple_plans", "love_letters", "couple_rituals", "ritual_completions", "care_cards");
  const [sectionSearch, setSectionSearch] = useState("");
  const searchTerm = sectionSearch.trim().toLocaleLowerCase("es");
  const visibleNav = NAV.filter((item) =>
    searchTerm
      ? `${item.label} ${menuLabel(item)}`.toLocaleLowerCase("es").includes(searchTerm)
      : !HIDDEN_IN_MENU.has(item.to),
  );
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const hash = useRouterState({ select: (s) => s.location.hash });

  useEffect(() => {
    if (!user || !pushSupported() || Notification.permission !== "granted") return;
    enablePush(user.id).catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!hash) return;
    const targetId = hash.startsWith("#") ? hash.slice(1) : hash;
    let timer = 0;
    let attempts = 0;

    const scrollWhenReady = () => {
      const target = document.getElementById(targetId);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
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
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  const desktopPrimary = NAV.filter((item) =>
    (DESKTOP_PRIMARY as readonly string[]).includes(item.to),
  );
  const desktopSecondary = NAV.filter(
    (item) => !(DESKTOP_PRIMARY as readonly string[]).includes(item.to),
  );
  const desktopMoreActive =
    desktopSecondary.some((item) => isRouteActive(pathname, item.to)) ||
    pathname === "/ajustes";

  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-sidebar-border bg-sidebar/90 p-4 backdrop-blur-xl lg:flex">
        <Link to="/panel" className="mb-6 flex items-center gap-3 px-2 py-2">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-primary shadow-[var(--shadow-glow)]">
            <Heart className="size-5 fill-primary-foreground text-primary-foreground" />
          </span>
          <span className="font-display text-lg font-semibold text-sidebar-foreground">Nuestro Espacio</span>
        </Link>
        <Input aria-label="Buscar sección" placeholder="Buscar sección…" value={sectionSearch} onChange={(event) => setSectionSearch(event.target.value)} className="mb-3 h-9" />
        <ScrollArea className="min-h-0 flex-1 pr-2">
          <nav className="space-y-1">
            {CATEGORIES.map((c) => {
              const items = visibleNav.filter((i) => i.cat === c.key);
              if (!items.length) return null;
              return (
                <div key={c.key} className="pb-2">
                  <p className="px-3 pb-1 pt-2 font-display text-[11px] uppercase tracking-[0.18em] text-primary/70">{c.label}</p>
                  {items.map((item) => (
                    <Link key={item.to} to={item.to} className={cn(
                      "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-muted-foreground transition-all duration-200 hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground",
                      isItemActive(pathname, item.to) && "bg-sidebar-accent text-primary shadow-[inset_0_0_18px_color-mix(in_oklab,var(--primary)_10%,transparent)]",
                    )}>
                      <item.icon className="size-4.5" />
                      {menuLabel(item)}
                    </Link>
                  ))}
                </div>
              );
            })}
          </nav>
        </ScrollArea>
        <Link to="/ajustes" className="mt-4 flex items-center gap-3 rounded-2xl border border-sidebar-border bg-card/40 p-3 transition-colors hover:bg-sidebar-accent">
          <Avatar className="size-9 border border-primary/25">
            <AvatarImage src={avatar ?? undefined} alt={profile?.name ?? "Perfil"} />
            <AvatarFallback className="bg-secondary text-xs">{(profile?.name ?? "?").slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{profile?.name ?? "Mi perfil"}</span><span className="block text-[11px] text-muted-foreground">Ajustes</span></span>
          <Settings className="size-4 text-muted-foreground" />
        </Link>
      </aside>

      <div className="lg:pl-64">
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl min-w-0 items-center gap-2 px-3 sm:gap-3 sm:px-4">
          <Link to="/panel" className="flex shrink-0 items-center gap-2 lg:hidden">
            <Heart className="size-5 fill-primary text-primary" />
            <span className="hidden font-display text-base font-semibold tracking-tight min-[390px]:inline lg:text-lg">
              Nuestro Espacio
            </span>
          </Link>

          <nav className="ml-2 hidden min-w-0 items-center gap-1">
            {desktopPrimary.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  "rounded-full px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground xl:px-3",
                  isRouteActive(pathname, item.to) && "bg-accent text-accent-foreground",
                )}
              >
                {item.label}
              </Link>
            ))}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn(
                    "rounded-full px-2.5 text-muted-foreground xl:px-3",
                    desktopMoreActive && "bg-accent text-accent-foreground",
                  )}
                >
                  <LayoutGrid className="size-4" />
                  Más
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52">
                {desktopSecondary.map((item) => (
                  <DropdownMenuItem key={item.to} asChild>
                    <Link to={item.to}>
                      <item.icon className="mr-2 size-4" />
                      {item.label}
                    </Link>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link to="/ajustes">
                    <Settings className="mr-2 size-4" />
                    Ajustes
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </nav>

          <p className="hidden font-display text-lg font-semibold lg:block">{NAV.find((item) => isRouteActive(pathname, item.to))?.label ?? "Nuestro Espacio"}</p>
          <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1">
            {mounted && user && <ThinkingOfYou userId={user.id} name={profile?.name} />}
            {mounted && user && <GlobalSearch />}
            {mounted && user && <NotificationBell userId={user.id} />}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="ml-1 rounded-full ring-offset-background transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                  <Avatar className="size-9 border border-border">
                    <AvatarImage src={avatar ?? undefined} alt={profile?.name ?? "Perfil"} />
                    <AvatarFallback className="bg-secondary text-xs">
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
                <DropdownMenuItem onClick={signOut}>
                  <LogOut className="mr-2 size-4" /> Cerrar sesión
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>
      {mounted && user && <PushBanner userId={user.id} />}
      {locationError && <div role="status" className="border-b border-border bg-accent/40 px-4 py-2 text-xs text-muted-foreground">{locationError} <Link to="/cerca" className="text-primary underline">Ver ubicación</Link></div>}

      <main className="mx-auto min-w-0 max-w-7xl px-3 pb-28 pt-5 sm:px-6 sm:pt-8 lg:px-8 lg:pb-16"><FamilyTabs pathname={pathname} />{!pathname.startsWith("/consejero") && !["/rituales", "/cuidarnos", "/panel"].includes(pathname) && <div className="mb-4 flex justify-end"><AdvisorShortcut subject={NAV.find(item => isRouteActive(pathname,item.to))?.label.toLocaleLowerCase("es") ?? "nuestro día a día"} /></div>}<div key={pathname} className="animate-fade-up">{children}</div></main>
      </div>

      <MusicPlayer />
      <MobileNav pathname={pathname} />
    </div>
  );
}

function MobileNav({ pathname }: { pathname: string }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const primary = NAV.filter((n) => (MOBILE_PRIMARY as readonly string[]).includes(n.to));
  const secondary = NAV.filter((n) => !(MOBILE_PRIMARY as readonly string[]).includes(n.to) && !HIDDEN_IN_MENU.has(n.to));
  const moreActive = secondary.some((n) => isRouteActive(pathname, n.to)) || pathname === "/ajustes";

  const itemClass = (active: boolean) =>
    cn(
      "flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-medium text-muted-foreground transition-colors",
      active && "text-primary",
    );

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border/70 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
      <ul className="mx-auto flex max-w-md items-stretch px-2 py-1">
        {primary.map((item) => (
          <li key={item.to} className="flex min-w-0 flex-1">
            <Link to={item.to} className={itemClass(isRouteActive(pathname, item.to))}>
              <span
                className={cn(
                  "flex h-7 w-12 items-center justify-center rounded-full transition-colors",
                  isRouteActive(pathname, item.to) && "bg-primary/15",
                )}
              >
                <item.icon className="size-5" />
              </span>
              <span className="truncate">{item.label}</span>
            </Link>
          </li>
        ))}
        <li className="flex min-w-0 flex-1">
          <Popover open={moreOpen} onOpenChange={setMoreOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" className={itemClass(moreActive)} aria-label="Más secciones">
                <span
                  className={cn(
                    "flex h-7 w-12 items-center justify-center rounded-full transition-colors",
                    moreActive && "bg-primary/15",
                  )}
                >
                  <LayoutGrid className="size-5" />
                </span>
                Más
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" side="top" sideOffset={10} className="w-[min(23rem,calc(100vw-1.5rem))] border-border/80 bg-background/95 p-3 shadow-lift backdrop-blur-2xl">
              <div className="max-h-[62vh] space-y-3 overflow-y-auto">
                {CATEGORIES.map((c) => (
                  <div key={c.key}>
                    <p className="mb-1 px-2 font-display text-xs uppercase tracking-[0.18em] text-primary/80">{c.label}</p>
                    <div className="grid grid-cols-3 gap-1">
                      {secondary.filter((i) => i.cat === c.key).map((item) => (
                        <Link
                          key={item.to}
                          to={item.to}
                          onClick={() => setMoreOpen(false)}
                          className={cn(
                            "group flex flex-col items-center gap-1.5 rounded-2xl px-1 py-2.5 text-center text-[11px] font-medium leading-tight text-muted-foreground transition-all duration-200 hover:-translate-y-0.5 hover:bg-accent hover:text-foreground active:scale-95",
                            isItemActive(pathname, item.to) && "bg-primary/15 text-primary",
                          )}
                        >
                          <span className="flex size-10 items-center justify-center rounded-xl bg-background/50 ring-1 ring-border transition-colors group-hover:ring-primary/40"><item.icon className="size-5" /></span>
                          {menuLabel(item)}
                        </Link>
                      ))}
                    </div>
                  </div>
                ))}
                <Link to="/ajustes" onClick={() => setMoreOpen(false)} className="flex items-center gap-2 rounded-2xl px-3 py-2 text-sm text-muted-foreground hover:bg-accent"><Settings className="size-4" /> Ajustes</Link>
              </div>
            </PopoverContent>
          </Popover>
        </li>
      </ul>
    </nav>
  );
}
