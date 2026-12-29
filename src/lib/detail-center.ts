import { AREAS } from "./navigation";

const detailGroup = AREAS[1].groups[2];
type DetailPath = (typeof detailGroup.items)[number]["to"];
export const DETAIL_INTENTS = [
  { id: "affection", label: "Expresar cariño", primary: "/cartas" },
  { id: "experience", label: "Regalar una experiencia", primary: "/cupones" },
  { id: "commitment", label: "Recordar un compromiso", primary: "/promesas" },
  { id: "future", label: "Preparar una sorpresa", primary: "/sorpresas" },
] as const satisfies readonly { id: string; label: string; primary: DetailPath }[];
export type DetailIntent = (typeof DETAIL_INTENTS)[number]["id"];
export type DetailFilter = "all" | DetailIntent;
type DetailInfo = { description: string; keywords: string; intents: readonly DetailIntent[] };

const detailInfo = {
  "/cartas": {
    description: "Escribir una carta para que la abra cuando quiera.",
    keywords: "carta sobre mensaje palabras escribir amor",
    intents: ["affection"],
  },
  "/cupones": {
    description: "Regalar un plan, un favor o una experiencia que pueda canjear.",
    keywords: "cupón canjear regalo experiencia masaje cita vale",
    intents: ["experience"],
  },
  "/cumplidos": {
    description: "Dejarle algo bonito que pueda releer cuando lo necesite.",
    keywords: "cumplido frase halago gratitud ánimo cariño",
    intents: ["affection"],
  },
  "/sorpresas": {
    description: "Preparar un mensaje para una fecha especial.",
    keywords: "sorpresa fecha futuro aniversario cumpleaños regalo",
    intents: ["future", "experience"],
  },
  "/dedicatorias": {
    description: "Dedicar una carta, un enlace, una foto o un archivo.",
    keywords: "dedicación audiovisual canción video enlace foto archivo",
    intents: ["affection"],
  },
  "/promesas": {
    description: "Guardar un compromiso y recordar juntos su progreso.",
    keywords: "promesa compromiso acuerdo recordar meta pendiente",
    intents: ["commitment"],
  },
} satisfies Record<DetailPath, DetailInfo>;

// Route and label always derive from the established navigation catalog.
export const DETAIL_TYPES = detailGroup.items.map((item) => ({
  ...item,
  ...detailInfo[item.to],
}));
export type DetailType = (typeof DETAIL_TYPES)[number];

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
}
/** Local-only filter over six static types; never over personal contents. */
export function filterDetails(intent: string, query: string): DetailType[] {
  if (query.length > 120) return [];
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
  return DETAIL_TYPES.filter((item) => {
    const intentions: readonly DetailIntent[] = item.intents;
    if (intent !== "all" && !intentions.some((value) => value === intent)) return false;
    const corpus = normalize([item.label, item.description, item.keywords].join(" "));
    return words.every((word) => corpus.includes(word));
  });
}
/** Only the intent's actual preferred destination; never invent or promote a
 * route not present in the filtered list. "All" intentionally has no default. */
export function recommendedDetail(intent: string, results: readonly DetailType[]) {
  const primary = DETAIL_INTENTS.find((value) => value.id === intent)?.primary;
  return results.some((result) => result.to === primary) ? primary : undefined;
}
