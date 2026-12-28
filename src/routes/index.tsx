import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, CalendarHeart, Images, LockKeyhole, NotebookPen, Stars } from "lucide-react";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/brand-mark";
import { EntryArt } from "@/components/entry-art";
import { recoveryFlow } from "@/lib/auth-recovery";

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
    title: "Palabras que se quedan",
    text: "Notas, cartas y mensajes para decirse lo que importa.",
    tint: "orchid",
  },
  {
    icon: Images,
    title: "Su álbum de recuerdos",
    text: "Fotos y momentos favoritos, ordenados a su manera.",
    tint: "sky",
  },
  {
    icon: CalendarHeart,
    title: "Planes para los dos",
    text: "Citas, aniversarios, metas y pequeñas aventuras.",
    tint: "rose",
  },
  {
    icon: Stars,
    title: "Diversión compartida",
    text: "Retos, preguntas, juegos y una sala retro para descubrir.",
    tint: "sea",
  },
];

function Landing() {
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active && data.session && !recoveryFlow.requested)
        void navigate({ to: "/panel", replace: true });
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (
        active &&
        session &&
        !recoveryFlow.requested &&
        (event === "INITIAL_SESSION" || event === "SIGNED_IN")
      )
        void navigate({ to: "/panel", replace: true });
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [navigate]);

  return (
    <div className="entry-page entry-landing min-h-screen">
      <header className="entry-nav">
        <Link to="/" className="entry-wordmark" aria-label="Nuestro Espacio · Inicio">
          <BrandMark size={43} />
          <span>
            Nuestro Espacio<small>Solo para ustedes</small>
          </span>
        </Link>
        <Link to="/auth" search={{ mode: "login" }} className="entry-header-link">
          Entrar <ArrowRight size={16} />
        </Link>
      </header>
      <main className="entry-landing-main">
        <section className="entry-hero">
          <div className="entry-hero-copy">
            <span className="entry-eyebrow">
              <LockKeyhole size={14} /> SU RINCÓN, SUS REGLAS
            </span>
            <h1>
              Todo lo nuestro.
              <br />
              <em>En un solo lugar.</em>
            </h1>
            <p>
              Un pequeño universo para ustedes dos. Guarden sus recuerdos, planeen lo que viene y
              hagan especiales los días normales.
            </p>
            <div className="entry-actions">
              <Button asChild size="lg" className="entry-primary">
                <Link to="/auth" search={{ mode: "signup" }}>
                  Crear nuestro espacio <ArrowRight size={19} />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="entry-secondary">
                <Link to="/auth" search={{ mode: "login" }}>
                  Ya tenemos cuenta
                </Link>
              </Button>
            </div>
            <span className="entry-trust">
              <LockKeyhole size={16} /> Cada pareja tiene su propio espacio privado.
            </span>
          </div>
          <EntryArt />
        </section>
        <section className="entry-features" aria-labelledby="entry-features-title">
          <div className="entry-section-head">
            <p>PEQUEÑAS COSAS, GRANDES RECUERDOS</p>
            <h2 id="entry-features-title">Su historia merece su espacio.</h2>
          </div>
          <div className="entry-feature-grid">
            {FEATURES.map(({ icon: Icon, title, text, tint }) => (
              <article key={title} className="entry-feature" data-tint={tint}>
                <span className="entry-feature-icon">
                  <Icon size={23} />
                </span>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>
      </main>
      <footer className="entry-footer">
        <span>
          <BrandMark size={26} /> Nuestro Espacio
        </span>
        <p>Hecho para acompañar sus días, a su ritmo.</p>
      </footer>
    </div>
  );
}
