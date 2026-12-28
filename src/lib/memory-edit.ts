import type { QueryClient } from "@tanstack/react-query";
import { normalizeSearch } from "./lumen";
const DAY = 86_400_000;
function dayNumber(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Elige una fecha válida");
  const ms = Date.parse(value + "T00:00:00Z");
  if (
    !Number.isFinite(ms) ||
    new Date(ms).toISOString().slice(0, 10) !== value ||
    value.startsWith("0000")
  )
    throw new Error("Elige una fecha válida");
  return ms / DAY;
}

export function calendarAge(date: string, today: string): string {
  let days: number;
  try {
    days = dayNumber(today) - dayNumber(date);
  } catch {
    return "Fecha no disponible";
  }
  if (days < 0) return "Muy pronto";
  if (days === 0) return "Hoy mismo";
  if (days < 30) return `Hace ${days} ${days === 1 ? "día" : "días"}`;
  if (days < 365) {
    const months = Math.floor(days / 30);
    return `Hace ${months} ${months === 1 ? "mes" : "meses"}`;
  }
  const years = Math.floor(days / 365);
  return `Hace ${years} ${years === 1 ? "año" : "años"}`;
}

export function formatMemoryDate(date: string): string {
  try {
    return new Date(dayNumber(date) * DAY).toLocaleDateString("es", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  } catch {
    return "Fecha no disponible";
  }
}

export function milestonePatch(form: { title: string; description: string; date: string }) {
  const title = form.title.trim().slice(0, 140);
  if (!title) throw new Error("Ponle nombre al momento");
  dayNumber(form.date);
  return { title, description: form.description.trim().slice(0, 2000) || null, date: form.date };
}

type SearchNote = {
  id: string;
  title: string;
  content: string;
  category: string;
  is_favorite: boolean;
  user_id: string;
  created_at: string;
};
export type NotesFilters = {
  query: string;
  category: string;
  favorite: boolean;
  author: "todos" | "mias" | "pareja";
  userId: string | undefined;
  partnerId: string | null | undefined;
  order: "recientes" | "antiguas";
};
export function filterNotes<T extends SearchNote>(notes: readonly T[], options: NotesFilters): T[] {
  const q = normalizeSearch(options.query);
  return notes
    .filter((n) => {
      if (
        options.author !== "todos" &&
        (!options.userId ||
          (options.author === "mias"
            ? n.user_id !== options.userId
            : !options.partnerId || n.user_id !== options.partnerId))
      )
        return false;
      return (
        (!q || normalizeSearch(n.title).includes(q) || normalizeSearch(n.content).includes(q)) &&
        (options.category === "todas" || n.category === options.category) &&
        (!options.favorite || n.is_favorite)
      );
    })
    .sort(
      (a, b) =>
        (options.order === "recientes" ? -1 : 1) *
          (Date.parse(a.created_at) - Date.parse(b.created_at)) || a.id.localeCompare(b.id),
    );
}

/** Match only the explicit memory-list query scopes introduced by this vertical.
 * Other account/detail caches are not guessed or removed by shape. */
export function obsoleteMemoryScope(
  key: readonly unknown[],
  userId: string,
  partnerId: string | null,
): boolean {
  if (key[0] === "notes" && typeof key[1] === "object" && key[1] !== null) {
    const filter = key[1] as Record<string, unknown>;
    return (
      filter["userId"] === userId && "partnerId" in filter && filter["partnerId"] !== partnerId
    );
  }
  if (
    (key[0] === "milestones" && key[1] === "diary") ||
    (key[1] === "timeline" &&
      ["photos", "notes", "events", "videos_diarios", "milestones"].includes(String(key[0])))
  )
    return key[2] === userId && key.length >= 4 && key[3] !== partnerId;
  return false;
}

export function purgeObsoleteMemoryScope(
  qc: QueryClient,
  userId: string,
  partnerId: string | null,
): void {
  const predicate = (q: { queryKey: readonly unknown[] }) =>
    obsoleteMemoryScope(q.queryKey, userId, partnerId);
  void qc.cancelQueries({ predicate });
  qc.removeQueries({ predicate, type: "inactive" });
}
