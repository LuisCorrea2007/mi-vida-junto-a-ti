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

/** Visual-only preferences owned by an authenticated account on this browser. */
export type VisualPalette = "aurora" | "sky" | "mint" | "rose" | "custom";
export type VisualShape = "crisp" | "soft" | "round";
export type VisualDensity = "compact" | "comfortable" | "airy";
export type VisualFilm = "clear" | "balanced" | "frosted";
export type ColorSchemePreference = "light" | "dark" | "system";
export type VisualPreferences = {
  mode: Appearance;
  scheme: ColorSchemePreference;
  palette: VisualPalette;
  custom: string;
  shape: VisualShape;
  density: VisualDensity;
  film: VisualFilm;
};
export const DEFAULT_VISUAL: VisualPreferences = Object.freeze({
  mode: "system",
  scheme: "light",
  palette: "aurora",
  custom: "#58438d",
  shape: "soft",
  density: "comfortable",
  film: "balanced",
});
export const VISUAL_KEY = (owner: string) => "ne-visual-appearance-v2:" + encodeURIComponent(owner);
const palettes = ["aurora", "sky", "mint", "rose", "custom"] as const;
const shapes = ["crisp", "soft", "round"] as const;
const densities = ["compact", "comfortable", "airy"] as const;
const films = ["clear", "balanced", "frosted"] as const;
const modes = ["system", "glass", "solid"] as const;
const schemes = ["light", "dark", "system"] as const;
const hexColor = /^#[0-9a-f]{6}$/i;
const validOwner = (owner: unknown): owner is string =>
  typeof owner === "string" && /^[a-z0-9_-]{1,128}$/i.test(owner);

function choice<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && allowed.includes(value as T) ? (value as T) : fallback;
}
export function parseVisual(
  value: unknown,
  fallback: VisualPreferences = DEFAULT_VISUAL,
): VisualPreferences {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return { ...fallback };
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...fallback };
  const p = value as Record<string, unknown>;
  return {
    mode: choice(p["mode"], modes, fallback.mode),
    scheme: choice(p["scheme"], schemes, fallback.scheme),
    palette: choice(p["palette"], palettes, fallback.palette),
    custom:
      typeof p["custom"] === "string" && hexColor.test(p["custom"])
        ? p["custom"].toLowerCase()
        : fallback.custom,
    shape: choice(p["shape"], shapes, fallback.shape),
    density: choice(p["density"], densities, fallback.density),
    film: choice(p["film"], films, fallback.film),
  };
}
export function readVisual(
  storage: Pick<Storage, "getItem">,
  owner: string | null,
): VisualPreferences {
  const fallback = { ...DEFAULT_VISUAL, mode: readAppearance(storage) };
  if (!validOwner(owner)) return fallback;
  try {
    return parseVisual(storage.getItem(VISUAL_KEY(owner)), fallback);
  } catch {
    return fallback;
  }
}
export function saveVisual(
  storage: Pick<Storage, "setItem">,
  owner: string | null,
  value: unknown,
): boolean {
  if (!validOwner(owner)) return false;
  try {
    storage.setItem(VISUAL_KEY(owner), JSON.stringify(parseVisual(value)));
    return true;
  } catch {
    return false;
  }
}

