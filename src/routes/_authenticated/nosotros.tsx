import { createFileRoute } from "@tanstack/react-router";
import { AreaHub } from "@/components/area-navigation";
import { AREAS } from "@/lib/navigation";
export const Route = createFileRoute("/_authenticated/nosotros")({
  head: () => ({ meta: [{ title: AREAS[1].label + " — Nuestro Espacio" }] }),
  component: () => <AreaHub area={AREAS[1]} />,
});
