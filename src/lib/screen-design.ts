import { AREAS, routeArea } from "./navigation";
export type Archetype =
  | "home"
  | "hub"
  | "conversation"
  | "care"
  | "correspondence"
  | "media"
  | "journal"
  | "reader"
  | "planner"
  | "collection"
  | "play"
  | "immersive"
  | "insight"
  | "privacy"
  | "account";
const screen = <P extends string>(path: P, archetype: Archetype, chapter: string) => ({
  key: path.slice(1),
  archetype,
  chapter,
});
export const SCREEN_DESIGN = {
  "/panel": screen("/panel", "home", "Hoy"),
  "/nosotros": screen("/nosotros", "hub", "Nosotros"),
  "/recuerdos": screen("/recuerdos", "hub", "Recuerdos"),
  "/planes": screen("/planes", "hub", "Planes"),
  "/juntos": screen("/juntos", "hub", "Juntos"),
  "/mensajes": screen("/mensajes", "conversation", "Solo para los dos"),
  "/conexion": screen("/conexion", "care", "Conexión"),
  "/cuidarnos": screen("/cuidarnos", "care", "Cuidado mutuo"),
  "/rituales": screen("/rituales", "care", "Rituales"),
  "/cartas": screen("/cartas", "correspondence", "Correspondencia"),
  "/cupones": screen("/cupones", "correspondence", "Detalles"),
  "/cumplidos": screen("/cumplidos", "correspondence", "Palabras bonitas"),
  "/sorpresas": screen("/sorpresas", "correspondence", "Sorpresas"),
  "/dedicatorias": screen("/dedicatorias", "correspondence", "Para siempre"),
  "/promesas": screen("/promesas", "care", "Compromisos"),
  "/galeria": screen("/galeria", "media", "Álbum de los dos"),
  "/videos": screen("/videos", "media", "Momentos en movimiento"),
  "/diario": screen("/diario", "journal", "Nuestro diario"),
  "/notas": screen("/notas", "journal", "Notas"),
  "/capsulas": screen("/capsulas", "journal", "Para el futuro"),
  "/canciones": screen("/canciones", "collection", "Nuestra banda sonora"),
  "/libro": screen("/libro", "reader", "Nuestra historia"),
  "/libros": screen("/libros", "collection", "Biblioteca"),
  "/calendario": screen("/calendario", "planner", "Nuestras citas"),
  "/lugares": screen("/lugares", "planner", "Lugares"),
  "/metas": screen("/metas", "planner", "Sueños con fecha"),
  "/deseos": screen("/deseos", "planner", "Deseos"),
  "/tareas": screen("/tareas", "planner", "Lista de los dos"),
  "/pelis": screen("/pelis", "collection", "Cine en casa"),
  "/recetas": screen("/recetas", "collection", "A cuatro manos"),
  "/mundo": screen("/mundo", "immersive", "Mundo compartido"),
  "/juegos": screen("/juegos", "play", "Arcade de los dos"),
  "/dados": screen("/dados", "immersive", "Dados del amor"),
  "/ruleta": screen("/ruleta", "play", "Que decida el azar"),
  "/retos": screen("/retos", "play", "Misiones juntos"),
  "/trivia": screen("/trivia", "play", "¿Cuánto me conoces?"),
  "/diversion": screen("/diversion", "play", "Ideas divertidas"),
  "/estadisticas": screen("/estadisticas", "insight", "Nuestra historia en números"),
  "/cerca": screen("/cerca", "privacy", "Ubicación voluntaria"),
  "/ajustes": screen("/ajustes", "account", "Cuenta y privacidad"),
} as const;
export function screenDesign(
  pathname: string,
): { key: string; archetype: Archetype; chapter: string } | undefined {
  if (pathname.startsWith("/notas/"))
    return { key: "nota", archetype: "reader", chapter: "Nuestra historia" };
  return SCREEN_DESIGN[pathname as keyof typeof SCREEN_DESIGN];
}
export function sectionNavIndex(pathname: string) {
  const active = routeArea(pathname);
  return AREAS.findIndex((a) => a.to === active?.to);
}
