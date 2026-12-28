import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Glyph } from "@/components/glyph";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  Images,
  CalendarDays,
  MessageCircle,
  Pause,
  Play,
  Search,
  Share2,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useNearViewport } from "@/hooks/use-near-viewport";
import { useRealtime } from "@/hooks/use-realtime";
import { useProfiles } from "@/hooks/use-profiles";
import { notifyPartner } from "@/lib/notify";
import { uploadMedia, useSignedUrl } from "@/lib/media";
import { groupMonths, memoryDateKey, monthLabel, photoDate } from "@/lib/memory-tools";
import { localDateKey } from "@/lib/flow";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { REACTIONS } from "@/lib/content";
import { photoIndex, notifyAfterSave } from "@/lib/flow";
import * as DialogPrimitive from "@radix-ui/react-dialog";

export const Route = createFileRoute("/_authenticated/galeria")({
  validateSearch: (search: Record<string, unknown>): { foto?: string } =>
    typeof search["foto"] === "string" ? { foto: search["foto"] } : {},
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Galería — Nuestro Espacio" },
      { name: "description", content: "Fotos y recuerdos de la pareja organizados en álbumes." },
      { property: "og:title", content: "Galería — Nuestro Espacio" },
      { property: "og:description", content: "Álbumes y fotos compartidas." },
    ],
  }),
  component: GalleryPage,
});

type Photo = {
  id: string;
  file_path: string;
  caption: string | null;
  is_favorite: boolean;
  album_id: string | null;
  user_id: string;
  created_at: string;
  taken_at: string | null;
};

function Tile({ photo, onOpen }: { photo: Photo; onOpen: () => void }) {
  const { ref, near } = useNearViewport<HTMLButtonElement>();
  const { data: url } = useSignedUrl(near ? photo.file_path : null);
  return (
    <button
      ref={ref}
      onClick={onOpen}
      aria-label={photo.caption ? `Abrir foto: ${photo.caption}` : "Abrir recuerdo compartido"}
      className="memory-tile memory-tile-stable group relative mb-3 block w-full overflow-hidden rounded-xl bg-muted"
    >
      {url ? (
        <img
          src={url}
          alt={photo.caption ?? "Recuerdo compartido"}
          loading="lazy"
          decoding="async"
          className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.025]"
        />
      ) : (
        <div aria-hidden="true" className="size-full rounded-xl bg-primary/10" />
      )}
      {url && photo.caption && (
        <span aria-hidden="true" className="photo-caption">
          {photo.caption}
        </span>
      )}
      {photo.is_favorite && (
        <Star className="absolute right-2 top-2 size-4 fill-primary text-primary drop-shadow" />
      )}
    </button>
  );
}

