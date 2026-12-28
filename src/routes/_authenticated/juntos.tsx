import { createFileRoute } from "@tanstack/react-router";
import { AreaHub } from "@/components/area-navigation";
import { AREAS } from "@/lib/navigation";
export const Route = createFileRoute("/_authenticated/juntos")({
  head: () => ({ meta: [{ title: AREAS[4].label + " — Nuestro Espacio" }] }),
  component: () => <AreaHub area={AREAS[4]} />,
});
