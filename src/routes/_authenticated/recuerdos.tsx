import { createFileRoute } from "@tanstack/react-router";
import { AreaHub } from "@/components/area-navigation";
import { MemoryTimeline } from "@/components/memory-timeline";
import { AREAS } from "@/lib/navigation";
export const Route = createFileRoute("/_authenticated/recuerdos")({
  head: () => ({ meta: [{ title: AREAS[2].label + " — Nuestro Espacio" }] }),
  component: () => (
    <div className="space-y-6 min-w-0">
      <AreaHub area={AREAS[2]} />
      <MemoryTimeline />
    </div>
  ),
});
