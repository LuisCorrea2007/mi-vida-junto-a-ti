import { expect, test } from "bun:test";
import {
  normalizeSearch,
  escapeLike,
  searchSections,
  safeInternalHref,
  positiveNumber,
  unreadLabel,
} from "./lumen";
test("accent, case and spaces do not hide navigation results", () => {
  expect(normalizeSearch("  CÁPSULAS   DEL  TIEMPO ")).toBe("capsulas del tiempo");
  expect(searchSections("capsulas").map((r) => r.to)).toContain("/capsulas");
  expect(searchSections("retro")).toEqual([]);
  expect(searchSections("mundo").map((r) => r.to)).not.toContain("/mundo");
  expect(searchSections("calendario").map((r) => r.to)).toContain("/calendario");
  expect(searchSections("cine").map((r) => r.to)).toContain("/cine");
  expect(searchSections("consejero")).toEqual([]);
  expect(searchSections("").length).toBe(40);
  expect(new Set(searchSections("").map((r) => r.to)).size).toBe(40);
});
test("literal wildcard escapes prevent broad unintended queries", () => {
  expect(escapeLike("100%_\\")).toBe("%100\\%\\_\\\\%");
});
test("notification destinations must be known same-origin paths", () => {
  expect(safeInternalHref("/galeria?foto=abc", "https://example.com")).toBe("/galeria?foto=abc");
  expect(safeInternalHref("//evil.example/galeria", "https://example.com")).toBeNull();
  expect(safeInternalHref("https://evil.example/galeria", "https://example.com")).toBeNull();
  expect(safeInternalHref("javascript:alert(1)", "https://example.com")).toBeNull();
  expect(safeInternalHref("/notas/123#respuestas", "https://example.com")).toBe(
    "/notas/123#respuestas",
  );
  expect(safeInternalHref("/no-existe", "https://example.com")).toBeNull();
  expect(safeInternalHref("/cine", "https://example.com")).toBe("/cine");
  expect(safeInternalHref("/consejero", "https://example.com")).toBeNull();
  expect(safeInternalHref("/mundo", "https://example.com")).toBeNull();
});
test("optional numeric input distinguishes zero, missing and invalid numbers", () => {
  expect(positiveNumber("")).toBeNull();
  expect(positiveNumber("0")).toBeNull();
  expect(positiveNumber("-4")).toBeNull();
  expect(positiveNumber("Infinity")).toBeNull();
  expect(positiveNumber("15.50")).toBe(15.5);
});
test("notification badge never truncates exact accessible count", () => {
  expect(unreadLabel(0)).toEqual({ badge: "", label: "Notificaciones" });
  expect(unreadLabel(153)).toEqual({ badge: "99+", label: "Notificaciones, 153 sin leer" });
});
import { unionRealtimeTables, relatedQueryKeys } from "./lumen";
test("overlapping realtime consumers merge to one sorted table set", () => {
  expect(
    unionRealtimeTables([["events", "photos"], ["photos", "events", "notes"], ["notes"]]),
  ).toEqual(["events", "notes", "photos"]);
  expect(unionRealtimeTables([])).toEqual([]);
});
test("realtime updates invalidate dependent queries instead of the whole cache", () => {
  expect(relatedQueryKeys(["private_messages", "events"])).toEqual(
    expect.arrayContaining(["private_messages", "private-messages", "events", "stats"]),
  );
  expect(new Set(relatedQueryKeys(["photos", "notes"])).size).toBe(
    relatedQueryKeys(["photos", "notes"]).length,
  );
});

test("membership changes invalidate memory scopes and detail/search caches", () => {
  const keys = relatedQueryKeys(["couple_members"]);
  for (const key of [
    "couple",
    "scheduled-note",
    "profiles",
    "notes",
    "note",
    "milestones",
    "photos",
    "videos_diarios",
    "events",
    "buscar",
  ])
    expect(keys).toContain(key);
});