function PhotoPanel({ photo, userId }: { photo: Photo; userId: string }) {
  const qc = useQueryClient();
  const { data: profiles } = useProfiles();
  useRealtime("photo_comments", "photo_reactions");
  const [text, setText] = useState("");
  const nameOf = (uid: string) => profiles?.find((p) => p.id === uid)?.name ?? "Alguien";

  const { data: comments } = useQuery({
    queryKey: ["photo-comments", photo.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("photo_comments")
        .select("id, content, user_id, created_at")
        .eq("photo_id", photo.id)
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: reactions } = useQuery({
    queryKey: ["photo-reactions", photo.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("photo_reactions")
        .select("id, reaction_type, user_id")
        .eq("photo_id", photo.id);
      if (error) throw error;
      return data ?? [];
    },
  });

  const addComment = useMutation({
    mutationFn: async () => {
      const content = text.trim().slice(0, 1000);
      if (!content) throw new Error("Escribe algo primero");
      const { error } = await supabase
        .from("photo_comments")
        .insert({ photo_id: photo.id, user_id: userId, content });
      if (error) throw error;
      const other = profiles?.find((p) => p.id !== userId);
      if (other) {
        await notifyAfterSave(
          () =>
            notifyPartner({
              toUserId: other.id,
              type: "comentario_foto",
              title: "Comentaron una foto",
              message: content.slice(0, 140),
              link: `/galeria?foto=${photo.id}`,
            }),
          () => toast.warning("Guardado, pero no se pudo enviar el aviso"),
        );
      }
    },
    onSuccess: () => {
      setText("");
      qc.invalidateQueries({ queryKey: ["photo-comments", photo.id] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleReaction = useMutation({
    mutationFn: async (type: string) => {
      const mine = reactions?.find((r) => r.user_id === userId && r.reaction_type === type);
      if (mine) {
        const { error } = await supabase.from("photo_reactions").delete().eq("id", mine.id);
        if (error) throw error;
        return;
      }
      const { error } = await supabase
        .from("photo_reactions")
        .insert({ photo_id: photo.id, user_id: userId, reaction_type: type });
      if (error) throw error;
      const other = profiles?.find((p) => p.id !== userId);
      const emoji = REACTIONS.find((r) => r.type === type)?.emoji ?? "";
      if (other && photo.user_id === other.id) {
        await notifyAfterSave(
          () =>
            notifyPartner({
              toUserId: other.id,
              type: "reaccion_foto",
              title: `Reaccionaron ${emoji} a tu foto`,
              message: photo.caption,
              link: `/galeria?foto=${photo.id}`,
            }),
          () => toast.warning("Guardado, pero no se pudo enviar el aviso"),
        );
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["photo-reactions", photo.id] }),
    onError: () => toast.error("No se pudo guardar la reacción"),
  });

  return (
    <div className="flex h-full flex-col gap-4 text-left">
      <div className="flex flex-wrap gap-2">
        {REACTIONS.map((r) => {
          const count = reactions?.filter((x) => x.reaction_type === r.type).length ?? 0;
          const mine = reactions?.some((x) => x.reaction_type === r.type && x.user_id === userId);
          return (
            <button
              key={r.type}
              onClick={() => toggleReaction.mutate(r.type)}
              aria-label={r.label}
              aria-pressed={!!mine}
              disabled={toggleReaction.isPending}
              className={`rounded-full border px-3 py-1 text-sm transition-transform hover:scale-105 ${
                mine ? "border-primary bg-primary/15" : "border-border"
              }`}
            >
              <Glyph name={r.emoji} /> {count > 0 && count}
            </button>
          );
        })}
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
        {comments?.length ? (
          comments.map((c) => (
            <div key={c.id} className="rounded-xl bg-muted/60 p-3">
              <p className="text-[11px] text-muted-foreground">
                {nameOf(c.user_id)} ·{" "}
                {new Date(c.created_at).toLocaleString("es", {
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm">{c.content}</p>
            </div>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">Sé la primera persona en comentar.</p>
        )}
      </div>

      <div className="flex gap-2">
        <Input
          value={text}
          maxLength={1000}
          placeholder="Escribe un comentario…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (text.trim() && !addComment.isPending) addComment.mutate();
            }
          }}
        />
        <Button
          size="icon"
          className="shrink-0 rounded-full"
          aria-label="Enviar comentario"
          onClick={() => addComment.mutate()}
          disabled={addComment.isPending || !text.trim()}
        >
          <MessageCircle className="size-4" />
        </Button>
      </div>
    </div>
  );
}

function Lightbox({
  photos,
  index,
  userId,
  albums,
  onClose,
  onMove,
  onFavorite,
  onDelete,
  onSaveCaption,
  onSaveDate,
  onMoveAlbum,
  canDelete,
  busy,
}: {
  photos: Photo[];
  index: number;
  userId: string;
  albums: { id: string; name: string }[];
  onClose: () => void;
  onMove: (delta: number) => void;
  onFavorite: () => void;
  onDelete: () => Promise<boolean>;
  onSaveCaption: (text: string) => Promise<boolean>;
  onSaveDate: (date: string | null) => Promise<boolean>;
  onMoveAlbum: (albumId: string | null) => void;
  canDelete: boolean;
  busy: boolean;
}) {
  const photo = photos[index]!;
  const { data: url } = useSignedUrl(photo.file_path);
  const [showPanel, setShowPanel] = useState(true);
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(photo.caption ?? "");
  const [captureDate, setCaptureDate] = useState(photo.taken_at ? (photoDate(photo) ?? "") : "");
  const [slideshow, setSlideshow] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setCaption(photo.caption ?? "");
    setEditing(false);
  }, [photo.id, photo.caption]);
  useEffect(() => {
    setCaptureDate(photo.taken_at ? (photoDate(photo) ?? "") : "");
  }, [photo.id, photo.taken_at]);

  useEffect(() => {
    if (!slideshow) return;
    const id = setInterval(() => onMove(1), 4000);
    return () => clearInterval(id);
  }, [slideshow, onMove]);

  async function download() {
    if (!url) return;
    try {
      const blob = await (await fetch(url)).blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = photo.file_path.split("/").pop() || "foto";
      a.click();
      URL.revokeObjectURL(href);
    } catch {
      window.open(url, "_blank");
    }
  }

  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background/95" />
        <DialogPrimitive.Content
          className="flow-lightbox fixed inset-0 z-50 flex h-[100dvh] min-w-0 flex-col overflow-hidden bg-background/95 md:flex-row"
          onKeyDown={(e) => {
            if (confirmDelete || busy) return;
            if (
              e.target instanceof HTMLElement &&
              (e.target.closest(
                "input,textarea,[role=combobox],[role=listbox],[role=option],[role=dialog] [data-confirm-delete]",
              ) ||
                e.target.isContentEditable)
            )
              return;
            if (e.key === "ArrowRight") {
              e.preventDefault();
              onMove(1);
            }
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              onMove(-1);
            }
          }}
        >
          <DialogPrimitive.Title className="sr-only">
            Recuerdo {index + 1} de {photos.length}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Usa las flechas para cambiar de foto y Escape para cerrar.
          </DialogPrimitive.Description>
          <div className="relative flex min-h-0 flex-1 items-center justify-center p-4">
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-3 top-3 z-10 rounded-full bg-background/60"
              onClick={onClose}
              aria-label="Cerrar"
            >
              <X />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="absolute left-2 top-1/2 z-10 -translate-y-1/2 rounded-full bg-background/60"
              onClick={() => onMove(-1)}
              aria-label="Anterior"
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded-full bg-background/60"
              onClick={() => onMove(1)}
              aria-label="Siguiente"
            >
              <ChevronRight />
            </Button>
            {url ? (
              <img
                key={photo.id}
                src={url}
                alt={photo.caption ?? "Recuerdo"}
                className="flow-photo max-h-full max-w-full rounded-xl object-contain"
              />
            ) : (
              <Skeleton className="h-64 w-64 rounded-xl" />
            )}
          </div>

          <aside className="surface mx-3 mb-3 flex max-h-[46dvh] min-w-0 flex-col gap-4 overflow-y-auto rounded-2xl p-4 md:my-4 md:ml-0 md:mr-4 md:max-h-none md:w-80">
            {editing ? (
              <div className="space-y-2">
                <Input
                  value={caption}
                  maxLength={300}
                  placeholder="Escribe un recuerdo para esta foto…"
                  onChange={(e) => setCaption(e.target.value)}
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    className="rounded-full"
                    disabled={busy}
                    onClick={async () => {
                      if (await onSaveCaption(caption.trim())) setEditing(false);
                    }}
                  >
                    Guardar
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="rounded-full"
                    onClick={() => setEditing(false)}
                  >
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : (
              <button
                className="text-left text-sm disabled:cursor-default"
                disabled={!canDelete || busy}
                onClick={() => setEditing(true)}
              >
                {photo.caption || (
                  <span className="text-muted-foreground">Añadir una descripción…</span>
                )}
              </button>
            )}
            <p className="text-[11px] text-muted-foreground">
              {index + 1} de {photos.length} ·{" "}
              {photoDate(photo)?.split("-").reverse().join("/") ?? "Fecha desconocida"}
            </p>
            {canDelete && (
              <div className="space-y-1">
                <Label htmlFor="photo-memory-date">Fecha del recuerdo</Label>
                <Input
                  id="photo-memory-date"
                  type="date"
                  className="w-full min-w-0"
                  value={captureDate}
                  max={localDateKey(new Date())}
                  onChange={(e) => setCaptureDate(e.target.value)}
                  disabled={busy}
                />
                <p className="text-xs text-muted-foreground">
                  Si la dejas vacía se usa la fecha de subida.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    busy || captureDate === (photo.taken_at ? (photoDate(photo) ?? "") : "")
                  }
                  onClick={async () => {
                    setSlideshow(false);
                    await onSaveDate(captureDate || null);
                  }}
                >
                  Guardar fecha
                </Button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                className="rounded-full"
                aria-pressed={photo.is_favorite}
                disabled={busy}
                onClick={onFavorite}
              >
                <Star
                  className={
                    photo.is_favorite ? "mr-1 size-4 fill-primary text-primary" : "mr-1 size-4"
                  }
                />
                Favorita
              </Button>
              <Button variant="secondary" size="sm" className="rounded-full" onClick={download}>
                <Download className="mr-1 size-4" /> Descargar
              </Button>
              <Button
                variant={slideshow ? "default" : "secondary"}
                size="sm"
                className="rounded-full"
                onClick={() => setSlideshow((v) => !v)}
              >
                {slideshow ? <Pause className="mr-1 size-4" /> : <Play className="mr-1 size-4" />}
                {slideshow ? "Pausar" : "Pase de fotos"}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="rounded-full"
                onClick={() => {
                  const text = photo.caption ?? "Mira este recuerdo nuestro";
                  const url = `${window.location.origin}/galeria?foto=${photo.id}`;
                  if (navigator.share)
                    void navigator.share({ title: "Nuestro Espacio", text, url });
                  else {
                    void navigator.clipboard.writeText(url);
                    toast.success("Enlace copiado");
                  }
                }}
              >
                <Share2 className="mr-1 size-4" /> Compartir
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="rounded-full md:hidden"
                onClick={() => setShowPanel((v) => !v)}
              >
                <Heart className="mr-1 size-4" /> {showPanel ? "Ocultar" : "Reacciones"}
              </Button>
              {canDelete && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="rounded-full"
                  disabled={busy}
                  onClick={() => {
                    setSlideshow(false);
                    setConfirmDelete(true);
                  }}
                >
                  <Trash2 className="mr-1 size-4" /> Eliminar
                </Button>
              )}
            </div>
            <Select
              value={photo.album_id ?? "ninguno"}
              disabled={!canDelete || busy}
              onValueChange={(v) => onMoveAlbum(v === "ninguno" ? null : v)}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Álbum" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ninguno">Sin álbum</SelectItem>
                {albums.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className={`${showPanel ? "flex" : "hidden"} min-h-0 flex-1 md:flex`}>
              <PhotoPanel key={photo.id} photo={photo} userId={userId} />
            </div>
          </aside>
          <Dialog
            open={confirmDelete}
            onOpenChange={(value) => {
              if (!busy) setConfirmDelete(value);
            }}
          >
            <DialogContent data-confirm-delete="true">
              <DialogHeader>
                <DialogTitle>¿Eliminar este recuerdo?</DialogTitle>
                <DialogDescription>
                  La foto se eliminará de la galería compartida de ambos. Esta acción no se puede
                  deshacer.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button
                  variant="outline"
                  autoFocus
                  disabled={busy}
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancelar
                </Button>
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={async () => {
                    if (await onDelete()) setConfirmDelete(false);
                  }}
                >
                  {busy ? "Eliminando…" : "Eliminar foto"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function GalleryPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  useRealtime("photos", "albums");
  const fileRef = useRef<HTMLInputElement>(null);
  const [album, setAlbum] = useState("todos");
  const [smartMonth, setSmartMonth] = useState("todos");
  const [renderCount, setRenderCount] = useState(100);
  const [optimize, setOptimize] = useState(true);
  const [onlyFav, setOnlyFav] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ done: 0, total: 0 });
  const openedDeepLink = useRef<string | null>(null);
  const lastTile = useRef<HTMLElement | null>(null);
  const [albumOpen, setAlbumOpen] = useState(false);
  const [albumName, setAlbumName] = useState("");
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<"recientes" | "antiguas">("recientes");
  const { foto } = Route.useSearch();

  const { data: albums } = useQuery({
    queryKey: ["albums"],
    queryFn: async () => {
      const { data, error } = await supabase.from("albums").select("id, name").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const {
    data: photos,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["photos", "gallery-v3", user?.id],
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async ({ signal }): Promise<Photo[]> => {
      // Fetch metadata in bounded pages. Signing is still deferred to viewport tiles.
      const result: Photo[] = [];
      const ids = new Set<string>();
      const page = 500;
      for (let start = 0; start < 5000; start += page) {
        const { data, error } = await supabase
          .from("photos")
          .select("id, file_path, caption, is_favorite, album_id, user_id, created_at, taken_at")
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(start, start + page - 1)
          .abortSignal(signal);
        if (error) throw error;
        const rows = data ?? [];
        let added = 0;
        for (const row of rows)
          if (!ids.has(row.id)) {
            ids.add(row.id);
            result.push(row);
            added++;
          }
        if (rows.length < page || !added) break;
      }
      return result;
    },
  });

  // A notification may reference a photo newer than the cached gallery or outside the
  // bounded gallery list. Always verify the exact ID under current RLS.
  const validPhotoId = !!foto && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(foto);
  const direct = useQuery({
    queryKey: ["photos", "direct", user?.id, foto],
    enabled: !!user && validPhotoId,
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
    queryFn: async ({ signal }): Promise<Photo | null> => {
      const { data, error } = await supabase
        .from("photos")
        .select("id, file_path, caption, is_favorite, album_id, user_id, created_at, taken_at")
        .eq("id", foto!)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const allPhotos = useMemo(() => {
    if (!foto || !direct.data || direct.isError) return photos ?? [];
    return [direct.data, ...(photos ?? []).filter((p) => p.id !== direct.data?.id)];
  }, [photos, foto, direct.data, direct.isError]);
  const term = query.trim().toLowerCase();
  const months = useMemo(() => groupMonths(allPhotos), [allPhotos]);
  const visible = useMemo(
    () =>
      allPhotos
        .filter(
          (p) =>
            (album === "todos" || p.album_id === album) &&
            (smartMonth === "todos" || photoDate(p)?.slice(0, 7) === smartMonth) &&
            (!onlyFav || p.is_favorite) &&
            (!term || (p.caption ?? "").toLowerCase().includes(term)),
        )
        .sort((a, b) =>
          order === "antiguas"
            ? (photoDate(a) ?? a.created_at).localeCompare(photoDate(b) ?? b.created_at) ||
              a.created_at.localeCompare(b.created_at)
            : (photoDate(b) ?? b.created_at).localeCompare(photoDate(a) ?? a.created_at) ||
              b.created_at.localeCompare(a.created_at),
        ),
    [allPhotos, album, smartMonth, onlyFav, term, order],
  );
  useEffect(() => setRenderCount(100), [album, smartMonth, onlyFav, term, order]);
  const selectedIndex = photoIndex(visible, lightbox);
  const selectedPhoto = visible[selectedIndex];
  const movePhoto = useCallback(
    (delta: number) => {
      setLightbox((id) => {
        const i = photoIndex(visible, id);
        return visible.length
          ? (visible[(Math.max(i, 0) + delta + visible.length) % visible.length]?.id ?? null)
          : null;
      });
    },
    [visible],
  );
  const closePhoto = useCallback(() => {
    setLightbox(null);
    requestAnimationFrame(() => lastTile.current?.focus());
  }, []);

  // Abre el enlace sólo después de que una lectura nueva del servidor autorice el ID.
  useEffect(() => {
    if (!foto) {
      openedDeepLink.current = null;
      return;
    }
    if (!user || openedDeepLink.current === `${user.id}:${foto}`) return;
    if (validPhotoId && (!direct.isFetchedAfterMount || direct.isFetching)) return;
    openedDeepLink.current = `${user.id}:${foto}`;
    if (!validPhotoId || direct.isError || !direct.data) {
      toast.error("La foto no está disponible o ya no tienes acceso.");
      return;
    }
    setAlbum("todos");
    setSmartMonth("todos");
    setOnlyFav(false);
    setQuery("");
    setLightbox(foto);
  }, [
    foto,
    user,
    validPhotoId,
    direct.isFetchedAfterMount,
    direct.isFetching,
    direct.isError,
    direct.data,
  ]);

  useEffect(() => {
    if (
      foto === lightbox &&
      direct.isFetchedAfterMount &&
      !direct.isFetching &&
      (direct.isError || !direct.data)
    ) {
      setLightbox(null);
    }
  }, [foto, lightbox, direct.isFetchedAfterMount, direct.isFetching, direct.isError, direct.data]);
  async function saveCaption(p: Photo, text: string) {
    if (busy || p.user_id !== user?.id) return false;
    setBusy(true);
    try {
      const { error } = await supabase
        .from("photos")
        .update({ caption: text || null })
        .eq("id", p.id);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["photos"] });
      toast.success("Descripción guardada");
      return true;
    } catch {
      toast.error("No se pudo guardar la descripción");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveDate(p: Photo, date: string | null) {
    if (busy || p.user_id !== user?.id) return false;
    if (date && (!memoryDateKey(date) || date > localDateKey(new Date()))) {
      toast.error("Elige una fecha válida que no sea futura.");
      return false;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase
        .from("photos")
        .update({ taken_at: date })
        .eq("id", p.id)
        .eq("user_id", user.id)
        .select("id")
        .maybeSingle();
      if (error || !data) throw new Error("No se pudo guardar la fecha");
      setSmartMonth("todos");
      await qc.invalidateQueries({ queryKey: ["photos"] });
      toast.success("Fecha del recuerdo guardada");
      return true;
    } catch {
      toast.error("No se pudo guardar la fecha");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function moveToAlbum(p: Photo, albumId: string | null) {
    if (busy || p.user_id !== user?.id) return;
    setBusy(true);
    try {
      const { error } = await supabase.from("photos").update({ album_id: albumId }).eq("id", p.id);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["photos"] });
      toast.success("Foto movida");
    } catch {
      toast.error("No se pudo mover la foto");
    } finally {
      setBusy(false);
    }
  }

  async function handleFiles(files: FileList | null) {
    if (!files?.length || !user || uploading) return;
    if (files.length > 30) {
      toast.error("Sube hasta 30 fotos a la vez.");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    const originalUserId = user.id;
    const selectedAlbum = album === "todos" ? null : album;
    setUploading(true);
    setUploadProgress({ done: 0, total: files.length });
    let ok = 0;
    try {
      const { preparePhoto } = await import("@/lib/memory-browser");
      for (const file of Array.from(files)) {
        try {
          const checkSession = async () => {
            const { data } = await supabase.auth.getSession();
            if (data.session?.user.id !== originalUserId)
              throw new DOMException("La sesión ha cambiado.", "AbortError");
          };
          await checkSession();
          const { blob, ext, width, height } = await preparePhoto(file, optimize);
          await checkSession();
          const path = await uploadMedia("photos", originalUserId, blob, ext);
          await checkSession();
          const { error } = await supabase.from("photos").insert({
            user_id: originalUserId,
            file_path: path,
            album_id: selectedAlbum,
            width,
            height,
            file_size: blob.size,
          });
          if (error) throw error;
          ok++;
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return;
          toast.error(
            `${file.name}: ${error instanceof Error ? error.message : "No se pudo subir la foto"}`,
          );
        } finally {
          setUploadProgress((v) => ({ ...v, done: v.done + 1 }));
        }
      }
    } finally {
      setUploading(false);
    }
    if (fileRef.current) fileRef.current.value = "";
    if (ok) {
      setSmartMonth("todos");
      toast.success(`${ok} ${ok === 1 ? "foto subida" : "fotos subidas"}`);
      qc.invalidateQueries({ queryKey: ["photos"] });
    }
  }

  const createAlbum = useMutation({
    mutationFn: async () => {
      if (!user || !albumName.trim()) throw new Error("Ponle un nombre al álbum");
      const { error } = await supabase
        .from("albums")
        .insert({ user_id: user.id, name: albumName.trim().slice(0, 80) });
      if (error) throw error;
    },
    onSuccess: () => {
      setAlbumName("");
      setAlbumOpen(false);
      qc.invalidateQueries({ queryKey: ["albums"] });
      toast.success("Álbum creado");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  async function toggleFavorite(p: Photo) {
    if (busy) return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from("photos")
        .update({ is_favorite: !p.is_favorite })
        .eq("id", p.id);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["photos"] });
      toast.success(p.is_favorite ? "Foto quitada de favoritas" : "Foto guardada en favoritas");
    } catch {
      toast.error("No se pudo cambiar favorita");
    } finally {
      setBusy(false);
    }
  }

  async function removePhoto(p: Photo): Promise<boolean> {
    if (busy || p.user_id !== user?.id) return false;
    setBusy(true);
    try {
      const { data, error } = await supabase
        .from("photos")
        .delete()
        .eq("id", p.id)
        .eq("user_id", user.id)
        .select("id")
        .maybeSingle();
      if (error || !data) throw new Error("No se pudo eliminar la foto");
      // Record removal is authoritative; surface a storage cleanup failure separately.
      let cleanupFailed = false;
      try {
        const cleanup = await supabase.storage.from("media").remove([p.file_path]);
        cleanupFailed = !!cleanup.error;
      } catch {
        cleanupFailed = true;
      }
      closePhoto();
      await qc.invalidateQueries({ queryKey: ["photos"] });
      if (cleanupFailed)
        toast.warning("Foto retirada de la galería; no se pudo limpiar el archivo.");
      else toast.success("Foto eliminada");
      return true;
    } catch {
      toast.error("No se pudo eliminar la foto");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <header className="feature-header flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Galería</h1>
          <p className="text-sm text-muted-foreground">Cada foto, una historia de las suyas.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="rounded-full" onClick={() => setAlbumOpen(true)}>
            Nuevo álbum
          </Button>
          <Button
            className="rounded-full"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
          >
            <Upload className="mr-1 size-4" /> {uploading ? "Subiendo…" : "Subir fotos"}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
            multiple
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
        </div>
      </header>

      <div className="surface min-w-0 space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
              <CalendarDays className="size-5 text-primary" aria-hidden="true" /> Álbumes
              inteligentes
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Agrupados por fecha del recuerdo. No cambian tus álbumes manuales.
            </p>
          </div>
          <Link
            to="/recuerdos"
            className="flex min-h-11 items-center rounded-full border bg-card/50 px-3 text-sm text-primary"
          >
            Línea de tiempo
          </Link>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={smartMonth === "todos" ? "default" : "outline"}
            size="sm"
            className="min-h-11"
            aria-pressed={smartMonth === "todos"}
            onClick={() => setSmartMonth("todos")}
          >
            Todos los meses
          </Button>
          {months.slice(0, 3).map(({ month, count }) => (
            <Button
              key={month}
              className="min-h-11 max-w-full whitespace-normal"
              variant={smartMonth === month ? "default" : "outline"}
              size="sm"
              aria-pressed={smartMonth === month}
              onClick={() => setSmartMonth(month)}
            >
              {monthLabel(month)} · {count}
            </Button>
          ))}
        </div>
        {months.length > 3 && (
          <div className="space-y-1">
            <Label htmlFor="gallery-smart-month">Elegir otro mes</Label>
            <select
              id="gallery-smart-month"
              className="min-h-11 w-full max-w-sm rounded-xl border bg-background px-3 text-sm"
              value={smartMonth}
              onChange={(e) => setSmartMonth(e.target.value)}
            >
              <option value="todos">Todos los meses</option>
              {months.map(({ month, count }) => (
                <option key={month} value={month}>
                  {monthLabel(month)} · {count}
                </option>
              ))}
            </select>
          </div>
        )}
        <label className="flex min-w-0 items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1 size-4 shrink-0 accent-primary"
            checked={optimize}
            disabled={uploading}
            onChange={(e) => setOptimize(e.target.checked)}
          />
          <span>
            <strong>Optimizar JPEG nuevos en este dispositivo</strong>
            <span className="mt-1 block text-xs text-muted-foreground">
              JPEG hasta 2000 px, sin metadatos. Desmarca para conservar el original. Otros formatos
              no se modifican.
            </span>
          </span>
        </label>
        {(photos?.length ?? 0) >= 5000 && (
          <p className="text-xs text-muted-foreground">
            Se muestran los 5000 registros más recientes; no se ha eliminado ninguna foto anterior.
          </p>
        )}
      </div>
      {uploading && (
        <div role="status" className="surface p-3 flow-reveal">
          <p className="text-sm">
            Procesando {uploadProgress.done} de {uploadProgress.total} fotos
          </p>
          <progress
            className="flow-progress"
            value={uploadProgress.done}
            max={uploadProgress.total}
          />
        </div>
      )}
      <div className="gallery-toolbar flex flex-wrap gap-3" aria-label="Filtros de recuerdos">
        <Select value={album} onValueChange={setAlbum}>
          <SelectTrigger className="w-full sm:w-52">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos los álbumes</SelectItem>
            {albums?.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={order} onValueChange={(v) => setOrder(v as "recientes" | "antiguas")}>
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="recientes">Más recientes</SelectItem>
            <SelectItem value="antiguas">Más antiguas</SelectItem>
          </SelectContent>
        </Select>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9 pr-10"
            aria-label="Buscar fotos por descripción"
            value={query}
            placeholder="Buscar por descripción…"
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              aria-label="Limpiar búsqueda de fotos"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2 py-2 text-sm"
              onClick={() => setQuery("")}
            >
              ×
            </button>
          )}
        </div>
        <Button
          aria-pressed={onlyFav}
          variant={onlyFav ? "default" : "outline"}
          className="rounded-full"
          onClick={() => setOnlyFav((v) => !v)}
        >
          <Star className="mr-1 size-4" /> Favoritas
        </Button>
        <div className="flex items-center text-xs text-muted-foreground">
          {visible.length} {visible.length === 1 ? "foto" : "fotos"}
        </div>
      </div>

      {isLoading ? (
        <div className="columns-2 gap-3 sm:columns-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="mb-3 h-48 w-full rounded-xl" />
          ))}
        </div>
      ) : isError ? (
        <div role="alert" className="surface p-5">
          No se pudo cargar la galería.{" "}
          <Button variant="outline" onClick={() => refetch()}>
            Reintentar
          </Button>
        </div>
      ) : visible.length === 0 ? (
        <div className="surface flex flex-col items-center gap-3 p-14 text-center">
          <Images className="size-8 text-primary" />
          <p className="font-display text-xl">
            {query || onlyFav || album !== "todos" || smartMonth !== "todos"
              ? "No hay fotos con estos filtros"
              : "Sin fotos todavía"}
          </p>
          <p className="text-sm text-muted-foreground">
            {query || onlyFav || album !== "todos" || smartMonth !== "todos"
              ? "Prueba otro álbum, descripción o quita favoritos."
              : "Suban esa foto que siempre se mandan por chat."}
          </p>
          {query || onlyFav || album !== "todos" || smartMonth !== "todos" ? (
            <Button
              variant="outline"
              onClick={() => {
                setQuery("");
                setOnlyFav(false);
                setAlbum("todos");
                setSmartMonth("todos");
              }}
            >
              Ver todas las fotos
            </Button>
          ) : (
            <Button onClick={() => fileRef.current?.click()} disabled={uploading}>
              <Upload className="size-4" /> Subir primera foto
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="columns-2 gap-3 sm:columns-3 lg:columns-4">
            {visible.slice(0, renderCount).map((p) => (
              <Tile
                key={p.id}
                photo={p}
                onOpen={() => {
                  lastTile.current = document.activeElement as HTMLElement;
                  setLightbox(p.id);
                }}
              />
            ))}
          </div>
          {visible.length > renderCount && (
            <Button
              variant="outline"
              className="w-full min-h-11"
              onClick={() => setRenderCount((v) => v + 100)}
            >
              Mostrar más fotos ({Math.min(renderCount, visible.length)} de {visible.length})
            </Button>
          )}
        </div>
      )}

      {selectedPhoto && user && (
        <Lightbox
          photos={visible}
          index={selectedIndex}
          userId={user.id}
          albums={albums ?? []}
          onSaveCaption={(t) => saveCaption(selectedPhoto, t)}
          onSaveDate={(d) => saveDate(selectedPhoto, d)}
          onMoveAlbum={(a) => void moveToAlbum(selectedPhoto, a)}
          onClose={closePhoto}
          onMove={movePhoto}
          onFavorite={() => toggleFavorite(selectedPhoto)}
          onDelete={() => removePhoto(selectedPhoto)}
          canDelete={selectedPhoto.user_id === user?.id}
          busy={busy}
        />
      )}

      <Dialog open={albumOpen} onOpenChange={setAlbumOpen}>
        <DialogContent presentation="sheet">
          <DialogHeader>
            <DialogTitle className="font-display">Nuevo álbum</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="album">Nombre</Label>
            <Input
              id="album"
              maxLength={80}
              value={albumName}
              onChange={(e) => setAlbumName(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              className="rounded-full"
              disabled={createAlbum.isPending || !albumName.trim()}
              onClick={() => createAlbum.mutate()}
            >
              Crear
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
