import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookHeart,
  ChevronLeft,
  Clock3,
  Heart,
  LockKeyhole,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { notifyPartner } from "@/lib/notify";
import { useCouple } from "@/hooks/use-couple";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/libros")({
  head: () => ({
    meta: [
      { title: "Libros dedicados — Nuestro Espacio" },
      {
        name: "description",
        content: "Una biblioteca de historias escritas especialmente para ustedes.",
      },
    ],
  }),
  component: DedicatedBooksPage,
});

type Chapter = { title: string; text: string };
type DedicatedBook = {
  id: string;
  user_id: string;
  title: string;
  subtitle: string;
  dedication: string;
  author: string;
  cover_color: string;
  chapters: Chapter[];
  unlock_at: string;
  is_test: boolean;
  created_at: string;
};

const COVER_COLORS = {
  rose: "from-rose-950 via-rose-700 to-rose-300",
  burgundy: "from-stone-950 via-red-950 to-red-700",
  violet: "from-violet-950 via-fuchsia-800 to-pink-300",
  gold: "from-amber-950 via-amber-700 to-yellow-200",
} as const;

const TEST_UNLOCK_KEY = "dedicated-test-book-unlock";
const FOUR_DAYS_MS = 4 * 24 * 60 * 60 * 1000;

function getTestUnlock() {
  if (typeof window === "undefined") return new Date(Date.now() + FOUR_DAYS_MS).toISOString();
  const stored = localStorage.getItem(TEST_UNLOCK_KEY);
  if (stored) return stored;
  const unlock = new Date(Date.now() + FOUR_DAYS_MS).toISOString();
  localStorage.setItem(TEST_UNLOCK_KEY, unlock);
  return unlock;
}

