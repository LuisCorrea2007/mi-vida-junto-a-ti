import { BrandMark } from "@/components/brand-mark";
import type { CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSignedUrl } from "@/lib/media";
import { supabase } from "@/integrations/supabase/client";
import { sectionNavIndex } from "@/lib/screen-design";
import { Link } from "@tanstack/react-router";
import {
  Home,
  Heart,
  Images,
  CalendarHeart,
  Dices,
  BarChart3,
  MessageCircleHeart,
  Handshake,
  Gift,
  NotebookPen,
  BookOpen,
  ListChecks,
  Clapperboard,
  ArrowUpRight,
  ChevronLeft,
  ChevronDown,
  LayoutGrid,
  Check,
} from "lucide-react";
import { AREAS, featureNavigation, routeArea, isRouteActive, type Area } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import arcade from "@/assets/arcade-room.webp";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
  DropdownMenuGroup, DropdownMenuLabel, DropdownMenuItem, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { DetailCenter } from "@/components/detail-center";

const icons = {
  Home,
  Heart,
  Images,
  CalendarHeart,
  Dices,
  BarChart3,
  MessageCircleHeart,
  Handshake,
  Gift,
  NotebookPen,
  BookOpen,
  ListChecks,
  Clapperboard,
};
export function AreaNav({ pathname }: { pathname: string }) {
  const active = routeArea(pathname);
  const activeIndex = sectionNavIndex(pathname);
  return (
    <nav aria-label="Navegación principal" className="area-nav">
      <div className="lumen-nav-kicker" aria-hidden="true">
        <BrandMark size={34} className="rounded-xl" />
        <span>
          Su espacio<small>Un lugar para los dos</small>
        </span>
      </div>
      <ul
        className="area-nav-list"
        style={
          {
            "--active-index": Math.max(0, activeIndex),
            "--active-opacity": activeIndex < 0 ? 0 : 1,
          } as CSSProperties
        }
      >
        {AREAS.map((a) => {
          const Icon = icons[a.icon];
          const selected = a.to === active?.to;
          return (
            <li key={a.to}>
              <Link
                to={a.to}
                aria-current={selected ? "page" : undefined}
                className={cn("area-nav-link", selected && "is-active")}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span>{a.label}</span>
                <span className="lumen-nav-link-dot" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
export function FamilyTabs({ pathname }: { pathname: string }) {
  const context = featureNavigation(pathname);
  if (!context) return null;
  const { area: a, family: group, groups } = context;
  return (
    <div className="feature-navigation mb-4">
      <div className="feature-navigation-tools">
        <Link
          to={a.to}
          className="feature-back inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary"
        >
          <ChevronLeft className="size-4 shrink-0" aria-hidden="true" />
          <span>{a.label}</span>
        </Link>
        {groups.some((g) => g.label !== group.label) && (
          <DropdownMenu key={pathname}>
            <DropdownMenuTrigger asChild>
              <button type="button" className="feature-sections" aria-label={`Secciones de ${a.label}`}>
                <LayoutGrid size={16} aria-hidden="true" />
                <span>Secciones</span>
                <ChevronDown size={14} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={8} collisionPadding={8} className="feature-sections-menu">
              {groups.map((g, index) => {
                const G = icons[g.icon];
                return (
                  <DropdownMenuGroup key={g.label}>
                    {index > 0 && <DropdownMenuSeparator />}
                    <DropdownMenuLabel className="feature-sections-label">
                      <G size={16} aria-hidden="true" /> <span>{g.label}</span>
                    </DropdownMenuLabel>
                    {g.items.map((item) => (
                      <DropdownMenuItem key={item.to} asChild>
                        <Link to={item.to} aria-current={item.current ? "page" : undefined}>
                          <span>{item.label}</span>
                          {item.current && <Check className="feature-sections-check" aria-hidden="true" />}
                        </Link>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {group.items.length > 1 && (
        <nav aria-label={group.label} className="section-tabs">
          {group.items.map((i) => (
            <Link
              key={i.to}
              to={i.to}
              aria-current={isRouteActive(pathname, i.to) ? "page" : undefined}
              className={cn("section-chip", isRouteActive(pathname, i.to) && "is-active")}
            >
              {i.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
export function AreaHub({ area }: { area: Area }) {
  const Icon = icons[area.icon];
  const { data: photos } = useQuery({
    queryKey: ["photos", "recent"],
    enabled: area.to === "/recuerdos",
    queryFn: async () => {
      const { data, error } = await supabase
        .from("photos")
        .select("id,file_path,caption")
        .order("created_at", { ascending: false })
        .limit(4);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: memoryCover } = useSignedUrl(
    area.to === "/recuerdos" ? photos?.[0]?.file_path : null,
  );
  const { data: profiles } = useQuery({
    queryKey: ["profiles", "hub-pair"],
    enabled: area.to === "/nosotros",
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id,name,avatar_url")
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
  const pair = area.to === "/nosotros" ? profiles?.slice(0, 2) : undefined;
  const { data: firstAvatar } = useSignedUrl(pair?.[0]?.avatar_url);
  const { data: secondAvatar } = useSignedUrl(pair?.[1]?.avatar_url);
  return (
    <div className="prisma-hub space-y-6">
      <section className="hub-hero" data-hub={area.to.slice(1)}>
        <div className="hub-hero-pattern" aria-hidden="true" />
        <div className="relative">
          <span className="hub-eyebrow">Nuestro Espacio</span>
          <h1 className="mt-2 text-3xl font-bold sm:text-4xl">{area.label}</h1>
          <p className="mt-2 max-w-lg text-sm text-muted-foreground sm:text-base">
            {area.description}
          </p>
          {area.to === "/recuerdos" && (
            <a
              href="#memory-timeline-title"
              className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border bg-card/65 px-3 text-sm font-semibold text-primary"
            >
              <CalendarHeart className="size-4 shrink-0" aria-hidden="true" /> Ver línea de tiempo
            </a>
          )}
        </div>
        {area.to === "/nosotros" && pair?.length ? (
          <div className="hub-pair" aria-hidden="true">
            {pair.map((person, i) => (
              <div key={person.id} className="hub-pair-avatar">
                {(i === 0 ? firstAvatar : secondAvatar) ? (
                  <img
                    src={i === 0 ? (firstAvatar ?? undefined) : (secondAvatar ?? undefined)}
                    alt=""
                  />
                ) : (
                  <span>{person.name?.trim().slice(0, 1).toUpperCase() ?? "?"}</span>
                )}
              </div>
            ))}
            <Heart className="hub-pair-heart size-4" fill="currentColor" />
          </div>
        ) : area.to === "/recuerdos" && memoryCover ? (
          <div className="hub-memory-cover">
            <img src={memoryCover} alt="" />
          </div>
        ) : (
          <Icon className="hub-hero-icon" aria-hidden="true" />
        )}
      </section>
      <div
        className="lumen-hub-grid prisma-hub-grid grid gap-4 md:grid-cols-2 lg:grid-cols-3"
        data-area={area.to.slice(1)}
      >
        {area.groups.map((g, i) => {
          if (area.to === "/nosotros" && g.label === "Detalles de amor") {
            return <DetailCenter key={g.label} />;
          }
          const G = icons[g.icon];
          const photo =
            area.to === "/juntos" && i === 1
              ? arcade
              : area.to === "/recuerdos" && i === 0
                ? memoryCover
                : null;
          return (
            <article key={g.label} className="hub-card lumen-feature-tile">
              <Link to={g.items[0].to} className="hub-card-link group">
                <div className={cn("hub-art", `hub-art-${i % 3}`)}>
                  {photo ? (
                    <img src={photo} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <>
                      <div className="hub-orbit" />
                      <G className="relative size-12 stroke-[1.4]" aria-hidden="true" />
                    </>
                  )}
                  <span className="hub-arrow">
                    <ArrowUpRight className="size-4" />
                  </span>
                </div>
                <div className="prisma-hub-card-copy">
                  <h2 className="font-semibold text-lg">{g.label}</h2>
                  <p className="text-sm text-muted-foreground">{g.description}</p>
                </div>
              </Link>
              {g.items.length > 1 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {g.items.map((item) => (
                    <Link key={item.to} to={item.to} className="hub-chip">
                      {item.label}
                    </Link>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
      {area.to === "/recuerdos" && (
        <Link
          to="/cartas"
          className="flex min-h-12 items-center gap-3 rounded-xl border bg-card px-4 text-sm font-medium"
        >
          <Gift className="size-5 text-primary" />
          Cartas guardadas <ArrowUpRight className="ml-auto size-4" />
        </Link>
      )}
    </div>
  );
}
