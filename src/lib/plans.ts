import { makeIcs } from "./flow";

export type EventPlan = Parameters<typeof makeIcs>[0] & {
  is_recurring?: boolean;
  recurrence_rule?: string | null;
  reminder_minutes?: number | null;
};
export const RECURRENCES = [
  ["none", "No se repite"],
  ["FREQ=DAILY", "Cada día"],
  ["FREQ=WEEKLY", "Cada semana"],
  ["FREQ=MONTHLY", "Cada mes"],
  ["FREQ=YEARLY", "Cada año"],
] as const;
export type Recurrence = (typeof RECURRENCES)[number][0];
export const REMINDERS = [0, 5, 15, 30, 60, 1440] as const;
export function recurrenceFor(
  event: Pick<EventPlan, "is_recurring" | "recurrence_rule">,
): Recurrence {
  if (!event.is_recurring) return "none";
  // Unknown legacy rules are intentionally not reinterpreted.
  return RECURRENCES.find(([rule]) => rule === event.recurrence_rule)?.[0] ?? "none";
}
const DAY = 86_400_000;
const utcDate = (key: string): Date | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const d = new Date(key + "T00:00:00.000Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === key ? d : null;
};
const dateKey = (d: Date) => d.toISOString().slice(0, 10);
export function planWindow(today: string, year: number, month: number) {
  const first = dateKey(new Date(Date.UTC(year, month, 1)));
  const last = dateKey(new Date(Date.UTC(year, month + 1, 0)));
  const from = utcDate(today);
  if (!from || today < first || today > last) return { start: first, end: last };
  const nextYear = new Date(from);
  nextYear.setUTCFullYear(from.getUTCFullYear() + 1);
  return { start: first, end: dateKey(nextYear) };
}
/** Bounded Gregorian date-only expansion; skips invalid monthly/yearly dates
 * rather than silently moving them, matching the exported RFC5545 RRULE. */
export function occurrences<T extends EventPlan>(
  event: T,
  start: string,
  end: string,
  maxOccurrences = 801,
): T[] {
  const original = utcDate(event.date);
  const first = utcDate(start);
  const last = utcDate(end);
  if (!original || !first || !last || first > last || event.date > end) return [];
  const rule = recurrenceFor(event);
  if (rule === "none") return event.date >= start ? [event] : [];
  const boundedLast = Math.min(last.getTime(), first.getTime() + DAY * 800);
  const result: T[] = [];
  for (let ms = Math.max(original.getTime(), first.getTime()); ms <= boundedLast; ms += DAY) {
    const d = new Date(ms);
    const diff = (ms - original.getTime()) / DAY;
    const matches =
      rule === "FREQ=DAILY" ||
      (rule === "FREQ=WEEKLY" && diff % 7 === 0) ||
      (rule === "FREQ=MONTHLY" && d.getUTCDate() === original.getUTCDate()) ||
      (rule === "FREQ=YEARLY" &&
        d.getUTCDate() === original.getUTCDate() &&
        d.getUTCMonth() === original.getUTCMonth());
    if (matches) {
      result.push({ ...event, date: dateKey(d) });
      if (result.length >= maxOccurrences) break;
    }
  }
  return result;
}
export function reminderDue(event: EventPlan, now: Date) {
  const minutes = event.reminder_minutes;
  if (!minutes || !(REMINDERS as readonly number[]).includes(minutes) || !event.time) return false;
  const target = new Date(event.date + "T" + event.time);
  const diff = target.getTime() - now.getTime();
  return Number.isFinite(diff) && diff >= 0 && diff <= minutes * 60_000;
}
/** Local download only. Device calendar owns notification scheduling after user import.
 * Never interpolate arbitrary recurrence/alert strings into a calendar file. */
export function planCalendarIcs(event: EventPlan, now?: Date) {
  const lines: string[] = [];
  const rule = recurrenceFor(event);
  if (rule !== "none") lines.push("RRULE:" + rule);
  if (
    event.time &&
    event.reminder_minutes &&
    (REMINDERS as readonly number[]).includes(event.reminder_minutes)
  ) {
    lines.push(
      "BEGIN:VALARM",
      "TRIGGER:-PT" + event.reminder_minutes + "M",
      "ACTION:DISPLAY",
      "DESCRIPTION:Un plan está próximo",
      "END:VALARM",
    );
  }
  return makeIcs(event, now).replace(
    "\r\nEND:VEVENT\r\n",
    "\r\n" + (lines.length ? lines.join("\r\n") + "\r\n" : "") + "END:VEVENT\r\n",
  );
}
type Order = "deadline" | "recent" | "category";
type Ordered = { id: string; created_at: string };
const recent = <T extends Ordered>(a: T, b: T) =>
  b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id);
const dateOrder = (a: string | null, b: string | null) => (a ?? "9999").localeCompare(b ?? "9999");
export function orderedTasks<T extends Ordered & { due_date: string | null; category: string }>(
  rows: T[],
  order: Order,
): T[] {
  return [...rows].sort(
    (a, b) =>
      (order === "category" ? a.category.localeCompare(b.category) : 0) ||
      (order !== "recent" ? dateOrder(a.due_date, b.due_date) : 0) ||
      recent(a, b),
  );
}
export function sortGoals<T extends Ordered & { deadline: string | null }>(
  rows: T[],
  order: "deadline" | "recent",
): T[] {
  return [...rows].sort(
    (a, b) => (order === "deadline" ? dateOrder(a.deadline, b.deadline) : 0) || recent(a, b),
  );
}
