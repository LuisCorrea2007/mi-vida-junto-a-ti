import { createFileRoute } from "@tanstack/react-router";
import { AreaHub } from "@/components/area-navigation";
import { AREAS } from "@/lib/navigation";
export const Route = createFileRoute("/_authenticated/planes")({
  head: () => ({ meta: [{ title: AREAS[3].label + " — Nuestro Espacio" }] }),
  component: () => <AreaHub area={AREAS[3]} />,
});
