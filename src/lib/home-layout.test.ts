import { describe, expect, test } from "bun:test";
import {
  DEFAULT_HOME,
  SHORTCUTS,
  WIDGETS,
  homePreferenceKey,
  readHomePreferences,
  saveHomePreferences,
  normalizeHomePreferences,
  moveHomeItem,
  toggleWidget,
  toggleShortcut,
  MAX_SHORTCUTS,
  upcomingLabel,
  taskDueLabel,
} from "./home-layout";

const memory = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
  };
};

describe("home preferences", () => {
  test("defaults retain all legacy widgets and shortcuts and introduce the task summary", () => {
    expect(DEFAULT_HOME.widgets.map((x) => x.id)).toEqual(WIDGETS.map((x) => x.id));
    expect(DEFAULT_HOME.shortcuts).toEqual([
      "messages",
      "connection",
      "gallery",
      "calendar",
      "tasks",
      "cinema",
    ]);
    expect(DEFAULT_HOME.widgets.find((x) => x.id === "tasks")?.visible).toBe(true);
    expect(SHORTCUTS.find((x) => x.id === "cinema")?.to).toBe("/cine");
    expect(toggleShortcut(toggleShortcut(DEFAULT_HOME, "cinema"), "cinema").shortcuts).toContain("cinema");
    expect(SHORTCUTS.some((x) => String(x.id) === "retro")).toBe(false);
    expect(normalizeHomePreferences({version:1,shortcuts:["retro","messages"]}).shortcuts).toEqual(["messages"]);
    expect(SHORTCUTS.some((x) => x.to.startsWith("/consejero"))).toBe(false);
  });
  test("normalization ignores unknown, duplicate, untrusted entries and retains explicitly hidden widgets", () => {
    const p = normalizeHomePreferences({
      version: 1,
      widgets: [
        { id: "photos", visible: false },
        { id: "photos", visible: true },
        { id: "foreign", visible: true },
      ],
      shortcuts: ["tasks", "tasks", "javascript:alert(1)", "calendar"],
    });
    expect(p.widgets[0]).toEqual({ id: "photos", visible: false });
    expect(p.widgets.length).toBe(WIDGETS.length);
    expect(p.widgets.filter((x) => x.id === "photos").length).toBe(1);
    expect(p.shortcuts).toEqual(["tasks", "calendar"]);
  });
  test("preferences are account-specific and only whitelisted values are saved", () => {
    const s = memory();
    const value = toggleWidget(DEFAULT_HOME, "photos");
    expect(saveHomePreferences(s, "user-a", value)).toBe(true);
    expect(readHomePreferences(s, "user-a")).toEqual(value);
    expect(readHomePreferences(s, "user-b")).toEqual(DEFAULT_HOME);
    expect(homePreferenceKey("user-a")).not.toBe(homePreferenceKey("user-b"));
    expect(saveHomePreferences(s, "", value)).toBe(false);
    expect(readHomePreferences(s, "")).toEqual(DEFAULT_HOME);
  });
  test("invalid or inaccessible storage is fail-safe", () => {
    const s = memory();
    s.setItem(homePreferenceKey("u"), "not JSON");
    expect(readHomePreferences(s, "u")).toEqual(DEFAULT_HOME);
    s.setItem(homePreferenceKey("u"), JSON.stringify({ version: 99, shortcuts: [] }));
    expect(readHomePreferences(s, "u")).toEqual(DEFAULT_HOME);
    expect(
      readHomePreferences(
        {
          getItem: () => {
            throw Error("blocked");
          },
        },
        "u",
      ),
    ).toEqual(DEFAULT_HOME);
    expect(
      saveHomePreferences(
        {
          setItem: () => {
            throw Error("quota");
          },
        },
        "u",
        DEFAULT_HOME,
      ),
    ).toBe(false);
  });
  test("moving entries is immutable and bounded", () => {
    const input = ["a", "b", "c"];
    expect(moveHomeItem(input, 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveHomeItem(input, 0, -1)).toEqual(input);
    expect(moveHomeItem(input, 3, -1)).toEqual(input);
    expect(input).toEqual(["a", "b", "c"]);
  });
  test("widgets can all be hidden and favorites can be empty or limited", () => {
    let p = DEFAULT_HOME;
    for (const w of WIDGETS) p = toggleWidget(p, w.id);
    expect(p.widgets.every((x) => !x.visible)).toBe(true);
    p = { ...p, shortcuts: [] };
    for (const item of SHORTCUTS) p = toggleShortcut(p, item.id);
    expect(p.shortcuts.length).toBe(MAX_SHORTCUTS);
    const first = p.shortcuts[0]!;
    expect(toggleShortcut(p, first).shortcuts).not.toContain(first);
    expect(DEFAULT_HOME.shortcuts.length).toBe(6);
  });
});

describe("dashboard date labels", () => {
  test("events distinguish today, tomorrow and upcoming dates", () => {
    expect(upcomingLabel("2026-12-28", "2026-12-28")).toBe("Hoy");
    expect(upcomingLabel("2026-12-29", "2026-12-28")).toBe("Mañana");
    expect(upcomingLabel("2027-01-01", "2026-12-28")).toBe("En 4 días");
  });
  test("tasks show overdue, due today, upcoming and undated without invalid dates", () => {
    expect(taskDueLabel("2026-12-25", "2026-12-28")).toEqual({
      label: "Vencida · 3 días",
      overdue: true,
    });
    expect(taskDueLabel("2026-12-28", "2026-12-28")).toEqual({ label: "Hoy", overdue: false });
    expect(taskDueLabel("2026-12-29", "2026-12-28")).toEqual({ label: "Mañana", overdue: false });
    expect(taskDueLabel(null, "2026-12-28")).toEqual({ label: "Sin fecha", overdue: false });
    expect(taskDueLabel("2026-02-31", "2026-12-28")).toEqual({
      label: "Sin fecha",
      overdue: false,
    });
  });
});
