export type Appearance = "system" | "glass" | "solid";
export const APPEARANCE_KEY = "ne-visual-appearance-v1";
export function parseAppearance(value: unknown): Appearance {
  return value === "glass" || value === "solid" || value === "system" ? value : "system";
}
export function readAppearance(storage: Pick<Storage, "getItem">): Appearance {
  try {
    return parseAppearance(storage.getItem(APPEARANCE_KEY));
  } catch {
    return "system";
  }
}
export function saveAppearance(storage: Pick<Storage, "setItem">, value: Appearance): boolean {
  try {
    storage.setItem(APPEARANCE_KEY, value);
    return true;
  } catch {
    return false;
  }
}
export function currentAppearance(): Appearance {
  try {
    return readAppearance(window.localStorage);
  } catch {
    return "system";
  }
}
export function applyAppearance(mode: Appearance) {
  if (typeof document !== "undefined") document.documentElement.dataset["glassPreference"] = mode;
}
export function chooseAppearance(mode: Appearance): boolean {
  applyAppearance(mode);
  try {
    return saveAppearance(window.localStorage, mode);
  } catch {
    return false;
  }
}
