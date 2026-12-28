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
} from "lucide-react";
import { AREAS, familyOf, routeArea, isRouteActive, type Area } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import arcade from "@/assets/arcade-room.jpg";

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
  return (
    <nav aria-label="Navegación principal" className="area-nav">
      <ul className="area-nav-list">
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
                <span className="area-nav-indicator" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
export function FamilyTabs({ pathname }: { pathname: string }) {
  const a = routeArea(pathname),
    group = familyOf(pathname);
  if (!a || !group || pathname === a.to) return null;
  return (
    <div className="mb-5 space-y-3">
      <Link
        to={a.to}
        className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-primary"
      >
        <ChevronLeft className="size-4" />
        {a.label}
      </Link>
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
  return (
    <div className="space-y-6">
      <section className="hub-hero">
        <div className="hub-hero-pattern" aria-hidden="true" />
        <div className="relative">
          <span className="hub-eyebrow">Nuestro Espacio</span>
          <h1 className="mt-2 text-3xl font-bold sm:text-4xl">{area.label}</h1>
          <p className="mt-2 max-w-lg text-sm text-stone-200 sm:text-base">{area.description}</p>
        </div>
        <Icon className="hub-hero-icon" aria-hidden="true" />
      </section>
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {area.groups.map((g, i) => {
          const G = icons[g.icon];
          const photo = area.to === "/juntos" && i === 1 ? arcade : null;
          return (
            <article key={g.label} className="hub-card">
              <Link to={g.items[0].to} className="hub-card-link group">
                <div className={cn("hub-art", `hub-art-${i % 3}`)}>
                  {photo ? (
                    <img
                      src={photo}
                      alt=""
                      className="h-full w-full object-cover"
                      loading="eager"
                    />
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
                <h2 className="mt-4 font-semibold text-lg">{g.label}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{g.description}</p>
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
