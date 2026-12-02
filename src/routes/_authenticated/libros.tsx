import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { BookHeart, ChevronLeft, Heart, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/libros")({
  head: () => ({
    meta: [
      { title: "Libros dedicados — Nuestro Espacio" },
      { name: "description", content: "Una biblioteca de historias escritas especialmente para ustedes." },
    ],
  }),
  component: DedicatedBooksPage,
});

const TEST_BOOK = {
  title: "Las pequeñas razones",
  subtitle: "Un libro dedicado para ti",
  author: "Con todo mi amor",
  dedication: "Esta historia comienza con una sonrisa, sigue con recuerdos compartidos y termina donde tú estás.",
  chapters: [
    {
      title: "Por cómo haces de lo simple, extraordinario",
      text: "Hay días comunes que, por estar contigo, se vuelven inolvidables. Una conversación, una comida, una mirada: todo cambia cuando es compartido.",
    },
    {
      title: "Por cada momento que queremos repetir",
      text: "Quiero guardar las risas grandes, los silencios cómodos y esas pequeñas aventuras que solo nosotros entendemos.",
    },
    {
      title: "Por todo lo que aún está por escribir",
      text: "La mejor parte de nuestra historia no está detrás de nosotros. Está en cada plan nuevo, en cada abrazo y en todo lo que todavía vamos a vivir juntos.",
    },
  ],
};

function DedicatedBooksPage() {
  const [reading, setReading] = useState(false);
  const [chapter, setChapter] = useState(0);

  return (
    <div className="space-y-6">
      <header className="animate-fade-up">
        <p className="text-xs uppercase tracking-[0.25em] text-primary">Nuestra biblioteca</p>
        <h1 className="mt-1 font-display text-3xl font-semibold">Libros dedicados</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Palabras largas para los sentimientos que merecen quedarse.
        </p>
      </header>

      <section className="animate-fade-up grid gap-5 sm:grid-cols-2 lg:grid-cols-3" style={{ animationDelay: "80ms" }}>
        <article className="surface group p-4">
          <button
            type="button"
            onClick={() => {
              setChapter(0);
              setReading(true);
            }}
            className="w-full text-left"
            aria-label={`Leer ${TEST_BOOK.title}`}
          >
            <div className="relative mx-auto aspect-[3/4] w-full max-w-[260px] overflow-hidden rounded-r-2xl rounded-l-md border border-primary/20 bg-[linear-gradient(135deg,#7f1d1d,#be123c_55%,#fda4af)] p-6 shadow-[14px_16px_35px_-18px_rgba(76,5,25,.8)] transition-transform duration-300 group-hover:-translate-y-1 group-hover:rotate-[.5deg]">
              <div className="absolute inset-y-0 left-0 w-3 bg-black/10" />
              <div className="relative flex h-full flex-col items-center text-center text-white">
                <Heart className="size-7 fill-white/15" />
                <h2 className="mt-auto font-display text-2xl font-semibold leading-tight">{TEST_BOOK.title}</h2>
                <p className="mt-3 text-xs tracking-[0.12em] text-white/80">{TEST_BOOK.subtitle}</p>
                <p className="mt-auto text-xs text-white/75">{TEST_BOOK.author}</p>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between gap-3">
              <div>
                <p className="font-display text-lg font-semibold">{TEST_BOOK.title}</p>
                <p className="text-xs text-muted-foreground">Libro de prueba · {TEST_BOOK.chapters.length} capítulos</p>
              </div>
              <BookHeart className="size-5 shrink-0 text-primary" />
            </div>
          </button>
        </article>
      </section>

      {reading && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={TEST_BOOK.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/90 p-3 backdrop-blur-md"
          onClick={() => setReading(false)}
        >
          <article
            className="surface animate-fade-up relative max-h-[92vh] w-full max-w-2xl overflow-y-auto p-6 sm:p-10"
            onClick={(event) => event.stopPropagation()}
          >
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute right-3 top-3"
              onClick={() => setReading(false)}
              aria-label="Cerrar libro"
            >
              <X className="size-4" />
            </Button>

            {chapter === 0 && (
              <header className="mb-8 border-b border-border pb-8 text-center">
                <Heart className="mx-auto size-7 fill-primary/15 text-primary" />
                <p className="mt-5 text-xs uppercase tracking-[0.25em] text-primary">{TEST_BOOK.subtitle}</p>
                <h2 className="mt-3 font-display text-4xl font-semibold">{TEST_BOOK.title}</h2>
                <p className="mt-3 text-sm italic text-muted-foreground">{TEST_BOOK.dedication}</p>
                <p className="mt-6 text-xs text-muted-foreground">{TEST_BOOK.author}</p>
              </header>
            )}

            <div className="mx-auto max-w-xl">
              <p className="text-xs text-primary">Capítulo {chapter + 1} de {TEST_BOOK.chapters.length}</p>
              <h3 className="mt-2 font-display text-2xl font-semibold">{TEST_BOOK.chapters[chapter].title}</h3>
              <p className="mt-5 whitespace-pre-wrap font-serif text-lg leading-8 text-foreground/90">
                {TEST_BOOK.chapters[chapter].text}
              </p>
            </div>

            <footer className="mt-10 flex items-center justify-between border-t border-border pt-5">
              <Button
                variant="outline"
                className="rounded-full"
                disabled={chapter === 0}
                onClick={() => setChapter((value) => Math.max(0, value - 1))}
              >
                <ChevronLeft className="size-4" /> Anterior
              </Button>
              {chapter < TEST_BOOK.chapters.length - 1 ? (
                <Button className="rounded-full" onClick={() => setChapter((value) => value + 1)}>
                  Siguiente
                </Button>
              ) : (
                <Button className="rounded-full" onClick={() => setReading(false)}>
                  <Heart className="size-4" /> Terminar
                </Button>
              )}
            </footer>
          </article>
        </div>
      )}
    </div>
  );
}
