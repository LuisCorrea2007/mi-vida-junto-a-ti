export const IDEA_LIMIT = 60;
export type Preference = "any" | "home" | "out" | "project";
export type IdeaSource = "places" | "wishes" | "recipes" | "watchlist" | "couple_goals";
export type DateCriteria = { preference: Preference; minutes: number; budget: number | null };
export type DateIdea = {
  id: string;
  owner: string;
  name: string;
  source: IdeaSource;
  preference: Exclude<Preference, "any">;
  minutes: number | null;
  budget: number | null;
  favorite: boolean;
  visited: boolean;
  votes: number;
  location: string;
};
const clean = (s: string, max: number) => s.trim().slice(0, max);
export function rankDateIdeas(
  rows: DateIdea[],
  criteria: DateCriteria,
  owners: readonly string[],
): DateIdea[] {
  if (
    !Number.isFinite(criteria.minutes) ||
    criteria.minutes <= 0 ||
    (criteria.budget !== null && (!Number.isFinite(criteria.budget) || criteria.budget < 0))
  )
    return [];
  const known = (n: number | null) => (n !== null && Number.isFinite(n) && n >= 0 ? n : null);
  const score = (i: DateIdea) =>
    (i.minutes !== null ? 5 : 0) +
    (i.budget !== null && criteria.budget !== null ? 5 : 0) +
    (i.favorite ? 3 : 0) +
    Math.min(i.votes, 2) * 2 +
    (!i.visited ? 1 : 0);
  return rows
    .filter(
      (i) =>
        owners.includes(i.owner) &&
        !!i.id &&
        !!i.name.trim() &&
        (criteria.preference === "any" || i.preference === criteria.preference),
    )
    .map((i) => ({ ...i, minutes: known(i.minutes), budget: known(i.budget) }))
    .filter(
      (i) =>
        (i.minutes === null || i.minutes <= criteria.minutes) &&
        (criteria.budget === null || i.budget === null || i.budget <= criteria.budget),
    )
    .sort(
      (a, b) => score(b) - score(a) || a.source.localeCompare(b.source) || a.id.localeCompare(b.id),
    )
    .slice(0, 6);
}
export type DateDraft = {
  id: string;
  title: string;
  description: string;
  location: string;
  date: string;
  time: string;
};
export function createDateDraft(
  idea: DateIdea,
  owner: string,
  criteria: DateCriteria,
  date: string,
  id: string,
): DateDraft {
  const own = idea.owner === owner;
  const prefix =
    idea.source === "recipes"
      ? "Cocinar: "
      : idea.source === "watchlist"
        ? "Ver: "
        : idea.source === "couple_goals"
          ? "Planear: "
          : "";
  return {
    id,
    title: own ? clean(prefix + idea.name, 140) : "Nuestra próxima cita",
    location: own ? clean(idea.location, 160) : "",
    description: `Tiempo elegido: ${criteria.minutes} min.${criteria.budget === null ? "" : ` Tope elegido: $ ${criteria.budget.toFixed(2)} (no es un gasto real).`}`,
    date,
    time: "",
  };
}
const validDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export function proposalPayload(draft: DateDraft, owner: string, today: string) {
  if (
    !owner ||
    !draft.title.trim() ||
    !validDate(draft.date) ||
    draft.date < today ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(draft.id) ||
    (draft.time !== "" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time))
  )
    throw Error("Revisa el título, fecha y hora antes de proponer.");
  return {
    id: draft.id,
    user_id: owner,
    title: clean(draft.title, 140),
    description: clean(draft.description, 2000) || null,
    location: clean(draft.location, 160) || null,
    date: draft.date,
    time: draft.time || null,
    category: "cita",
    is_recurring: false,
    recurrence_rule: null,
    reminder_minutes: null,
  };
}
export type DatePayload = ReturnType<typeof proposalPayload>;
type Stored = Omit<
  DatePayload,
  "is_recurring" | "category" | "recurrence_rule" | "reminder_minutes"
> & {
  is_recurring: boolean;
  category: string;
  recurrence_rule: string | null;
  reminder_minutes: number | null;
};
function exact(row: Stored, p: DatePayload) {
  return (
    row.id === p.id &&
    row.user_id === p.user_id &&
    row.title === p.title &&
    row.description === p.description &&
    row.location === p.location &&
    row.date === p.date &&
    (row.time === p.time || row.time === p.time + ":00") &&
    row.category === p.category &&
    row.is_recurring === p.is_recurring &&
    row.recurrence_rule === p.recurrence_rule &&
    row.reminder_minutes === p.reminder_minutes
  );
}
// A failed receipt can represent an already committed insert. Never generate a
// second ID or overwrite an existing row on retry, and validate the full owner payload.
export async function saveDateProposal(
  p: DatePayload,
  deps: { current: () => boolean; read: () => Promise<Stored | null>; insert: () => Promise<void> },
): Promise<"created" | "verified"> {
  const guard = () => {
    if (!deps.current()) throw Error("El espacio cambió. Revisa el plan de nuevo.");
  };
  const verify = (row: Stored) => {
    if (!exact(row, p)) throw Error("La propuesta cambió. Revisa el calendario antes de repetir.");
    return "verified" as const;
  };
  guard();
  const prior = await deps.read();
  guard();
  if (prior) return verify(prior);
  try {
    await deps.insert();
    guard();
    return "created";
  } catch (error) {
    guard();
    const stored = await deps.read();
    guard();
    if (stored) return verify(stored);
    throw error;
  }
}
/** Keep an exact immutable proposal until confirmed or explicitly reviewed. */
export function createDateAttempt() {
  let pending: DatePayload | null = null;
  return {
    freeze(next: DatePayload) {
      if (!pending) pending = { ...next };
      return { ...pending };
    },
    payload() {
      return pending ? { ...pending } : null;
    },
    pending() {
      return pending !== null;
    },
    clear() {
      pending = null;
    },
  };
}
