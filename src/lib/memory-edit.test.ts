import { test } from "node:test";
import { strict as assert } from "node:assert";
import { calendarAge, formatMemoryDate, milestonePatch, filterNotes } from "./memory-edit";

test("calendar age compares dates rather than hours or DST", () => {
  assert.equal(calendarAge("2026-03-08", "2026-03-09"), "Hace 1 día");
  assert.equal(calendarAge("2026-03-09", "2026-03-09"), "Hoy mismo");
  assert.equal(calendarAge("2026-03-10", "2026-03-09"), "Muy pronto");
  assert.equal(calendarAge("2025-12-31", "2026-01-01"), "Hace 1 día");
  assert.equal(calendarAge("2024-02-29", "2025-02-28"), "Hace 1 año");
});
test("legacy out-of-range or invalid dates do not crash the diary", () => {
  for (const date of ["10000-02-01", "0000-01-01", "2026-02-30", "infinity", ""]) {
    assert.equal(calendarAge(date, "2026-01-01"), "Fecha no disponible");
    assert.equal(formatMemoryDate(date), "Fecha no disponible");
  }
  assert.match(formatMemoryDate("2026-01-01"), /enero/);
});

test("milestone form validates calendar dates and preserves description", () => {
  assert.deepEqual(
    milestonePatch({ title: " Un día ", description: " recuerdo ", date: "2024-02-29" }),
    {
      title: "Un día",
      description: "recuerdo",
      date: "2024-02-29",
    },
  );
  for (const date of ["", "2026-02-29", "2026-04-31", "2026-13-01", "2026-3-1"]) {
    assert.throws(() => milestonePatch({ title: "x", description: "", date }));
  }
  assert.throws(() => milestonePatch({ title: "  ", description: "", date: "2026-01-01" }));
});
test("notes match accents, authors, categories and favorites with stable order", () => {
  const entries = [
    {
      id: "a",
      title: "CAFÉ",
      content: "Una ocasión",
      category: "amor",
      is_favorite: true,
      user_id: "me",
      created_at: "2026-01-01T00:00:00Z",
    },
    {
      id: "b",
      title: "Cafe",
      content: "Otra",
      category: "amor",
      is_favorite: false,
      user_id: "partner",
      created_at: "2026-01-02T00:00:00Z",
    },
    {
      id: "c",
      title: "Vacaciones",
      content: "Café",
      category: "plan",
      is_favorite: true,
      user_id: "partner",
      created_at: "2026-01-03T00:00:00Z",
    },
  ];
  const base = {
    query: "cafe",
    category: "todas",
    favorite: false,
    author: "todos",
    userId: "me",
    partnerId: "partner",
    order: "recientes",
  } as const;
  const ids = (options: Parameters<typeof filterNotes>[1]) =>
    filterNotes(entries, options).map((x) => x.id);
  assert.deepEqual(ids(base), ["c", "b", "a"]);
  assert.deepEqual(ids({ ...base, author: "mias" }), ["a"]);
  assert.deepEqual(ids({ ...base, author: "pareja", favorite: true }), ["c"]);
  assert.deepEqual(ids({ ...base, category: "amor", order: "antiguas" }), ["a", "b"]);
  assert.deepEqual(ids({ ...base, author: "pareja", userId: undefined }), []);
  assert.deepEqual(ids({ ...base, author: "pareja", partnerId: "outsider" }), []);
});

test("obsolete memory cache detection removes only former partner scope for this account", async () => {
  const { obsoleteMemoryScope } = await import("./memory-edit");
  const keys = [
    ["milestones", "diary", "me", "former"],
    ["notes", { archived: false, userId: "me", partnerId: "former" }],
    ["photos", "timeline", "me", "former", 30],
    ["milestones", "timeline", "me", "former", 30, "2026-01-01"],
  ];
  for (const key of keys) assert.equal(obsoleteMemoryScope(key, "me", null), true);
  for (const key of [
    ["notes", { archived: false, userId: "me", partnerId: null }],
    ["notes", { archived: false, userId: "other", partnerId: "former" }],
    ["photos", "timeline", "me", "current", 30],
    ["couple", "me"],
    ["tasks", "me"],
    ["note", "private-id"],
  ])
    assert.equal(obsoleteMemoryScope(key, "me", key[0] === "photos" ? "current" : null), false);
});

test("cache purge aborts old in-flight scope and evicts inactive former partner data", async () => {
  const { QueryClient } = await import("@tanstack/react-query");
  const { purgeObsoleteMemoryScope } = await import("./memory-edit");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const previous = ["notes", { archived: false, userId: "me", partnerId: "former" }] as const;
  const current = ["notes", { archived: false, userId: "me", partnerId: "current" }] as const;
  const inflight = ["milestones", "diary", "me", "former"] as const;
  qc.setQueryData(previous, ["former-data"]);
  qc.setQueryData(current, ["current-data"]);
  let aborted = false;
  const pending = qc
    .fetchQuery({
      queryKey: inflight,
      queryFn: ({ signal }) =>
        new Promise((resolve, reject) => {
          signal.addEventListener(
            "abort",
            () => {
              aborted = true;
              reject(new Error("aborted"));
            },
            { once: true },
          );
        }),
    })
    .catch(() => null);
  purgeObsoleteMemoryScope(qc, "me", "current");
  await pending;
  assert.equal(aborted, true);
  assert.equal(qc.getQueryData(previous), undefined);
  assert.equal(qc.getQueryData(inflight), undefined);
  assert.deepEqual(qc.getQueryData(current), ["current-data"]);
  qc.clear();
});
