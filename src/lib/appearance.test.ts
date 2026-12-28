import { expect, test } from "bun:test";
import { parseAppearance, readAppearance, saveAppearance, APPEARANCE_KEY } from "./appearance";
test("appearance modes are limited to system, glass and solid", () => {
  expect(parseAppearance("glass")).toBe("glass");
  expect(parseAppearance("solid")).toBe("solid");
  expect(parseAppearance("system")).toBe("system");
  expect(parseAppearance("other")).toBe("system");
  expect(parseAppearance(null)).toBe("system");
});
test("a device preference saves locally without needing a profile or network", () => {
  const map = new Map<string, string>();
  const store = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
  expect(readAppearance(store)).toBe("system");
  expect(saveAppearance(store, "glass")).toBe(true);
  expect(map.get(APPEARANCE_KEY)).toBe("glass");
  expect(readAppearance(store)).toBe("glass");
});
test("restricted storage fails safely and uses system appearance", () => {
  const store = {
    getItem: () => {
      throw Error("unavailable");
    },
    setItem: () => {
      throw Error("unavailable");
    },
  };
  expect(readAppearance(store)).toBe("system");
  expect(saveAppearance(store, "solid")).toBe(false);
});
