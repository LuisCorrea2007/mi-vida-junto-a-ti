import { expect, test } from "bun:test";
import {
  APPEARANCE_KEY,
  DEFAULT_VISUAL,
  VISUAL_KEY,
  contrastRatio,
  parseVisual,
  readVisual,
  saveVisual,
  visualTokens,
  applyVisual,
  clearVisual,
} from "./appearance";
const memory = () => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, val: string) => void map.set(key, val),
    map,
  };
};

test("legacy device fallback survives; verified accounts retain separate v2 settings", () => {
  const storage = memory();
  storage.setItem(APPEARANCE_KEY, "glass");
  expect(readVisual(storage, "owner-a").mode).toBe("glass");
  expect(
    saveVisual(storage, "owner-a", {
      ...DEFAULT_VISUAL,
      mode: "solid",
      palette: "rose",
      shape: "crisp",
    }),
  ).toBe(true);
  expect(readVisual(storage, "owner-a")).toEqual({
    ...DEFAULT_VISUAL,
    mode: "solid",
    palette: "rose",
    shape: "crisp",
  });
  expect(readVisual(storage, "owner-b")).toEqual({ ...DEFAULT_VISUAL, mode: "glass" });
  expect(storage.getItem(APPEARANCE_KEY)).toBe("glass");
  expect(storage.getItem(VISUAL_KEY("owner-b"))).toBeNull();
  expect(readVisual(storage, null)).toEqual({ ...DEFAULT_VISUAL, mode: "glass" });
  expect(saveVisual(storage, "", { ...DEFAULT_VISUAL })).toBe(false);
});

test("untrusted JSON and arbitrary CSS do not become visual values", () => {
  expect(
    parseVisual(
      '{"mode":"x","palette":"url(https://invalid)","custom":"#33;display:none","density":999,"shape":"giant","film":"x"}',
    ),
  ).toEqual(DEFAULT_VISUAL);
  expect(parseVisual("bad")).toEqual(DEFAULT_VISUAL);
  expect(parseVisual({ palette: "custom", custom: "#AABBCC", density: "airy" })).toEqual({
    ...DEFAULT_VISUAL,
    palette: "custom",
    custom: "#aabbcc",
    density: "airy",
  });
  const s = memory();
  expect(
    saveVisual(
      s,
      "owner",
      JSON.parse('{"palette":"custom","custom":"url(javascript:bad)","partner":"secret"}'),
    ),
  ).toBe(true);
  expect(s.getItem(VISUAL_KEY("owner"))).not.toContain("secret");
  expect(s.getItem(VISUAL_KEY("owner"))).not.toContain("javascript");
});

test("blocked or malformed storage fails closed", () => {
  const s = {
    getItem: () => {
      throw Error("deny");
    },
    setItem: () => {
      throw Error("deny");
    },
  };
  expect(readVisual(s, "owner")).toEqual(DEFAULT_VISUAL);
  expect(saveVisual(s, "owner", DEFAULT_VISUAL)).toBe(false);
  const m = memory();
  m.setItem(APPEARANCE_KEY, "solid");
  m.setItem(VISUAL_KEY("owner"), "{");
  expect(readVisual(m, "owner")).toEqual({ ...DEFAULT_VISUAL, mode: "solid" });
});

test("all presets and extreme custom seeds derive legible role pairs", () => {
  for (const settings of [
    ...(["aurora", "sky", "mint", "rose"] as const).map((palette) => ({
      ...DEFAULT_VISUAL,
      palette,
    })),
    ...[
      "#ffffff",
      "#000000",
      "#00ffff",
      "#ffff00",
      "#ff0000",
      "#00ff00",
      "#0000ff",
      "#ff00ff",
      "#808080",
    ].map((custom) => ({ ...DEFAULT_VISUAL, palette: "custom" as const, custom })),
  ]) {
    const t = visualTokens(settings);
    expect(contrastRatio(t.accent, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    for (const surface of [t.canvas, t.tint, t.panel, t.secondary, t.bloom, t.chromeFloor]) {
      expect(contrastRatio(t.accent, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.ink, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.muted, surface)).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("glass contrast retains a rounding margin on every 4096-grid seed", () => {
  const check = (seed: string) => {
    const t = visualTokens({ ...DEFAULT_VISUAL, palette: "custom", custom: seed });
    const floor =
      "#" +
      [1, 3, 5]
        .map((i) =>
          Math.floor(parseInt(t.canvas.slice(i, i + 2), 16) * 0.84)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("");
    expect(contrastRatio(t.accent, floor)).toBeGreaterThanOrEqual(4.6);
    expect(contrastRatio(t.ink, floor)).toBeGreaterThanOrEqual(4.6);
    expect(contrastRatio(t.muted, floor)).toBeGreaterThanOrEqual(4.6);
  };
  check("#eeee66");
  check("#ee00dd");
  for (let r = 0; r < 256; r += 17)
    for (let g = 0; g < 256; g += 17)
      for (let b = 0; b < 256; b += 17) {
        check("#" + [r, g, b].map((x) => x.toString(16).padStart(2, "0")).join(""));
      }
  expect(visualTokens(DEFAULT_VISUAL).accent).toBe("#58438d");
});

test("optical ambient surfaces visibly differ and retain semantic contrast across the palette grid", () => {
  const t = visualTokens(DEFAULT_VISUAL);
  expect(t.opticalShade).not.toBe(t.canvas);
  expect(t.opticalCool).not.toBe(t.opticalWarm);
  expect(contrastRatio(t.opticalShade, t.panel)).toBeGreaterThan(1.25);
  for (let r = 0; r < 256; r += 17)
    for (let g = 0; g < 256; g += 17)
      for (let b = 0; b < 256; b += 17) {
        const custom = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
        const v = visualTokens({ ...DEFAULT_VISUAL, palette: "custom", custom });
        for (const surface of [v.opticalShade, v.opticalCool, v.opticalWarm]) {
          expect(contrastRatio(v.ink, surface)).toBeGreaterThanOrEqual(4.6);
          expect(contrastRatio(v.muted, surface)).toBeGreaterThanOrEqual(4.6);
          expect(contrastRatio(v.accent, surface)).toBeGreaterThanOrEqual(4.6);
        }
      }
});

test("apply and clear write only known CSS tokens and reset account styling", () => {
  const styles = new Map<string, string>();
  const root = {
    dataset: {} as Record<string, string>,
    style: {
      setProperty: (k: string, v: string) => styles.set(k, v),
      removeProperty: (k: string) => styles.delete(k),
    },
  };
  applyVisual(
    {
      ...DEFAULT_VISUAL,
      mode: "glass",
      palette: "mint",
      shape: "crisp",
      density: "compact",
      film: "frosted",
    },
    root,
  );
  expect(root.dataset.glassPreference).toBe("glass");
  expect(root.dataset.neVisual).toBe("1");
  expect(root.dataset.neShape).toBe("crisp");
  expect(root.dataset.neDensity).toBe("compact");
  expect(root.dataset.neFilm).toBe("frosted");
  expect([...styles.keys()].length).toBeGreaterThan(4);
  clearVisual("solid", root);
  expect(styles.size).toBe(0);
  expect(root.dataset.neVisual).toBeUndefined();
  expect(root.dataset.glassPreference).toBe("solid");
});
