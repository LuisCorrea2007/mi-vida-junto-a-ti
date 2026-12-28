import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Heart, Plus, Search, Star } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useCouple } from "@/hooks/use-couple";
import { useRealtime } from "@/hooks/use-realtime";
import { useProfiles } from "@/hooks/use-profiles";
import { ScheduledNotes } from "@/components/scheduled-notes";
import { filterNotes, type NotesFilters } from "@/lib/memory-edit";
import { notifySaved } from "@/lib/notify";
import { NOTE_CATEGORIES, labelFor } from "@/lib/content";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/notas/")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Notas — Nuestro Espacio" },
      {
        name: "description",
        content: "Cartas, agradecimientos y recuerdos escritos entre los dos.",
      },
      { property: "og:title", content: "Notas — Nuestro Espacio" },
      { property: "og:description", content: "Notas compartidas de la pareja." },
    ],
  }),
  component: NotesPage,
});

function NotesPage() {
  const [tab,setTab]=useState<"shared"|"scheduled">("shared");
  return <div className="space-y-4 min-w-0">
    <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2" aria-label="Tipos de nota">
      <Button variant={tab==="shared"?"default":"outline"} aria-pressed={tab==="shared"} className="h-auto min-h-10 whitespace-normal break-words" onClick={()=>setTab("shared")}>Compartidas</Button>
      <Button variant={tab==="scheduled"?"default":"outline"} aria-pressed={tab==="scheduled"} className="h-auto min-h-10 whitespace-normal break-words" onClick={()=>setTab("scheduled")}>Para una fecha</Button>
    </div>
    {tab==="shared"?<SharedNotesPage/>:<ScheduledNotes/>}
  </div>;
}

function SharedNotesPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data: profiles } = useProfiles();
  useRealtime("notes", "note_attachments", "note_replies", "note_reactions", "couple_members");
  const membership = useCouple(user?.id, true);
  const partnerId = membership.isSuccess ? membership.data.partnerId : null;
  const ready =
    !!user &&
    membership.isSuccess &&
    membership.isFetchedAfterMount &&
    membership.fetchStatus === "idle";
  const [search, setSearch] = useState("");
  const [author, setAuthor] = useState<NotesFilters["author"]>("todos");
  const [category, setCategory] = useState("todas");
  const [archived, setArchived] = useState(false);
  const [onlyFav, setOnlyFav] = useState(false);
  const [order, setOrder] = useState<"recientes" | "antiguas">("recientes");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: "", content: "", category: "amor", scheduled: "" });

  const {
    data: notes,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["notes", { archived, userId: user?.id, partnerId }],
    enabled: ready,
    refetchOnMount: "always",
    queryFn: async ({ signal }) => {
      if (!user) return [];
      const { data, error } = await supabase
        .from("notes")
        .select("id, title, content, category, is_favorite, created_at, user_id, scheduled_date")
        .eq("is_archived", archived)
        .in("user_id", partnerId ? [user.id, partnerId] : [user.id])
        .order("created_at", { ascending: false })
        .abortSignal(signal);
      if (error) throw error;
      return data ?? [];
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      if (!user || !ready) throw new Error("Verifica tu sesión y espacio primero");
      if (!form.title.trim()) throw new Error("Ponle un título");
      const { error } = await supabase
        .from("notes")
        .insert({
          user_id: user.id,
          title: form.title.trim().slice(0, 140),
          content: form.content.slice(0, 8000),
          category: form.category,
          scheduled_date: form.scheduled || null,
        })
        .select("id")
        .single();
      if (error) throw error;
      // Recheck current membership after the durable save, never infer the
      // recipient from the separately cached profiles list. The notice contains
      // no title, body or note ID; a failed/missing check skips the optional notice.
      if (partnerId) {
        try {
          const { data: members, error: memberError } = await supabase
            .from("couple_members")
            .select("couple_id, user_id");
          const mine = members?.find((m) => m.user_id === user.id);
          const stillPartner = members?.some(
            (m) => m.user_id === partnerId && m.couple_id === mine?.couple_id,
          );
          if (!memberError && mine && stillPartner) {
            const { data: session } = await supabase.auth.getSession();
            if (session.session?.user.id === user.id)
              await notifySaved({
                toUserId: partnerId,
                type: "nota",
                title: "Tienes una nota nueva",
                message: "Abre Nuestro Espacio para verla.",
                link: "/notas",
              });
          }
        } catch {
          toast.warning("Nota guardada; no se pudo verificar el aviso.");
        }
      }
    },
    onSuccess: () => {
      toast.success("Nota guardada");
      setForm({ title: "", content: "", category: "amor", scheduled: "" });
      setOpen(false);
      qc.invalidateQueries({ queryKey: ["notes"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleFav = useMutation({
    mutationFn: async ({ id, fav }: { id: string; fav: boolean }) => {
      if (!user || !ready) throw new Error("Verifica tu sesión y espacio primero");
      const { data, error } = await supabase
        .from("notes")
        .update({ is_favorite: fav })
        .eq("id", id)
        .eq("user_id", user.id)
        .eq("is_favorite", !fav)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        void qc.invalidateQueries({ queryKey: ["notes"] });
        throw new Error("La nota cambió o ya no está disponible");
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notes"] }),
    onError: (error: Error) => toast.error(error.message),
  });

  const toggleArchive = useMutation({
    mutationFn: async ({ id, value }: { id: string; value: boolean }) => {
      if (!user || !ready) throw new Error("Verifica tu sesión y espacio primero");
      const { data, error } = await supabase
        .from("notes")
        .update({ is_archived: value })
        .eq("id", id)
        .eq("user_id", user.id)
        .eq("is_archived", !value)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        void qc.invalidateQueries({ queryKey: ["notes"] });
        throw new Error("La nota cambió o ya no está disponible");
      }
    },
    onSuccess: (_d, v) => {
      toast.success(v.value ? "Nota archivada" : "Nota restaurada");
      qc.invalidateQueries({ queryKey: ["notes"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const visible = useMemo(
    () =>
      filterNotes(ready && !isError ? (notes ?? []) : [], {
        query: search,
        category,
        favorite: onlyFav,
        author,
        userId: user?.id,
        partnerId,
        order,
      }),
    [notes, search, category, onlyFav, author, user?.id, partnerId, order, ready, isError],
  );
  const filtered = !!search.trim() || category !== "todas" || onlyFav || author !== "todos";

  function clearFilters() {
    setSearch("");
    setCategory("todas");
    setOnlyFav(false);
    setAuthor("todos");
  }

  return (
    <div className="space-y-6">
      <header className="feature-header flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Notas</h1>
          <p className="text-sm text-muted-foreground">
            Lo que se quieren decir, guardado para siempre.
          </p>
        </div>
        <Dialog open={open && ready} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button className="rounded-full" disabled={!ready}>
              <Plus className="mr-1 size-4" /> Nueva nota
            </Button>
          </DialogTrigger>
          <DialogContent presentation="sheet">
            <DialogHeader>
              <DialogTitle className="font-display">Escribir una nota</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="t">Título</Label>
                <Input
                  id="t"
                  maxLength={140}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="c">Contenido</Label>
                <Textarea
                  id="c"
                  rows={6}
                  maxLength={8000}
                  value={form.content}
                  onChange={(e) => setForm({ ...form, content: e.target.value })}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Categoría</Label>
                  <Select
                    value={form.category}
                    onValueChange={(v) => setForm({ ...form, category: v })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {NOTE_CATEGORIES.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="s">Fecha prevista (opcional)</Label>
                  <Input
                    id="s"
                    aria-describedby="s-hint"
                    type="date"
                    value={form.scheduled}
                    onChange={(e) => setForm({ ...form, scheduled: e.target.value })}
                  />
                  <p id="s-hint" className="text-xs text-muted-foreground">Solo organización; no oculta ni envía. Usa Para una fecha si quieres publicar después.</p>
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button
                className="rounded-full"
                onClick={() => create.mutate()}
                disabled={create.isPending}
              >
                Guardar nota
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 basis-full sm:min-w-52 sm:basis-auto sm:flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar en las notas"
            className="pl-9"
          />
        </div>
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas</SelectItem>
            {NOTE_CATEGORIES.map((c) => (
              <SelectItem key={c.value} value={c.value}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={author}
          onValueChange={(value) => setAuthor(value as NotesFilters["author"])}
        >
          <SelectTrigger className="w-full sm:w-40" aria-label="Autor de la nota">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Ambos autores</SelectItem>
            <SelectItem value="mias">Mis notas</SelectItem>
            <SelectItem value="pareja">De mi pareja</SelectItem>
          </SelectContent>
        </Select>
        <Select value={order} onValueChange={(v) => setOrder(v as "recientes" | "antiguas")}>
          <SelectTrigger className="w-full sm:w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="recientes">Más recientes</SelectItem>
            <SelectItem value="antiguas">Más antiguas</SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant={onlyFav ? "default" : "outline"}
          className="rounded-full"
          aria-pressed={onlyFav}
          onClick={() => setOnlyFav((v) => !v)}
        >
          <Star className="mr-1 size-4" /> Favoritas
        </Button>
        <Button
          variant={archived ? "default" : "outline"}
          className="rounded-full"
          aria-pressed={archived}
          onClick={() => setArchived((a) => !a)}
        >
          {archived ? "Viendo archivadas" : "Archivadas"}
        </Button>
        {filtered && (
          <Button variant="ghost" onClick={clearFilters}>
            Limpiar filtros
          </Button>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        {visible.length} {visible.length === 1 ? "nota" : "notas"}
        {archived ? " archivadas" : ""}
      </p>

      {membership.isError || isError ? (
        <div role="alert" className="surface p-5">
          No se pudieron cargar las notas.{" "}
          <Button
            variant="outline"
            onClick={() => {
              void membership.refetch();
              void refetch();
            }}
          >
            Reintentar
          </Button>
        </div>
      ) : isLoading || !ready ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-36 rounded-2xl" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="feature-empty surface flex flex-col items-center gap-3 p-14 text-center">
          <Heart className="size-8 text-primary" />
          <p className="font-display text-xl">
            {filtered
              ? "No encontramos notas con esos filtros"
              : archived
                ? "No hay notas archivadas"
                : "Aquí no hay nada todavía"}
          </p>
          <p className="text-sm text-muted-foreground">
            {filtered
              ? "Prueba otra búsqueda o limpia los filtros."
              : archived
                ? "Las notas que archives aparecerán aquí."
                : "La primera nota siempre es la más bonita."}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {visible.map((n) => (
            <article
              key={n.id}
              className="surface animate-fade-up min-w-0 p-5 transition-shadow hover:shadow-[var(--shadow-lift)]"
            >
              <Link
                to="/notas/$id"
                params={{ id: n.id }}
                className="block min-w-0 break-words rounded-lg focus-visible:ring-2 focus-visible:ring-primary"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-display text-lg font-semibold">{n.title}</h2>
                  {n.is_favorite && <Star className="size-4 shrink-0 fill-primary text-primary" />}
                </div>
                <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{n.content}</p>
                <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="secondary">{labelFor(NOTE_CATEGORIES, n.category)}</Badge>
                  <span>
                    {profiles?.find((p) => p.id === n.user_id)?.name ?? "Alguien"} ·{" "}
                    {new Date(n.created_at).toLocaleDateString("es", {
                      day: "numeric",
                      month: "long",
                    })}
                  </span>
                </div>
              </Link>
              {n.user_id === user?.id && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="rounded-full"
                    disabled={toggleFav.isPending}
                    aria-pressed={n.is_favorite}
                    onClick={() => {
                      toggleFav.mutate({ id: n.id, fav: !n.is_favorite });
                    }}
                  >
                    <Star
                      className={
                        n.is_favorite ? "mr-1 size-4 fill-primary text-primary" : "mr-1 size-4"
                      }
                    />
                    {n.is_favorite ? "Quitar" : "Favorita"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="rounded-full"
                    disabled={toggleArchive.isPending}
                    onClick={() => {
                      toggleArchive.mutate({ id: n.id, value: !archived });
                    }}
                  >
                    <Archive className="mr-1 size-4" />
                    {archived ? "Restaurar" : "Archivar"}
                  </Button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