const TEST_BOOK: DedicatedBook = {
  id: "test-book",
  user_id: "test",
  title: "Las pequeñas razones",
  subtitle: "Un libro dedicado para ti",
  dedication:
    "Esta historia comienza con una sonrisa, sigue con recuerdos compartidos y termina donde tú estás.",
  author: "Con todo mi amor",
  cover_color: "rose",
  is_test: true,
  created_at: new Date().toISOString(),
  unlock_at: getTestUnlock(),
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

function countdown(unlockAt: string) {
  const remaining = Math.max(0, new Date(unlockAt).getTime() - Date.now());
  const days = Math.floor(remaining / 86_400_000);
  const hours = Math.floor((remaining % 86_400_000) / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  return { remaining, days, hours, minutes };
}

function BookCard({
  book,
  mine,
  onRead,
  onDelete,
}: {
  book: DedicatedBook;
  mine: boolean;
  onRead: () => void;
  onDelete: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const update = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    const timer = window.setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const locked = mine ? false : new Date(book.unlock_at).getTime() > now;
  const time = countdown(book.unlock_at);
  const gradient = COVER_COLORS[book.cover_color as keyof typeof COVER_COLORS] ?? COVER_COLORS.rose;

  return (
    <article id={book.id} className="library-book surface group p-4">
      <button
        type="button"
        onClick={locked ? undefined : onRead}
        disabled={locked}
        aria-label={
          locked
            ? `${book.title}: se abre en ${time.days} días, ${time.hours} horas`
            : `Leer ${book.title}`
        }
        className="w-full text-left disabled:cursor-not-allowed"
      >
        <div
          className={cn(
            "relative mx-auto aspect-[3/4] w-full max-w-[280px] overflow-hidden rounded-r-2xl rounded-l-md border border-white/30 bg-gradient-to-br p-5 text-white shadow-[14px_16px_35px_-18px_rgba(76,5,25,.8)] transition duration-300 group-hover:-translate-y-1 group-hover:shadow-[18px_22px_42px_-18px_rgba(76,5,25,.75)]",
            gradient,
          )}
        >
          <div className="absolute inset-y-0 left-0 w-4 bg-black/20 shadow-[inset_-5px_0_8px_-6px_rgba(0,0,0,.8)]" />
          <div className="absolute inset-0 bg-black/15" />
          <div className="absolute inset-3 rounded-r-xl rounded-l-sm border border-white/30" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_80%_12%,rgba(255,255,255,.32),transparent_38%)]" />
          <div className="relative z-10 flex h-full flex-col items-center px-3 py-5 text-center">
            <div className="flex items-center gap-2 text-[9px] font-medium uppercase tracking-[0.3em] text-white/80">
              <Sparkles className="size-3" /> Una historia para ti
            </div>
            <div className="mt-7 flex size-12 items-center justify-center rounded-full border border-white/35 bg-white/10">
              <Heart className="size-5 fill-white/20" />
            </div>
            <h2 className="mt-5 max-w-full break-words font-display text-2xl font-semibold leading-tight drop-shadow-sm">
              {book.title}
            </h2>
            <p className="mt-2 line-clamp-2 text-xs tracking-wide text-white/85">
              {book.subtitle || "Un libro dedicado"}
            </p>
            <div className="mt-auto w-full">
              <div className="mx-auto mb-3 h-px w-12 bg-white/50" />
              <p className="text-[10px] uppercase tracking-[0.22em] text-white/75">
                Escrito con amor
              </p>
              <p className="mt-1 text-xs text-white/90">{book.author || "Con todo mi amor"}</p>
            </div>
          </div>
          {locked && (
            <div className="absolute inset-x-3 bottom-3 rounded-xl border border-white/25 bg-black/30 px-3 py-3 text-center shadow-lg backdrop-blur-sm">
              <div className="flex items-center justify-center gap-2">
                <LockKeyhole className="size-4" />
                <span className="text-xs font-medium">Se abre en</span>
              </div>
              <p className="mt-1 font-display text-lg font-semibold tabular-nums">
                {time.days}d {time.hours}h {time.minutes}m
              </p>
            </div>
          )}
        </div>
      </button>
      <div className="mt-4 flex items-center justify-between gap-3">
        <div>
          <p className="font-display text-lg font-semibold">{book.title}</p>
          <p className="text-xs text-muted-foreground">
            {book.is_test ? "Libro de prueba" : mine ? "Creado por ti" : "Dedicado para ti"}
            {" · "}
            {locked ? "Lectura bloqueada" : `${book.chapters.length} capítulos`}
          </p>
        </div>
        {mine && !book.is_test ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Eliminar libro"
            onClick={onDelete}
          >
            <Trash2 className="size-4" />
          </Button>
        ) : (
          <BookHeart className="size-5 shrink-0 text-primary" />
        )}
      </div>
    </article>
  );
}

