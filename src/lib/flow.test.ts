import { expect, test } from "bun:test";
import {
  localDateKey,
  calendarDates,
  makeIcs,
  photoIndex,
  chronological,
  notifyAfterSave,
} from "./flow";
test("local date is not shifted into tomorrow by UTC", () => {
  expect(localDateKey(new Date(2026, 11, 27, 23, 59))).toBe("2026-12-27");
});
test("all-day event ends next calendar day exclusively", () => {
  expect(calendarDates("2026-12-31", null)).toEqual({
    start: "20261231",
    end: "20270101",
    allDay: true,
  });
});
test("timed event uses one hour and crosses midnight, including DB seconds", () => {
  expect(calendarDates("2026-12-31", "23:45:00")).toEqual({
    start: "20261231T234500",
    end: "20270101T004500",
    allDay: false,
  });
});
test("ICS cannot be injected through event text", () => {
  const text = makeIcs(
    {
      id: "test",
      date: "2026-12-31",
      time: null,
      title: "a,b;\\c\nEND:VEVENT",
      description: "hola\r\nmundo",
      location: "Casa",
    },
    new Date("2026-12-28T00:00:00Z"),
  );
  expect(text).toContain("DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101");
  expect(text).toContain("SUMMARY:a\\,b\\;\\\\c\\nEND:VEVENT");
  expect(text.match(/\r\nEND:VEVENT\r\n/g)?.length).toBe(1);
  expect(text).toContain("DESCRIPTION:hola\\nmundo");
});
test("photo remains selected by ID as the collection reorders", () => {
  expect(photoIndex([{ id: "b" }, { id: "a" }], "a")).toBe(1);
  expect(photoIndex([{ id: "b" }], "a")).toBe(-1);
});
test("latest messages are sorted chronologically and ties are deterministic", () => {
  expect(
    chronological([
      { id: "c", created_at: "2026-01-02" },
      { id: "b", created_at: "2026-01-01" },
      { id: "a", created_at: "2026-01-01" },
    ]).map((m) => m.id),
  ).toEqual(["a", "b", "c"]);
});
test("notification failure after save is reported separately, not a write failure", async () => {
  let warned = 0;
  expect(
    await notifyAfterSave(
      async () => {
        throw Error("notification unavailable");
      },
      () => {
        warned++;
      },
    ),
  ).toBe(false);
  expect(warned).toBe(1);
  expect(
    await notifyAfterSave(
      async () => {},
      () => {
        warned++;
      },
    ),
  ).toBe(true);
  expect(warned).toBe(1);
});
test("iCalendar folds multibyte lines without corrupting text", () => {
  const title = "á💜".repeat(80);
  const ics = makeIcs({ id: "test", date: "2026-12-31", title });
  expect(ics.split("\r\n").every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
  expect(ics.replace(/\r\n /g, "")).toContain("SUMMARY:" + title);
});
