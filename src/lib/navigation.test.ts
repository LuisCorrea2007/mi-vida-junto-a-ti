import { expect, test } from "bun:test";
import { AREAS, routeArea, familyOf, PRIVATE_ROUTE } from "./navigation";
const old = [
  "/panel",
  "/mundo",
  "/mensajes",
  "/conexion",
  "/cartas",
  "/cupones",
  "/cumplidos",
  "/sorpresas",
  "/dedicatorias",
  "/libros",
  "/rituales",
  "/cuidarnos",
  "/promesas",
  "/calendario",
  "/cerca",
  "/metas",
  "/tareas",
  "/deseos",
  "/lugares",
  "/recetas",
  "/pelis",
  "/notas",
  "/galeria",
  "/videos",
  "/diario",
  "/canciones",
  "/capsulas",
  "/libro",
  "/estadisticas",
  "/juegos",
  "/dados",
  "/ruleta",
  "/retos",
  "/diversion",
  "/trivia",
];
test("five ordered areas preserve 35 previous destinations exactly once", () => {
  expect(AREAS.map((a) => a.label)).toEqual([
    "Inicio",
    "Nosotros",
    "Recuerdos",
    "Planes",
    "Juntos",
  ]);
  const routes = AREAS.flatMap((a) => a.groups.flatMap((g) => g.items.map((i) => i.to)));
  expect([...routes, PRIVATE_ROUTE].sort()).toEqual(old.sort());
  expect(new Set(routes).size).toBe(routes.length);
});
test("deep-linked notes and games select the right area and family", () => {
  expect(routeArea("/notas/123")?.label).toBe("Recuerdos");
  expect(routeArea("/dados")?.label).toBe("Juntos");
  expect(familyOf("/promesas")?.label).toBe("Detalles de amor");
  expect(familyOf("/libros")?.label).toBe("Nuestros libros");
  expect(routeArea("/notas-fake")).toBeUndefined();
});
test("location remains private and retired routes are not new sections", () => {
  expect(PRIVATE_ROUTE).toBe("/cerca");
  expect(routeArea("/cerca")).toBeUndefined();
  expect(routeArea("/ajustes")).toBeUndefined();
  expect(routeArea("/cine")).toBeUndefined();
  expect(routeArea("/consejero/foo")).toBeUndefined();
});
