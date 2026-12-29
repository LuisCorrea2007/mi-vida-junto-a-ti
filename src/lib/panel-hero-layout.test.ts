import { expect, test } from "bun:test";

test("panel hero preserves dynamic text with separate decorative quote and row", async () => {
  const source = await Bun.file(new URL("../routes/_authenticated/panel.tsx", import.meta.url)).text();
  expect(source).toContain('className="lumen-elapsed-number">{elapsed.dias.toLocaleString("es")}</span>');
  expect(source).toContain('className="lumen-elapsed-unit">días juntos</span>');
  expect(source).toContain('className="glass-hero-row"');
  expect(source).toContain('className="hero-quote-text">{quote}</span>');
  expect(source.match(/className="hero-quote-mark" aria-hidden="true"/g)?.length).toBe(2);
  expect(source).toContain('src={cover}');
});

test("a loaded authorized photo is visible in the hero at intermediate viewport widths", async () => {
  const css = await Bun.file(new URL("../prisma.css", import.meta.url)).text();
  expect(css).toContain(".prisma-app .glass-panel-hero .glass-hero-art.has-photo {display:flex;}");
});
