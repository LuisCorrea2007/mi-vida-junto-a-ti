import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Brain, Check, Eye, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useRealtime } from "@/hooks/use-realtime";
import { notifyPartner } from "@/lib/notify";
import { celebrate } from "@/lib/celebrate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/trivia")({
  head: () => ({
    meta: [
      { title: "¿Cuánto me conoces? — Nuestro Espacio" },
      {
        name: "description",
        content: "Preguntas sobre nosotros: adivina lo que tu pareja respondió.",
      },
      { property: "og:title", content: "¿Cuánto me conoces? — Nuestro Espacio" },
      { property: "og:description", content: "Trivia de pareja con puntos de complicidad." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TriviaPage,
});

const IDEAS = [
  "¿Cuál es mi comida favorita?",
  "¿Qué canción me pone de buen humor?",
  "¿Dónde fue nuestra primera cita?",
  "¿Qué me da más miedo?",
  "¿Cuál es mi sueño más grande?",
  "¿Qué detalle tuyo me enamora más?",
];

type Q = {
  id: string;
  user_id: string;
  question: string;
  answer: string;
  guess: string | null;
  correct: boolean | null;
  created_at: string;
};

function TriviaPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  useRealtime("trivia_questions");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [guesses, setGuesses] = useState<Record<string, string>>({});
  const guard = useRef(false);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<"todas" | "pendientes" | "resueltas">("todas");

  const {
    data: items = [],
    isPending,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["trivia"],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("trivia_questions")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Q[];
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["trivia"] });

  const forMe = items.filter((q) => q.user_id !== user?.id);
  const mine = items.filter((q) => q.user_id === user?.id);
  const score = useMemo(() => {
    const judged = forMe.filter((q) => q.correct !== null);
    return { hits: judged.filter((q) => q.correct).length, total: judged.length };
  }, [forMe]);

  async function action(fn: () => Promise<void>) {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    try {
      await fn();
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo completar");
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  async function add() {
    if (!question.trim() || !answer.trim() || !user) return;
    const text = question.trim().slice(0, 240),
      reply = answer.trim().slice(0, 240);
    await action(async () => {
      const { error } = await supabase
        .from("trivia_questions")
        .insert({ user_id: user.id, question: text, answer: reply });
      if (error) throw Error("No se pudo guardar la pregunta");
      setQuestion("");
      setAnswer("");
      void notifyPartner(user.id, {
        type: "trivia",
        title: "Te dejé una pregunta",
        message: text,
        link: "/trivia",
      }).catch(() => toast.warning("Pregunta guardada, aviso no enviado"));
      toast.success("Pregunta enviada");
    });
  }
  async function guess(q: Q) {
    const g = guesses[q.id]?.trim();
    if (!g || !user || q.guess) return;
    await action(async () => {
      const { data, error } = await supabase
        .from("trivia_questions")
        .update({ guess: g.slice(0, 240), guessed_at: new Date().toISOString() })
        .eq("id", q.id)
        .is("guess", null)
        .select("id")
        .maybeSingle();
      if (error || !data) throw Error("No se pudo registrar la respuesta; actualiza la pregunta");
      setGuesses((prev) => ({ ...prev, [q.id]: "" }));
      void notifyPartner(user.id, {
        type: "trivia",
        title: "Respondió tu pregunta",
        message: q.question,
        link: "/trivia",
      }).catch(() => toast.warning("Respuesta guardada, aviso no enviado"));
    });
  }
  async function judge(q: Q, correct: boolean) {
    if (!user || q.user_id !== user.id || q.correct !== null) return;
    await action(async () => {
      const { data, error } = await supabase
        .from("trivia_questions")
        .update({ correct })
        .eq("id", q.id)
        .eq("user_id", user.id)
        .is("correct", null)
        .select("id")
        .maybeSingle();
      if (error || !data) throw Error("No se pudo calificar");
      if (correct) celebrate(12);
      toast.success("Resultado guardado");
    });
  }
  async function remove(id: string) {
    if (!user) return;
    await action(async () => {
      const { data, error } = await supabase
        .from("trivia_questions")
        .delete()
        .eq("id", id)
        .eq("user_id", user.id)
        .select("id")
        .maybeSingle();
      if (error || !data) throw Error("No se pudo borrar");
    });
  }
  const filtered = forMe.filter(
    (q) => filter === "todas" || (filter === "pendientes" ? !q.guess : !!q.guess),
  );
  const pending = forMe.filter((q) => !q.guess).length;
  return (
    <div className="space-y-6">
      <header className="feature-header flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-primary">Risas</p>
          <h1 className="font-display text-3xl font-semibold">¿Cuánto me conoces?</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Escribe una pregunta sobre ti con tu respuesta secreta. Tu pareja adivina y luego se
            revela.
          </p>
        </div>
        <div className="trivia-score surface px-5 py-3 text-center">
          <p className="font-display text-2xl font-semibold text-primary">
            {score.hits}/{score.total}
          </p>
          <p className="text-[11px] text-muted-foreground">tus aciertos</p>
        </div>
      </header>

      <section className="surface space-y-3 p-4">
        <div className="flex flex-wrap gap-2">
          {IDEAS.map((i) => (
            <button
              key={i}
              onClick={() => setQuestion(i)}
              className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary"
            >
              {i}
            </button>
          ))}
        </div>
        <Input
          aria-label="Tu pregunta"
          maxLength={240}
          disabled={busy}
          placeholder="Tu pregunta"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <Input
          aria-label="Tu respuesta"
          maxLength={240}
          disabled={busy}
          placeholder="Tu respuesta (se muestra al revelar en la app)"
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
        />
        <Button onClick={add} disabled={busy || !question.trim() || !answer.trim()}>
          <Plus className="size-4" /> Enviar pregunta
        </Button>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">
          Para que adivines · {pending} por responder
        </h2>
        <div role="group" aria-label="Filtro de preguntas" className="flex flex-wrap gap-2">
          {(["todas", "pendientes", "resueltas"] as const).map((t) => (
            <Button
              size="sm"
              key={t}
              variant={filter === t ? "default" : "outline"}
              aria-pressed={filter === t}
              onClick={() => setFilter(t)}
            >
              {t === "todas" ? "Todas" : t === "pendientes" ? "Por responder" : "Respondidas"}
            </Button>
          ))}
        </div>
        {isPending && (
          <p role="status" className="surface p-4">
            Cargando preguntas…
          </p>
        )}
        {isError && (
          <div role="alert" className="surface p-4">
            No se pudieron cargar preguntas.{" "}
            <Button variant="outline" onClick={() => refetch()}>
              Reintentar
            </Button>
          </div>
        )}
        {!isPending && !isError && filtered.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {filter === "todas"
              ? "Cuando tu pareja te deje una pregunta, aparecerá aquí."
              : "No hay preguntas en esta selección."}
          </p>
        )}
        {filtered.map((q) => (
          <article key={q.id} className="surface space-y-2 p-4">
            <p className="flex items-center gap-2 font-medium">
              <Brain className="size-4 text-primary" /> {q.question}
            </p>
            {q.guess ? (
              <div className="grid gap-1 text-sm sm:grid-cols-2">
                <p>
                  Tu respuesta: <span className="text-foreground">{q.guess}</span>
                </p>
                <p>
                  Su respuesta: <span className="font-semibold text-primary">{q.answer}</span>
                </p>
                <p className={cn("text-xs", q.correct ? "text-primary" : "text-muted-foreground")}>
                  {q.correct === null
                    ? "Esperando que diga si acertaste…"
                    : q.correct
                      ? "¡Acertaste! Te conoce el corazón."
                      : "Casi… ahora ya lo sabes."}
                </p>
              </div>
            ) : (
              <div className="flex gap-2">
                <Input
                  placeholder="¿Qué crees que respondió?"
                  value={guesses[q.id] ?? ""}
                  onChange={(e) => setGuesses({ ...guesses, [q.id]: e.target.value })}
                />
                <Button disabled={busy || !guesses[q.id]?.trim()} onClick={() => guess(q)}>
                  <Eye className="size-4" /> Revelar
                </Button>
              </div>
            )}
          </article>
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Mis preguntas</h2>
        {mine.map((q) => (
          <article key={q.id} className="surface flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{q.question}</p>
              <p className="text-xs text-muted-foreground">
                Tu respuesta: {q.answer} · {q.guess ? `Dijo: ${q.guess}` : "Aún no responde"}
              </p>
            </div>
            {q.guess && q.correct === null && (
              <>
                <Button size="sm" disabled={busy} onClick={() => judge(q, true)}>
                  <Check className="size-4" /> Acertó
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => judge(q, false)}>
                  <X className="size-4" /> No
                </Button>
              </>
            )}
            {q.correct !== null && (
              <span className="text-xs text-primary">{q.correct ? "Acertó" : "No acertó"}</span>
            )}
            <Button
              size="icon"
              variant="ghost"
              aria-label="Borrar"
              disabled={busy}
              onClick={() => remove(q.id)}
            >
              <Trash2 className="size-4" />
            </Button>
          </article>
        ))}
      </section>
    </div>
  );
}
