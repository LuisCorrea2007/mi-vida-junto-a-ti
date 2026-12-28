import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { CalendarHeart, Heart, Images, NotebookPen, Stars } from "lucide-react";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Nuestro Espacio — el rincón privado de los dos" },
      {
        name: "description",
        content:
          "Un lugar íntimo para guardar notas, fotos, citas y recuerdos de pareja. Privado, cálido y solo para ustedes dos.",
      },
      { property: "og:title", content: "Nuestro Espacio — el rincón privado de los dos" },
      {
        property: "og:description",
        content: "Notas, fotos, citas y recuerdos de pareja en un espacio privado.",
      },
    ],
  }),
  component: Landing,
});

const FEATURES = [
  {
    icon: NotebookPen,
    title: "Notas que se responden",
    text: "Cartas, agradecimientos y recuerdos con hilos de conversación y reacciones.",
  },
  {
    icon: Images,
    title: "Galería compartida",
    text: "Fotos organizadas en álbumes, con favoritas, etiquetas y visor a pantalla completa.",
  },
  {
    icon: CalendarHeart,
    title: "Citas y aniversarios",
    text: "Propón planes, acepta invitaciones y no vuelvas a olvidar una fecha importante.",
  },
  {
    icon: Stars,
    title: "Deseos y diario",
    text: "Lista de deseos con votos y una línea de tiempo con los hitos de la relación.",
  },
];

function Landing() {
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active && data.session) void navigate({ to: "/panel", replace: true });
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (active && session && (event === "INITIAL_SESSION" || event === "SIGNED_IN"))
        void navigate({ to: "/panel", replace: true });
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [navigate]);
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-6">
        <span className="flex items-center gap-2 font-display text-lg font-semibold">
          <Heart className="size-5 fill-primary text-primary" /> Nuestro Espacio
        </span>
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" className="rounded-full">
            <Link to="/auth">Entrar</Link>
          </Button>
        </div>
      </header>

      <section className="glass-landing relative mx-auto max-w-6xl overflow-hidden rounded-[1.5rem] sm:rounded-[2rem]">
        <div className="mx-auto max-w-4xl px-4 py-16 text-center sm:py-24">
          <p className="animate-fade-up text-xs font-medium uppercase tracking-[0.18em] text-primary">
            privado · sin ruido · para dos
          </p>
          <h1 className="animate-fade-up mt-5 font-display text-4xl font-bold leading-tight text-foreground sm:text-7xl">
            Todo lo nuestro, en un<span className="text-primary"> solo lugar</span>
          </h1>
          <p className="animate-fade-up mx-auto mt-6 max-w-xl text-base text-muted-foreground">
            Un espacio íntimo donde guardar las notas que se escriben, las fotos que toman, las
            citas que planean y los hitos que quieren recordar siempre.
          </p>
          <div className="animate-fade-up mt-9 flex flex-wrap justify-center gap-3">
            <Button
              asChild
              size="lg"
              className="w-full rounded-xl px-6 shadow-[var(--shadow-lift)] min-[420px]:w-auto sm:px-8"
            >
              <Link to="/auth">Crear nuestro espacio</Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="w-full rounded-xl px-6 bg-white/50 text-primary border-white hover:text-primary hover:bg-white/80 min-[420px]:w-auto sm:px-8"
            >
              <Link to="/auth">Ya tenemos cuenta</Link>
            </Button>
          </div>
          <Heart className="mx-auto mt-12 size-9 fill-primary/25 text-primary" />
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-20">
        <h2 className="text-center font-display text-3xl font-semibold">
          Lo que pueden hacer juntos
        </h2>
        <div className="mt-10 grid gap-5 sm:grid-cols-2">
          {FEATURES.map((f) => (
            <article
              key={f.title}
              className="surface p-6 transition-shadow hover:shadow-[var(--shadow-lift)]"
            >
              <f.icon className="size-6 text-primary" />
              <h3 className="mt-4 font-display text-xl font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{f.text}</p>
            </article>
          ))}
        </div>
      </section>

      <footer className="border-t py-10 text-center text-sm text-muted-foreground">
        Hecho con cariño para dos personas. Sus datos son solo suyos.
      </footer>
    </div>
  );
}
