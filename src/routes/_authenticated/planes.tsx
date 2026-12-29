import { Link, createFileRoute } from "@tanstack/react-router";
import { AreaHub } from "@/components/area-navigation";
import { AREAS } from "@/lib/navigation";
export const Route = createFileRoute("/_authenticated/planes")({
  head: () => ({ meta: [{ title: AREAS[3].label + " — Nuestro Espacio" }] }),
  component: () => (
    <div className="space-y-5">
      <section className="surface rounded-3xl p-5 flex flex-wrap gap-3 items-center justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">
            Citas inteligentes
          </p>
          <h2 className="font-display text-xl font-semibold">Elijan un plan para hoy</h2>
          <p className="text-sm text-muted-foreground">
            Ideas de sus lugares, deseos, recetas, pelis y metas.
          </p>
        </div>
        <Link
          to="/calendario"
          hash="cita-inteligente"
          className="min-h-11 inline-flex items-center rounded-full bg-primary text-primary-foreground px-5 py-2 text-sm font-semibold"
        >
          Encontrar ideas
        </Link>
      </section>
      <AreaHub area={AREAS[3]} />
    </div>
  ),
});
