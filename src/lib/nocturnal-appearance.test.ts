import { expect, test } from "bun:test";
import {
  applyVisual,
  clearVisual,
  contrastRatio,
  DEFAULT_VISUAL,
  parseVisual,
  resolveColorScheme,
  visualTokens,
  type VisualPreferences,
} from "./appearance";

test("old v1/v2 visual preferences remain light regardless of OS", () => {
  expect(parseVisual({ mode: "glass", palette: "mint" }).scheme).toBe("light");
  expect(parseVisual({ scheme: "url(evil)" }).scheme).toBe("light");
  expect(resolveColorScheme("light", true)).toBe("light");
  expect(resolveColorScheme("dark", false)).toBe("dark");
  expect(resolveColorScheme("system", true)).toBe("dark");
  expect(resolveColorScheme("system", false)).toBe("light");
});
test("night and light material are independent and no hardcoded seed becomes an unsafe text/background", () => {
  const make = (custom: string, scheme: VisualPreferences["scheme"] = "dark") => ({
    ...DEFAULT_VISUAL,
    palette: "custom" as const,
    custom,
    scheme,
    mode: "glass" as const,
  });
  expect(visualTokens(make("#ff9900", "light")).canvas).not.toBe(
    visualTokens(make("#ff9900")).canvas,
  );
  expect(visualTokens({ ...make("#ff9900"), mode: "solid" })).toEqual(
    visualTokens(make("#ff9900")),
  );
  expect(visualTokens({ ...make("#ff9900"), scheme: "system" }, true)).toEqual(
    visualTokens(make("#ff9900")),
  );
  expect(visualTokens({ ...make("#ff9900"), scheme: "system" }, false)).toEqual(
    visualTokens(make("#ff9900", "light")),
  );
  for (let r = 0; r < 256; r += 17)
    for (let g = 0; g < 256; g += 17)
      for (let b = 0; b < 256; b += 17) {
        const custom = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
        const v = visualTokens(make(custom));
        const surfaces = [
          v.canvas,
          v.panel,
          v.tint,
          v.secondary,
          v.bloom,
          v.opticalShade,
          v.opticalCool,
          v.opticalWarm,
          v.chromeFloor,
          v.accentLight,
        ];
        for (const surface of surfaces) {
          expect(contrastRatio(v.ink, surface)).toBeGreaterThanOrEqual(4.6);
          expect(contrastRatio(v.muted, surface)).toBeGreaterThanOrEqual(4.6);
          expect(contrastRatio(v.accent, surface)).toBeGreaterThanOrEqual(4.6);
          expect(contrastRatio(v.destructive, surface)).toBeGreaterThanOrEqual(4.6);
          expect(contrastRatio(v.controlBorder, surface)).toBeGreaterThanOrEqual(3);
        }
        // Per-channel maximum dominates every convex combination of opaque
        // gradient endpoints and the measured conservative 84%-glass ceiling.
        const worst =
          "#" +
          [1, 3, 5]
            .map((i) =>
              Math.max(...surfaces.map((s) => parseInt(s.slice(i, i + 2), 16)))
                .toString(16)
                .padStart(2, "0"),
            )
            .join("");
        for (const fg of [v.ink, v.muted, v.accent, v.destructive])
          expect(contrastRatio(fg, worst)).toBeGreaterThanOrEqual(4.6);
        expect(contrastRatio(v.controlBorder, worst)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(v.actionInk, v.accent)).toBeGreaterThanOrEqual(4.6);
        expect(contrastRatio(v.destructiveInk, v.destructive)).toBeGreaterThanOrEqual(4.6);
      }
});
test("apply/clear removes all private appearance tokens including resolved night scheme", () => {
  const tokens = new Map<string, string>();
  const root = {
    dataset: {} as Record<string, string>,
    style: {
      setProperty: (k: string, v: string) => tokens.set(k, v),
      removeProperty: (k: string) => tokens.delete(k),
    },
  };
  applyVisual({ ...DEFAULT_VISUAL, scheme: "system" }, root, true);
  expect(root.dataset.neScheme).toBe("dark");
  expect(root.dataset.neSchemePreference).toBe("system");
  expect(tokens.get("--ne-action-ink")).not.toBe("#ffffff");
  applyVisual({ ...DEFAULT_VISUAL, scheme: "light" }, root, true);
  expect(root.dataset.neScheme).toBe("light");
  clearVisual("system", root);
  expect(root.dataset.neScheme).toBeUndefined();
  expect(root.dataset.neSchemePreference).toBeUndefined();
  expect(tokens.size).toBe(0);
});

test("dark glass fallback and forced-color precedence are explicit, not dependent on UA remapping", async () => {
  const css = await Bun.file(new URL("../nocturna.css", import.meta.url)).text();
  const fallback = css.indexOf("@supports not ((backdrop-filter:");
  const forced = css.indexOf("@media(forced-colors:active)");
  expect(fallback).toBeGreaterThan(0);
  expect(forced).toBeGreaterThan(fallback);
  const compatibility = css.slice(fallback, forced);
  expect(compatibility).toContain(".glass-header,.area-nav");
  expect(compatibility).toContain("background:var(--prisma-solid)!important");
  expect(compatibility).toContain("-webkit-backdrop-filter:none!important");
  const system = css.slice(forced, css.indexOf("@media print"));
  expect(system).toContain("--prisma-solid:Canvas!important");
  expect(system).toContain("--primary:Highlight!important");
  expect(system).toContain("--primary-foreground:HighlightText!important");
  expect(system).toContain('html[data-ne-scheme="dark"][data-ne-visual]');
});

test("night entrance animation never hides text; illustrated cover scrim remains contrast-safe over white", async () => {
  const css = await Bun.file(new URL("../nocturna.css", import.meta.url)).text();
  const animation = css.slice(
    css.indexOf("@keyframes nocturna-content-enter"),
    css.indexOf('html[data-ne-scheme="dark"] .prisma-app :is(.flow-message'),
  );
  expect(animation).toContain("transform:translateY(4px)");
  expect(animation).not.toContain("opacity");
  expect(css).toContain("linear-gradient(90deg,#101522f2,#101522c7)");
  // The minimum opacity c7/255 over white; conservative ceiling per channel.
  const channels = [16, 21, 34].map((c) => Math.ceil((c * 199) / 255 + 255 * (1 - 199 / 255)));
  const ceiling = "#" + channels.map((c) => c.toString(16).padStart(2, "0")).join("");
  for (const text of ["#f0f3fa", "#d4dced", "#f3c7a3"])
    expect(contrastRatio(text, ceiling)).toBeGreaterThanOrEqual(4.6);
});
