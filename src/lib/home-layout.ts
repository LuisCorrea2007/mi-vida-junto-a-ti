/** Versioned, local-only presentation preferences. Never store relationship data here. */
export const WIDGETS = [
  { id: "events", title: "Próximas citas" },
  { id: "tasks", title: "Pendientes de los dos" },
  { id: "notes", title: "Últimas notas" },
  { id: "activity", title: "Actividad de tu pareja" },
  { id: "photos", title: "Recuerdos recientes", wide: true },
  { id: "mood", title: "Cómo estamos", wide: true },
  { id: "capsule", title: "Próxima cápsula" },
  { id: "challenge", title: "Reto de hoy" },
  { id: "stats", title: "Nuestra historia en números" },
  { id: "question", title: "Pregunta de hoy" },
  { id: "memories", title: "Nuestros recuerdos", wide: true },
] as const;
export const SHORTCUTS = [
  { id: "messages", label: "Enviar mensaje", to: "/mensajes" },
  { id: "connection", label: "Compartir cómo estoy", to: "/conexion" },
  { id: "gallery", label: "Guardar recuerdo", to: "/galeria" },
  { id: "calendar", label: "Crear una cita", to: "/calendario" },
  { id: "tasks", label: "Nuestra lista", to: "/tareas" },
  { id: "cinema", label: "Cine juntos", to: "/cine" },
  { id: "notes", label: "Escribir una nota", to: "/notas" },
  { id: "goals", label: "Nuestras metas", to: "/metas" },
  { id: "memories", label: "Nuestra historia", to: "/recuerdos" },
  { id: "wishes", label: "Lista de deseos", to: "/deseos" },
  { id: "letters", label: "Nuestras cartas", to: "/cartas" },
  { id: "capsules", label: "Cápsulas del tiempo", to: "/capsulas" },
  { id: "places", label: "Lugares por descubrir", to: "/lugares" },
  { id: "games", label: "Jugar juntos", to: "/juegos" },
  { id: "plans", label: "Planes para dos", to: "/planes" },
  { id: "diary", label: "Nuestro diario", to: "/diario" },
] as const;

export type WidgetId = (typeof WIDGETS)[number]["id"];
export type ShortcutId = (typeof SHORTCUTS)[number]["id"];
export type HomeWidget = { id: WidgetId; visible: boolean };
export type HomePreferences = { version: 1; widgets: HomeWidget[]; shortcuts: ShortcutId[] };
export const MAX_SHORTCUTS = 8;
export const DEFAULT_HOME: HomePreferences = {
  version: 1,
  widgets: WIDGETS.map(({ id }) => ({ id, visible: true })),
  shortcuts: ["messages", "connection", "gallery", "calendar", "tasks", "cinema"],
};
const widgetIds = new Set<string>(WIDGETS.map(({ id }) => id));
const shortcutIds = new Set<string>(SHORTCUTS.map(({ id }) => id));
const isWidget = (id: unknown): id is WidgetId => typeof id === "string" && widgetIds.has(id);
const isShortcut = (id: unknown): id is ShortcutId => typeof id === "string" && shortcutIds.has(id);

function defaults(): HomePreferences {
  return {
    version: 1,
    widgets: DEFAULT_HOME.widgets.map((w) => ({ ...w })),
    shortcuts: [...DEFAULT_HOME.shortcuts],
  };
}

export function homePreferenceKey(owner: string) {
  return "ne-home-layout-v1:" + encodeURIComponent(owner);
}

/** Only enum values and booleans survive validation, even for hand-edited storage. */
export function normalizeHomePreferences(value: unknown): HomePreferences {
  if (!value || typeof value !== "object") return defaults();
  const input = value as Record<string, unknown>;
  if (input["version"] !== 1) return defaults();

  const widgets: HomeWidget[] = [];
  const seen = new Set<WidgetId>();
  if (Array.isArray(input["widgets"])) {
    for (const candidate of input["widgets"]) {
      if (!candidate || typeof candidate !== "object") continue;
      const id: unknown = candidate.id;
      const visible: unknown = candidate.visible;
      if (!isWidget(id) || typeof visible !== "boolean" || seen.has(id)) continue;
      widgets.push({ id, visible });
      seen.add(id);
      if (seen.size >= WIDGETS.length) break;
    }
  }
  // A later release may introduce extra widgets; give each a sensible default.
  for (const widget of DEFAULT_HOME.widgets) if (!seen.has(widget.id)) widgets.push({ ...widget });

  const shortcuts = Array.isArray(input["shortcuts"])
    ? [...new Set(input["shortcuts"].filter(isShortcut))].slice(0, MAX_SHORTCUTS)
    : [...DEFAULT_HOME.shortcuts];

  return { version: 1, widgets, shortcuts };
}
export function readHomePreferences(
  storage: Pick<Storage, "getItem">,
  owner: string,
): HomePreferences {
  if (!owner) return defaults();
  try {
    const value = storage.getItem(homePreferenceKey(owner));
    return value && value.length <= 8_192
      ? normalizeHomePreferences(JSON.parse(value))
      : defaults();
  } catch {
    return defaults();
  }
}
export function saveHomePreferences(
  storage: Pick<Storage, "setItem">,
  owner: string,
  value: HomePreferences,
) {
  if (!owner) return false;
  try {
    storage.setItem(homePreferenceKey(owner), JSON.stringify(normalizeHomePreferences(value)));
    return true;
  } catch {
    return false;
  }
}
export function moveHomeItem<T>(items: readonly T[], from: number, direction: -1 | 1): T[] {
  const next = [...items];
  const to = from + direction;
  if (!Number.isInteger(from) || from < 0 || from >= next.length || to < 0 || to >= next.length)
    return next;
  const item = next.splice(from, 1);
  next.splice(to, 0, ...item);
  return next;
}
export function toggleWidget(p: HomePreferences, id: WidgetId): HomePreferences {
  return { ...p, widgets: p.widgets.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)) };
}
export function toggleShortcut(p: HomePreferences, id: ShortcutId): HomePreferences {
  if (!isShortcut(id)) return p;
  if (p.shortcuts.includes(id)) return { ...p, shortcuts: p.shortcuts.filter((x) => x !== id) };
  if (p.shortcuts.length >= MAX_SHORTCUTS) return p;
  return { ...p, shortcuts: [...p.shortcuts, id] };
}

/** Use date-only UTC math for civil-day differences; never subtract local DST timestamps. */
function dayIndex(value: string | null): number | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const timestamp = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value)
    return null;
  return timestamp / 86_400_000;
}
function delta(date: string | null, today: string) {
  const a = dayIndex(date);
  const b = dayIndex(today);
  return a === null || b === null ? null : a - b;
}
export function upcomingLabel(date: string, today: string) {
  const diff = delta(date, today);
  return diff === null
    ? "Fecha pendiente"
    : diff < 0
      ? "Pasada"
      : diff === 0
        ? "Hoy"
        : diff === 1
          ? "Mañana"
          : `En ${diff} días`;
}
export function taskDueLabel(date: string | null, today: string) {
  const diff = delta(date, today);
  if (diff === null) return { label: "Sin fecha", overdue: false };
  if (diff < 0)
    return { label: `Vencida · ${-diff} ${diff === -1 ? "día" : "días"}`, overdue: true };
  return { label: upcomingLabel(date!, today), overdue: false };
}