function DedicatedBooksPage() {
  const { user } = useAuth();
  const { data: couple } = useCouple(user?.id);
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [reading, setReading] = useState<DedicatedBook | null>(null);
  const [chapter, setChapter] = useState(0);
  const [pendingDelete, setPendingDelete] = useState<DedicatedBook | null>(null);
  const [opening, setOpening] = useState(false);

  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [dedication, setDedication] = useState("");
  const [author, setAuthor] = useState("");
  const [coverColor, setCoverColor] = useState("rose");
  const [chapters, setChapters] = useState<Chapter[]>([{ title: "", text: "" }]);

  const {
    data: savedBooks = [],
    isLoading: booksLoading,
    error: booksError,
    refetch,
  } = useQuery({
    queryKey: ["dedicated-books"],
    // Do not subscribe to book rows containing private dedication text. Refresh
    // visible metadata instead; the server authorizes dedication on reader open.
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("dedicated_books")
        .select(
          "id, user_id, title, subtitle, author, cover_color, unlock_at, is_test, created_at",
        )
        .order("created_at", { ascending: false });
      if (error) throw error;
      const books = (data ?? []) as Omit<DedicatedBook, "chapters" | "dedication">[];
      if (!books.length) return [];
      const { data: chapterRows, error: chapterError } = await supabase
        .from("dedicated_book_chapters")
        .select("book_id, position, title, text")
        .in(
          "book_id",
          books.map((book) => book.id),
        )
        .order("position");
      if (chapterError) throw chapterError;
      return books.map((book) => ({
        ...book,
        dedication: "",
        chapters: (chapterRows ?? [])
          .filter((chapter) => chapter.book_id === book.id)
          .sort((a, b) => a.position - b.position)
          .map((chapter) => ({ title: chapter.title, text: chapter.text })),
      })) as DedicatedBook[];
    },
  });

  const books = useMemo(() => [TEST_BOOK, ...savedBooks], [savedBooks]);

  const createBook = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Inicia sesión");
      const cleanChapters = chapters
        .map((item) => ({ title: item.title.trim(), text: item.text.trim() }))
        .filter((item) => item.title || item.text);
      if (!title.trim()) throw new Error("Escribe el título del libro");
      if (!cleanChapters.length) throw new Error("Añade al menos un capítulo");
      if (cleanChapters.some((item) => !item.title || !item.text)) {
        throw new Error("Completa el título y el texto de cada capítulo");
      }
      if (cleanChapters.length > 30) throw new Error("Cada libro puede tener hasta 30 capítulos");
      const unlock = new Date(Date.now() + FOUR_DAYS_MS).toISOString();
      const { data: inserted, error } = await supabase
        .from("dedicated_books")
        .insert({
          user_id: user.id,
          title: title.trim(),
          subtitle: subtitle.trim(),
          dedication: dedication.trim(),
          author: author.trim(),
          cover_color: coverColor,
          unlock_at: unlock,
        })
        .select("id")
        .single();
      if (error) throw error;
      const { error: chapterError } = await supabase.from("dedicated_book_chapters").insert(
        cleanChapters.map((chapter, position) => ({
          book_id: inserted.id,
          position,
          title: chapter.title,
          text: chapter.text,
        })),
      );
      if (chapterError) {
        const { data: rollbackData, error: rollbackError } = await supabase
          .from("dedicated_books")
          .delete()
          .eq("id", inserted.id)
          .eq("user_id", user.id)
          .select("id")
          .maybeSingle();
        if (rollbackError || !rollbackData) {
          throw new Error(
            `No se guardaron los capítulos y no se pudo retirar el libro vacío: ${rollbackError?.message ?? "no confirmado"}`,
          );
        }
        throw chapterError;
      }
      return { title: title.trim(), partnerId: couple?.partnerId };
    },
    onSuccess: ({ title: savedTitle, partnerId }) => {
      setCreateOpen(false);
      setTitle("");
      setSubtitle("");
      setDedication("");
      setAuthor("");
      setCoverColor("rose");
      setChapters([{ title: "", text: "" }]);
      void qc.invalidateQueries({ queryKey: ["dedicated-books"] });
      toast.success("Tu libro fue dedicado");
      if (partnerId) {
        void notifyPartner({
          toUserId: partnerId,
          type: "libro",
          title: "Te dedicaron un libro",
          message: savedTitle,
          link: "/libros",
        }).catch((error: unknown) => {
          toast.error(
            `El libro se guardó, pero no se pudo enviar el aviso: ${error instanceof Error ? error.message : "error desconocido"}`,
          );
        });
      }
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar el libro");
      void qc.invalidateQueries({ queryKey: ["dedicated-books"] });
    },
  });

  const deleteBook = useMutation({
    mutationFn: async (book: DedicatedBook) => {
      if (!user || book.user_id !== user.id || book.is_test)
        throw Error("No puedes eliminar este libro");
      const { data, error } = await supabase
        .from("dedicated_books")
        .delete()
        .eq("id", book.id)
        .eq("user_id", user.id)
        .select("id")
        .maybeSingle();
      if (error || !data) throw Error("No se pudo eliminar el libro");
    },
    onSuccess: async () => {
      setPendingDelete(null);
      await qc.invalidateQueries({ queryKey: ["dedicated-books"] });
      toast.success("Libro eliminado");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "No se pudo eliminar"),
  });

  async function openBook(book: DedicatedBook) {
    if (opening) return;
    setOpening(true);
    try {
      if (book.is_test) {
        setChapter(0);
        setReading(book);
        return;
      }
      // Re-read chapter access after unlock rather than displaying stale empty
      // content cached when the recipient was not yet allowed to read it.
      const { data, error } = await supabase
        .from("dedicated_book_chapters")
        .select("position,title,text")
        .eq("book_id", book.id)
        .order("position");
      if (error) throw error;
      if (!data?.length) {
        toast.info("Todavía no hay capítulos disponibles para leer");
        return;
      }
      const { data: privateDedication, error: dedicationError } = await supabase.rpc(
        "ne_read_book_dedication_v1", { p_book_id: book.id },
      );
      if (dedicationError) throw dedicationError;
      if (privateDedication === null) {
        toast.info("El libro todavía no está disponible para leer");
        return;
      }
      setChapter(0);
      setReading({ ...book, dedication: privateDedication, chapters: data.map((c) => ({ title: c.title, text: c.text })) });
    } catch {
      toast.error("No se pudo abrir el libro. Inténtalo nuevamente.");
    } finally {
      setOpening(false);
    }
  }

  return (
    <div className="space-y-6">
      <header className="feature-header flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-primary">Nuestra biblioteca</p>
          <h1 className="mt-1 font-display text-3xl font-semibold">Libros dedicados</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Palabras largas para los sentimientos que merecen quedarse.
          </p>
        </div>
        <Dialog
          open={createOpen}
          onOpenChange={(v) => {
            if (!createBook.isPending) setCreateOpen(v);
          }}
        >
          <DialogTrigger asChild>
            <Button className="rounded-full">
              <Plus className="mr-2 size-4" /> Crear libro
            </Button>
          </DialogTrigger>
          <DialogContent presentation="sheet" className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Crear un libro dedicado</DialogTitle>
            </DialogHeader>
            <form
              className="max-h-[75vh] space-y-4 overflow-y-auto pr-1"
              onSubmit={(event) => {
                event.preventDefault();
                if (!createBook.isPending) createBook.mutate();
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  maxLength={120}
                  aria-label="Título del libro"
                  placeholder="Título del libro"
                />
                <Input
                  value={subtitle}
                  onChange={(event) => setSubtitle(event.target.value)}
                  maxLength={160}
                  aria-label="Subtítulo"
                  placeholder="Subtítulo"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  value={author}
                  onChange={(event) => setAuthor(event.target.value)}
                  maxLength={80}
                  placeholder="Firma: Con todo mi amor"
                />
                <div className="flex items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3 py-2 text-sm text-muted-foreground">
                  <Clock3 className="size-4 shrink-0 text-primary" />
                  <span>Se podrá leer dentro de 4 días.</span>
                </div>
              </div>
              <Textarea
                value={dedication}
                onChange={(event) => setDedication(event.target.value)}
                maxLength={500}
                rows={3}
                placeholder="Dedicatoria de apertura"
              />
              <div className="space-y-2">
                <p className="text-sm font-medium">Color de portada</p>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(COVER_COLORS).map(([color, gradient]) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setCoverColor(color)}
                      className={cn(
                        "size-9 rounded-full bg-gradient-to-br ring-offset-2 ring-offset-background",
                        gradient,
                        coverColor === color && "ring-2 ring-primary",
                      )}
                      aria-label={`Portada ${color}`}
                      aria-pressed={coverColor === color}
                    />
                  ))}
                </div>
              </div>
              <div className="space-y-3">
                {chapters.map((item, index) => (
                  <div key={index} className="rounded-2xl border border-border p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <p className="text-xs uppercase tracking-[0.18em] text-primary">
                        Capítulo {index + 1}
                      </p>
                      {chapters.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() =>
                            setChapters((value) => value.filter((_, i) => i !== index))
                          }
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      )}
                    </div>
                    <Input
                      value={item.title}
                      onChange={(event) =>
                        setChapters((value) =>
                          value.map((chapter, i) =>
                            i === index ? { ...chapter, title: event.target.value } : chapter,
                          ),
                        )
                      }
                      maxLength={160}
                      aria-label={`Título del capítulo ${index + 1}`}
                      placeholder="Título del capítulo"
                    />
                    <Textarea
                      className="mt-2"
                      value={item.text}
                      onChange={(event) =>
                        setChapters((value) =>
                          value.map((chapter, i) =>
                            i === index ? { ...chapter, text: event.target.value } : chapter,
                          ),
                        )
                      }
                      maxLength={12000}
                      rows={5}
                      aria-label={`Texto del capítulo ${index + 1}`}
                      placeholder="Escribe aquí el capítulo…"
                    />
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full"
                  disabled={chapters.length >= 30 || createBook.isPending}
                  onClick={() => setChapters((value) => [...value, { title: "", text: "" }])}
                >
                  <Plus className="mr-2 size-4" /> Añadir capítulo
                </Button>
              </div>
              <Button
                type="submit"
                className="w-full rounded-full"
                disabled={
                  createBook.isPending ||
                  !title.trim() ||
                  !chapters.some((c) => c.title.trim() && c.text.trim())
                }
              >
                {createBook.isPending ? "Guardando…" : "Guardar y dedicar libro"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </header>

      <section className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {booksError && (
          <div role="alert" className="surface space-y-3 p-5 sm:col-span-2 lg:col-span-3">
            <p className="font-medium">No pudimos cargar los libros guardados.</p>
            <p className="text-sm text-muted-foreground">
              {booksError instanceof Error
                ? booksError.message
                : "Comprueba tu conexión e inténtalo otra vez."}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
              Reintentar
            </Button>
          </div>
        )}
        {booksLoading &&
          [0, 1].map((item) => (
            <div key={item} className="surface aspect-[3/4] animate-pulse bg-muted/50 p-4" />
          ))}
        {books.map((book) => (
          <BookCard
            key={book.id}
            book={book}
            mine={book.user_id === user?.id}
            onRead={() => openBook(book)}
            onDelete={() => setPendingDelete(book)}
          />
        ))}
      </section>

      <Dialog
        open={!!pendingDelete}
        onOpenChange={(v) => {
          if (!v && !deleteBook.isPending) setPendingDelete(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Eliminar este libro?</DialogTitle>
            <DialogDescription>
              Se eliminarán sus capítulos y no podrás deshacerlo.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={deleteBook.isPending}
              onClick={() => setPendingDelete(null)}
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={deleteBook.isPending}
              onClick={() => pendingDelete && deleteBook.mutate(pendingDelete)}
            >
              Eliminar libro
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {reading && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) setReading(null);
          }}
        >
          <DialogContent className="lumen-book-reader max-w-2xl p-6 sm:p-10">
            <DialogTitle className="sr-only">{reading.title}</DialogTitle>
            {chapter === 0 && (
              <header className="mb-8 border-b border-border pb-8 text-center">
                <Heart className="mx-auto size-7 fill-primary/15 text-primary" />
                <p className="mt-5 text-xs uppercase tracking-[0.25em] text-primary">
                  {reading.subtitle || "Un libro dedicado"}
                </p>
                <h2 className="mt-3 font-display text-4xl font-semibold">{reading.title}</h2>
                {reading.dedication && (
                  <p className="mt-3 text-sm italic text-muted-foreground">{reading.dedication}</p>
                )}
                <p className="mt-6 text-xs text-muted-foreground">
                  {reading.author || "Con todo mi amor"}
                </p>
              </header>
            )}
            <div key={chapter} className="flow-reveal mx-auto max-w-xl">
              <progress
                className="flow-progress mb-3"
                aria-label="Progreso de lectura"
                value={chapter + 1}
                max={reading.chapters.length}
              />
              <p className="text-xs text-primary">
                Capítulo {chapter + 1} de {reading.chapters.length}
              </p>
              <h3 className="mt-2 font-display text-2xl font-semibold">
                {reading.chapters[chapter]?.title}
              </h3>
              <p className="mt-5 whitespace-pre-wrap font-serif text-lg leading-8 text-foreground/90">
                {reading.chapters[chapter]?.text}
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
              {chapter < reading.chapters.length - 1 ? (
                <Button className="rounded-full" onClick={() => setChapter((value) => value + 1)}>
                  Siguiente
                </Button>
              ) : (
                <Button className="rounded-full" onClick={() => setReading(null)}>
                  <Heart className="size-4" /> Terminar
                </Button>
              )}
            </footer>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
