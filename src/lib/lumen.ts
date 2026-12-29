import { AREAS } from "./navigation";
import { SCREEN_DESIGN } from "./screen-design";

export function normalizeSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}
export function escapeLike(value: string): string {
  return "%" + value.replace(/[\\%_]/g, (match) => "\\" + match) + "%";
}
type SectionResult = { to: string; title: string; sub: string };
export function searchSections(query: string): SectionResult[] {
  const items = new Map<string, SectionResult>();
  for (const a of AREAS) {
    items.set(a.to, { to: a.to, title: a.label, sub: a.description });
    for (const g of a.groups)
      for (const item of g.items)
        if (!items.has(item.to))
          items.set(item.to, { to: item.to, title: item.label, sub: g.label + " · " + a.label });
  }
  items.set("/ajustes", { to: "/ajustes", title: "Ajustes", sub: "Cuenta y privacidad" });
  items.set("/cerca", { to: "/cerca", title: "Ubicación voluntaria", sub: "Privacidad" });
  const words = normalizeSearch(query).split(" ").filter(Boolean);
  const results = [...items.values()].filter((r) =>
    words.every((w) => normalizeSearch(r.title + " " + r.sub).includes(w)),
  );
  const target = normalizeSearch(query);
  return target
    ? results.sort(
        (a, b) =>
          Number(normalizeSearch(b.title).startsWith(target)) -
          Number(normalizeSearch(a.title).startsWith(target)),
      )
    : results;
}
export function safeInternalHref(href: string | null | undefined, origin: string) {
  if (!href) return null;
  try {
    const url = new URL(href, origin);
    if (url.origin !== origin || (url.protocol !== "https:" && url.protocol !== "http:"))
      return null;
    if (
      !(url.pathname in SCREEN_DESIGN) &&
      !/^\/notas\/[^/]+$/.test(url.pathname) &&
      !["/fotos", "/citas"].includes(url.pathname)
    )
      return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}
export function positiveNumber(value: string): number | null {
  if (!value.trim()) return null;
  const result = Number(value);
  return Number.isFinite(result) && result > 0 ? result : null;
}
export function unreadLabel(count: number) {
  return count > 0
    ? { badge: count > 99 ? "99+" : String(count), label: "Notificaciones, " + count + " sin leer" }
    : { badge: "", label: "Notificaciones" };
}

const REALTIME_RELATED: Record<string, string[]> = {
  profiles: ["libro"],
  notes: ["note", "stats", "buscar", "libro"],
  photos: ["stats", "photo-comments", "photo-reactions", "buscar", "libro"],
  events: ["stats", "event-responses", "buscar", "libro"],
  wishes: ["stats", "buscar"],
  notifications: ["activity", "notifications-count"],
  couple_members: [
    "couple",
    "scheduled-note",
    "libro",
    "profiles",
    "notes",
    "note",
    "milestones",
    "photos",
    "videos_diarios",
    "events",
    "buscar",
  ],
  private_messages: ["private-messages"],
  private_message_reactions: ["private-messages"],
  time_capsules: ["time-capsules", "buscar"],
  couple_tasks: ["tasks", "buscar"],
  couple_goals: ["goals", "buscar"],
  goal_contributions: ["goals", "goal-contributions"],
  couple_checkins: ["checkins"],
  couple_agreements: ["agreements"],
  love_letters: ["love-letters", "buscar"],
  dedicated_books: ["dedicated-books"],
  recipes: ["buscar"],
  watchlist: ["buscar"],
  places: ["buscar"],
  promises: ["buscar"],
  surprises: ["buscar"],
  compliments: ["buscar"],
  coupons: ["buscar"],
  videos_diarios: ["buscar", "libro"],
  dedications: ["buscar", "libro"],
  songs: ["buscar", "libro"],
  quotes: ["buscar"],
  milestones: ["buscar", "libro"],
  challenges: ["buscar"],
  fun_items: ["buscar"],
  couple_rituals: ["buscar"],
  care_cards: ["buscar"],
};
export function unionRealtimeTables(groups: readonly (readonly string[])[]): string[] {
  return [...new Set(groups.flat().filter(Boolean))].sort();
}
export function relatedQueryKeys(tables: readonly string[]): string[] {
  return [
    ...new Set(tables.flatMap((t) => [t, t.replaceAll("_", "-"), ...(REALTIME_RELATED[t] ?? [])])),
  ];
}
