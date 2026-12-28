import { expect, test } from "bun:test";
import { AREAS, PRIVATE_ROUTE } from "./navigation";
import { SCREEN_DESIGN, screenDesign, sectionNavIndex } from "./screen-design";
const paths = [
  ...new Set([
    ...AREAS.map((a) => a.to),
    ...AREAS.flatMap((a) => a.groups.flatMap((g) => g.items.map((i) => i.to))),
    PRIVATE_ROUTE,
    "/ajustes",
  ]),
];
test("every active route including settings and private location has a visual archetype", () => {
  expect(paths.length).toBe(40);
  expect(Object.keys(SCREEN_DESIGN).sort()).toEqual([...paths].sort());
  for (const path of paths) expect(screenDesign(path)?.key).toBe(path.slice(1));
});
test("detail and specialty routes retain the intended layout without matching retired routes", () => {
  expect(screenDesign("/notas/123")?.archetype).toBe("reader");
  expect(screenDesign("/mensajes")?.archetype).toBe("conversation");
  expect(screenDesign("/galeria")?.archetype).toBe("media");
  expect(screenDesign("/mundo")).toBeUndefined();
  expect(screenDesign("/cerca")?.archetype).toBe("privacy");
  expect(screenDesign("/notas-fake")).toBeUndefined();
  expect(screenDesign("/cine")?.archetype).toBe("media");
  expect(screenDesign("/consejero")).toBeUndefined();
});
test("sliding navigation indicator selects only valid areas and preserves nested paths", () => {
  expect(sectionNavIndex("/panel")).toBe(0);
  expect(sectionNavIndex("/nosotros")).toBe(1);
  expect(sectionNavIndex("/notas/123")).toBe(2);
  expect(sectionNavIndex("/calendario")).toBe(3);
  expect(sectionNavIndex("/dados")).toBe(4);
  expect(sectionNavIndex("/cine")).toBe(4);
  expect(sectionNavIndex("/ajustes")).toBe(-1);
});