export const VISUAL_PALETTE_SEEDS = Object.freeze({
  aurora: "#58438d",
  sky: "#3173ad",
  mint: "#23786c",
  rose: "#a44770",
});
type RGB = [number, number, number];
function rgb(hex: string): RGB {
  if (!hexColor.test(hex)) throw new Error("Color no válido");
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
}
function mix(a: string, b: string, fraction: number): string {
  const x = rgb(a),
    y = rgb(b);
  return (
    "#" +
    x
      .map((v, i) =>
        Math.round(v + (y[i]! - v) * fraction)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
function luminance(hex: string): number {
  const linear = (c: number) => {
    const x = c / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = rgb(hex);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
export function contrastRatio(a: string, b: string): number {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function resolveColorScheme(
  preference: ColorSchemePreference,
  prefersDark: boolean,
): "light" | "dark" {
  return preference === "dark" || (preference === "system" && prefersDark) ? "dark" : "light";
}
export function prefersSystemDark(): boolean {
  try {
    return (
      typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches
    );
  } catch {
    return false;
  }
}
/** Night uses elevated charcoal surfaces and a lightened semantic accent,
 *  rather than inverting the light palette or user pictures. */
function nocturnalTokens(seed: string) {
  const canvas = mix(seed, "#101522", 0.93);
  const panel = mix(seed, "#202635", 0.92);
  const tint = mix(seed, "#202b40", 0.84);
  const secondary = mix(seed, "#253044", 0.88);
  const bloom = mix(mix(seed, "#46608a", 0.58), "#151d2f", 0.78);
  const opticalShade = mix(seed, "#172035", 0.86);
  const opticalCool = mix(mix(seed, "#456d9c", 0.7), "#142032", 0.75);
  const opticalWarm = mix(mix(seed, "#975d86", 0.7), "#221b30", 0.78);
  // Conservative highest-channel composite over white at 84% material opacity.
  // Both canvas and elevated panel participate in the chrome gradient.
  const max = rgb(canvas).map((c, i) => Math.max(c, rgb(panel)[i]!));
  const chromeFloor =
    "#" +
    max
      .map((c) =>
        Math.ceil(c * 0.84 + 255 * 0.16)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
  const ink = "#f0f3fa",
    muted = "#d4dced",
    actionInk = "#101522";
  const destructive = "#ffd2d8",
    destructiveInk = "#30131b",
    controlBorder = "#b2bdd0";
  const surfaces = [
    canvas,
    panel,
    tint,
    secondary,
    bloom,
    opticalShade,
    opticalCool,
    opticalWarm,
    chromeFloor,
  ];
  const conservativeSurface = (candidate: string) =>
    "#" +
    [0, 1, 2]
      .map((i) =>
        Math.max(...[...surfaces, mix(candidate, panel, 0.8)].map((c) => rgb(c)[i]!))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
  let accent = mix(seed, "#ffffff", 0.25);
  for (
    let i = 5;
    i <= 20 &&
    (contrastRatio(accent, conservativeSurface(accent)) < 4.6 ||
      contrastRatio(actionInk, accent) < 4.6);
    i++
  ) {
    accent = mix(seed, "#ffffff", Math.min(1, (i + 1) / 20));
  }
  return {
    accent,
    ink,
    muted,
    canvas,
    tint,
    panel,
    secondary,
    bloom,
    opticalShade,
    opticalCool,
    opticalWarm,
    chromeFloor,
    accentLight: mix(accent, panel, 0.8),
    rim: mix(accent, panel, 0.66),
    actionInk,
    destructive,
    destructiveInk,
    controlBorder,
  };
}
export function visualTokens(value: unknown, systemDark = false) {
  const p = parseVisual(value);
  const seed = p.palette === "custom" ? p.custom : VISUAL_PALETTE_SEEDS[p.palette];
  if (resolveColorScheme(p.scheme, systemDark) === "dark") return nocturnalTokens(seed);
  const canvas = mix(seed, "#ffffff", 0.91);
  const tint = mix(seed, "#ffffff", 0.77);
  const panel = mix(seed, "#ffffff", 0.965);
  const secondary = mix(seed, "#ffffff", 0.84);
  const bloom = mix(mix(seed, "#c2dffc", 0.63), "#ffffff", 0.56);
  // Fine-grained coloured ambient depth, not another translucent content sheet.
  // Keep each exposed backdrop legible even if the user chooses pure black.
  const opticalShade = mix(seed, "#ffffff", 0.76);
  const opticalCool = mix(mix(seed, "#b7d3f2", 0.65), "#ffffff", 0.54);
  const opticalWarm = mix(mix(seed, "#efb8d0", 0.7), "#ffffff", 0.56);
  // Worst-case chrome over black at the minimum 84% film setting.
  const chromeFloor =
    "#" +
    rgb(canvas)
      .map((c) =>
        Math.floor(c * 0.84)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
  // A semantic text/action colour, not the raw seed. Check every known resting
  // background and white foreground; darken with bounded steps to guarantee AA.
  let accent = seed;
  const surfaces = [canvas, tint, panel, secondary, bloom, chromeFloor, "#ffffff"];
  const opticalSurfaces = [opticalShade, opticalCool, opticalWarm];
  for (
    let i = 0;
    i <= 20 &&
    (surfaces.some((surface) => contrastRatio(accent, surface) < 4.5) ||
      contrastRatio(accent, chromeFloor) < 4.6 ||
      opticalSurfaces.some((surface) => contrastRatio(accent, surface) < 4.6));
    i++
  ) {
    accent = mix(seed, "#000000", Math.min(1, (i + 1) / 20));
  }
  const ink = "#25304a";
  const muted = "#3e4961";
  return {
    accent,
    ink,
    muted,
    canvas,
    tint,
    panel,
    secondary,
    accentLight: mix(accent, "#ffffff", 0.9),
    bloom,
    chromeFloor,
    opticalShade,
    opticalCool,
    opticalWarm,
    rim: mix(seed, "#ffffff", 0.92),
    actionInk: "#ffffff",
    destructive: "#a43958",
    destructiveInk: "#ffffff",
    controlBorder: "#586378",
  };
}
type VisualRoot = {
  dataset: Record<string, string | undefined>;
  style: {
    setProperty: (key: string, value: string) => unknown;
    removeProperty: (key: string) => unknown;
  };
};
const visualProperties = [
  "--ne-visual-accent",
  "--ne-visual-ink",
  "--ne-visual-muted",
  "--ne-visual-canvas",
  "--ne-visual-tint",
  "--ne-visual-panel",
  "--ne-visual-secondary",
  "--ne-visual-bloom",
  "--ne-visual-rim",
  "--ne-visual-accent-light",
  "--ne-optical-shade",
  "--ne-optical-cool",
  "--ne-optical-warm",
  "--ne-action-ink",
  "--ne-visual-danger",
  "--ne-visual-danger-ink",
  "--ne-visual-control-border",
] as const;
function getVisualRoot(root?: VisualRoot): VisualRoot | undefined {
  return root ?? (typeof document !== "undefined" ? document.documentElement : undefined);
}
export function applyVisual(value: unknown, target?: VisualRoot, systemDark = prefersSystemDark()) {
  const root = getVisualRoot(target);
  if (!root) return;
  const p = parseVisual(value),
    t = visualTokens(p, systemDark);
  root.dataset["glassPreference"] = p.mode;
  root.dataset["neVisual"] = "1";
  root.dataset["neScheme"] = resolveColorScheme(p.scheme, systemDark);
  root.dataset["neSchemePreference"] = p.scheme;
  root.dataset["neShape"] = p.shape;
  root.dataset["neDensity"] = p.density;
  root.dataset["neFilm"] = p.film;
  const values = [
    t.accent,
    t.ink,
    t.muted,
    t.canvas,
    t.tint,
    t.panel,
    t.secondary,
    t.bloom,
    t.rim,
    t.accentLight,
    t.opticalShade,
    t.opticalCool,
    t.opticalWarm,
    t.actionInk,
    t.destructive,
    t.destructiveInk,
    t.controlBorder,
  ];
  visualProperties.forEach((key, i) => root.style.setProperty(key, values[i]!));
}
export function clearVisual(mode: Appearance = "system", target?: VisualRoot) {
  const root = getVisualRoot(target);
  if (!root) return;
  root.dataset["glassPreference"] = parseAppearance(mode);
  delete root.dataset["neVisual"];
  delete root.dataset["neScheme"];
  delete root.dataset["neSchemePreference"];
  delete root.dataset["neShape"];
  delete root.dataset["neDensity"];
  delete root.dataset["neFilm"];
  visualProperties.forEach((key) => root.style.removeProperty(key));
}
