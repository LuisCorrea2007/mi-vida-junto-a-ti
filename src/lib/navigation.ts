export const PRIVATE_ROUTE = "/cerca" as const;
export const AREAS = [
  {
    label: "Inicio",
    to: "/panel",
    description: "Su día, lo que viene y lo que han vivido.",
    icon: "Home",
    groups: [
      {
        label: "Inicio",
        description: "Su día en un vistazo",
        icon: "Home",
        items: [{ to: "/panel", label: "Inicio" }],
      },
      {
        label: "Nuestros números",
        description: "Un resumen de su historia",
        icon: "BarChart3",
        items: [{ to: "/estadisticas", label: "Estadísticas" }],
      },
    ],
  },
  {
    label: "Nosotros",
    to: "/nosotros",
    description: "Pequeñas cosas que los acercan cada día.",
    icon: "Heart",
    groups: [
      {
        label: "Mensajes",
        description: "Su conversación privada",
        icon: "MessageCircleHeart",
        items: [{ to: "/mensajes", label: "Mensajes" }],
      },
      {
        label: "Conexión",
        description: "Cómo están y qué necesitan",
        icon: "Handshake",
        items: [
          { to: "/conexion", label: "Conexión" },
          { to: "/cuidarnos", label: "Cuidarnos" },
          { to: "/rituales", label: "Rituales" },
        ],
      },
      {
        label: "Detalles de amor",
        description: "Palabras y gestos para recordar",
        icon: "Gift",
        items: [
          { to: "/cartas", label: "Cartas" },
          { to: "/cupones", label: "Cupones" },
          { to: "/cumplidos", label: "Cumplidos" },
          { to: "/sorpresas", label: "Sorpresas" },
          { to: "/dedicatorias", label: "Dedicatorias" },
          { to: "/promesas", label: "Promesas" },
        ],
      },
    ],
  },
  {
    label: "Recuerdos",
    to: "/recuerdos",
    description: "Su historia, hecha de momentos reales.",
    icon: "Images",
    groups: [
      {
        label: "Álbum",
        description: "Fotos y videos de los dos",
        icon: "Images",
        items: [
          { to: "/galeria", label: "Galería" },
          { to: "/videos", label: "Videos" },
        ],
      },
      {
        label: "Nuestra historia",
        description: "Notas, fechas y recuerdos por abrir",
        icon: "NotebookPen",
        items: [
          { to: "/diario", label: "Diario" },
          { to: "/notas", label: "Notas" },
          { to: "/capsulas", label: "Cápsulas" },
          { to: "/canciones", label: "Canciones" },
        ],
      },
      {
        label: "Nuestros libros",
        description: "Historias escritas y dedicadas",
        icon: "BookOpen",
        items: [
          { to: "/libro", label: "Libro de recuerdos" },
          { to: "/libros", label: "Libros dedicados" },
        ],
      },
    ],
  },
  {
    label: "Planes",
    to: "/planes",
    description: "Un futuro que imaginan entre los dos.",
    icon: "CalendarHeart",
    groups: [
      {
        label: "Citas y lugares",
        description: "Fechas y sitios por descubrir",
        icon: "CalendarHeart",
        items: [
          { to: "/calendario", label: "Calendario" },
          { to: "/lugares", label: "Lugares" },
        ],
      },
      {
        label: "Planes compartidos",
        description: "Metas, deseos y pendientes",
        icon: "ListChecks",
        items: [
          { to: "/metas", label: "Metas" },
          { to: "/deseos", label: "Deseos" },
          { to: "/tareas", label: "Tareas" },
        ],
      },
      {
        label: "Ideas para citas",
        description: "Cocinar y ver algo juntos",
        icon: "Clapperboard",
        items: [
          { to: "/pelis", label: "Pelis" },
          { to: "/recetas", label: "Recetas" },
        ],
      },
    ],
  },
  {
    label: "Juntos",
    to: "/juntos",
    description: "Un rato para jugar y estar cerca.",
    icon: "Dices",
    groups: [
      {
        label: "Cine juntos",
        description: "Una noche de cine sincronizada y privada",
        icon: "Clapperboard",
        items: [{ to: "/cine", label: "Cine juntos" }],
      },
      {
        label: "Jugar juntos",
        description: "Juegos, preguntas y desafíos",
        icon: "Dices",
        items: [
          { to: "/juegos", label: "Juegos" },
          { to: "/dados", label: "Dados" },
          { to: "/ruleta", label: "Ruleta" },
          { to: "/retos", label: "Retos" },
          { to: "/trivia", label: "Trivia" },
          { to: "/diversion", label: "Diversión" },
        ],
      },
    ],
  },
] as const;
export type Area = (typeof AREAS)[number];
export type Family = Area["groups"][number];
export const isRouteActive = (pathname: string, to: string) =>
  pathname === to || pathname.startsWith(`${to}/`);
export const routeArea = (pathname: string): Area | undefined =>
  AREAS.find(
    (a) =>
      isRouteActive(pathname, a.to) ||
      a.groups.some((g) => g.items.some((i) => isRouteActive(pathname, i.to))),
  );
export const familyOf = (pathname: string): Family | undefined =>
  routeArea(pathname)?.groups.find((g) => g.items.some((i) => isRouteActive(pathname, i.to)));

/** Navigation context from the canonical catalog only. Never accept arbitrary URL
 * input as a destination or expose private account modules as area sections. */
export function featureNavigation(pathname: string) {
  const area = routeArea(pathname);
  const family = familyOf(pathname);
  if (!area || !family || pathname === area.to) return undefined;
  const groups = area.groups
    .map((group) => ({
      label: group.label,
      icon: group.icon,
      items: group.items
        .filter((item) => item.to !== area.to)
        .map((item) => ({ ...item, current: isRouteActive(pathname, item.to) })),
    }))
    .filter((group) => group.items.length > 0);
  return { area, family, groups };
}
