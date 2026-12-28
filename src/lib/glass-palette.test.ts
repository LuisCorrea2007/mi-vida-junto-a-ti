import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const token = (name: string) =>
  css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`))?.[1]?.toLowerCase();
const luminance = (hex: string) => {
  const rgb = hex
    .slice(1)
    .match(/../g)!
    .map((v) => parseInt(v, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
};
const ratio = (a: string, b: string) => {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
test("Aurora uses cohesive cool ink, lavender CTA and pale mist tokens", () => {
  expect(token("background")).toBe("#f3f4fb");
  expect(token("foreground")).toBe("#2e3047");
  expect(token("primary")).toBe("#62518e");
  expect(token("muted-foreground")).toBe("#545b73");
  expect(token("ring")).toBe("#62518e");
});
test("text and action colors exceed WCAG AA against palette and conservative pale surfaces", () => {
  for (const background of ["#ffffff", "#f3f4fb", "#e7e4f5", "#e1eef7", "#f7e3ed", "#fbe8de", "#d1e4fb", "#e4d6f9", "#f8d9e8", "#fbe4d4"]) {
    expect(ratio(token("foreground")!, background)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(token("muted-foreground")!, background)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(token("primary")!, background)).toBeGreaterThanOrEqual(4.5);
  }
  expect(ratio(token("primary")!, token("primary-foreground")!)).toBeGreaterThanOrEqual(4.5);
});
test("translucent design includes progressive enhancement and reduced-transparency fallback", () => {
  expect(css).toContain("--glass-surface:");
  expect(css).toContain("prefers-reduced-transparency");
  expect(css).toContain("backdrop-filter: blur");
  expect(css).toContain("--ambient-gradient:");
});
