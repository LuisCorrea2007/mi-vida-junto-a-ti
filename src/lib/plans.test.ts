import { expect, test } from "bun:test";
import {
  occurrences,
  recurrenceFor,
  planWindow,
  reminderDue,
  planCalendarIcs,
  orderedTasks,
  sortGoals,
} from "./plans";
const series = (date: string, rule: string | null) => ({
  id: "abc",
  date,
  is_recurring: !!rule,
  recurrence_rule: rule,
  time: "18:00:00",
  reminder_minutes: 30,
  title: "Cita",
});
test("weekly occurrences are bounded and never precede the original date", () => {
  expect(
    occurrences(series("2026-12-25", "FREQ=WEEKLY"), "2026-12-01", "2027-01-12").map((e) => e.date),
  ).toEqual(["2026-12-25", "2027-01-01", "2027-01-08"]);
});
test("monthly dates follow iCalendar skip-invalid semantics; leap anniversaries remain Feb 29", () => {
  expect(
    occurrences(series("2026-01-31", "FREQ=MONTHLY"), "2026-01-01", "2026-04-30").map(
      (e) => e.date,
    ),
  ).toEqual(["2026-01-31", "2026-03-31"]);
  expect(
    occurrences(series("2024-02-29", "FREQ=YEARLY"), "2027-01-01", "2028-12-31").map((e) => e.date),
  ).toEqual(["2028-02-29"]);
});
test("unsupported legacy or malformed recurrence rules retain the original plan only", () => {
  expect(
    occurrences(series("2026-12-25", "FREQ=WEEKLY\nEND:VEVENT"), "2026-12-01", "2027-01-12").map(
      (e) => e.date,
    ),
  ).toEqual(["2026-12-25"]);
  expect(recurrenceFor({ is_recurring: false, recurrence_rule: "FREQ=DAILY" })).toBe("none");
});
test("window bounded to one upcoming year with month browsing and next year available", () => {
  expect(planWindow("2026-12-28", 2026, 11)).toEqual({ start: "2026-12-01", end: "2027-12-28" });
  expect(planWindow("2026-12-28", 2024, 1)).toEqual({ start: "2024-02-01", end: "2024-02-29" });
});
test("reminder appears only in lead time before timed event; no timed alert for all-day", () => {
  const e = series("2026-12-28", null);
  expect(reminderDue(e, new Date(2026, 11, 28, 17, 30))).toBe(true);
  expect(reminderDue(e, new Date(2026, 11, 28, 17, 29))).toBe(false);
  expect(reminderDue(e, new Date(2026, 11, 28, 18, 1))).toBe(false);
  expect(reminderDue({ ...e, time: null }, new Date(2026, 11, 28, 17, 40))).toBe(false);
});
test("ICS export includes original series date, safe RRULE and alarm", () => {
  const e = { ...series("2026-12-25", "FREQ=WEEKLY"), title: "a\nEND:VEVENT" };
  const ics = planCalendarIcs(e, new Date("2026-12-28T00:00:00Z"));
  expect(ics).toContain("RRULE:FREQ=WEEKLY");
  expect(ics).toContain("TRIGGER:-PT30M");
  expect(ics.match(/\r\nEND:VEVENT\r\n/g)?.length).toBe(1);
  expect(
    planCalendarIcs({ ...e, recurrence_rule: "FREQ=DAILY\nATTACK", reminder_minutes: 99999999 }),
  ).not.toContain("RRULE:");
  expect(planCalendarIcs({ ...e, time: null })).not.toContain("BEGIN:VALARM");
});
test("tasks order by deadline, then deterministic stable id; no mutation", () => {
  const rows = [
    { id: "c", due_date: null, created_at: "2026-01-01", category: "casa" },
    { id: "b", due_date: "2026-12-31", created_at: "2026-12-01", category: "casa" },
    { id: "a", due_date: "2026-12-31", created_at: "2026-12-01", category: "compras" },
  ];
  expect(orderedTasks(rows, "deadline").map((x) => x.id)).toEqual(["a", "b", "c"]);
  expect(rows.map((x) => x.id)).toEqual(["c", "b", "a"]);
  expect(orderedTasks(rows, "recent").map((x) => x.id)).toEqual(["a", "b", "c"]);
});
test("goals sort by deadline or creation with stable ties", () => {
  const rows = [
    { id: "a", deadline: null, created_at: "2026-11-02" },
    { id: "b", deadline: "2027-03-01", created_at: "2026-11-01" },
  ];
  expect(sortGoals(rows, "deadline").map((x) => x.id)).toEqual(["b", "a"]);
});
test("daily series result limit prevents large lists from materializing every future occurrence", () => {
  expect(
    occurrences(series("2026-01-01", "FREQ=DAILY"), "2026-12-01", "2027-12-01", 3).map(
      (e) => e.date,
    ),
  ).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
});
