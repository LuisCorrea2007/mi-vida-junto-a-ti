import { createFileRoute } from "@tanstack/react-router";
import { AreaHub } from "@/components/area-navigation";
import { AREAS } from "@/lib/navigation";
export const Route = createFileRoute("/_authenticated/recuerdos")({
  head: () => ({ meta: [{ title: AREAS[2].label + " — Nuestro Espacio" }] }),
  component: () => <AreaHub area={AREAS[2]} />,
});
