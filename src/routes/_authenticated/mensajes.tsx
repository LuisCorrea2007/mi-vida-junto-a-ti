import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Glyph } from "@/components/glyph";
import { createFileRoute } from "@tanstack/react-router";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CornerUpLeft,
  Send,
  SmilePlus,
  Trash2,
  X,
  Heart,
  Search,
  ArrowDown,
  Loader2,
  Paperclip,
  Pencil,
  WifiOff,
  LockKeyhole,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useChatDock } from "@/hooks/use-chat-dock";
import { useCouple } from "@/hooks/use-couple";
import { useRealtime } from "@/hooks/use-realtime";
import { useProfiles } from "@/hooks/use-profiles";
import { notifyPartner } from "@/lib/notify";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { chronological, localDateKey } from "@/lib/flow";

export const Route = createFileRoute("/_authenticated/mensajes")({
  head: () => ({
    meta: [
      { title: "Mensajes — Nuestro Espacio" },
      {
        name: "description",
        content: "Nuestro chat privado para escribirnos, responder y reaccionar.",
      },
      { property: "og:title", content: "Mensajes — Nuestro Espacio" },
      { property: "og:description", content: "Un chat solo para los dos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MensajesPage,
});

const EMOJIS = ["heart", "laugh", "kiss", "wow", "cry", "fire"];

import {
  CHAT_ACCEPT,
  CHAT_TEXT_LIMIT,
  sendAttempt,
  validateChatAttachment,
  type ChatAttachment,
  type ChatAttempt,
} from "@/lib/aurora-chat";
import {
  CHAT_BUCKET,
  commitChatAttempt,
  fetchChatHistory,
  uploadChatAttempt,
  type ChatMessage as Msg,
} from "@/lib/aurora-chat-api";
import {
  ChatAttachmentPreview,
  ChatMediaView,
  VoiceRecorder,
} from "@/components/aurora-chat-media";

type Reaction = { id: string; message_id: string; user_id: string; emoji: string };

function MensajesPage() {
  const { user } = useAuth();
  const { data: couple, isPending } = useCouple(user?.id);
  if (!user || isPending)
    return (
      <p role="status" className="flow-status">
        Cargando conversación privada…
      </p>
    );
  return (
    <ChatThread
      key={user.id + ":" + couple?.coupleId + ":" + couple?.partnerId}
      userId={user.id}
      couple={couple}
    />
  );
}
function ChatThread({
  userId,
  couple,
}: {
  userId: string;
  couple: { coupleId: string | null; partnerId: string | null } | undefined;
}) {
  const user = { id: userId };
  const qc = useQueryClient();
  const { data: profiles = [] } = useProfiles();
  useRealtime("private_messages", "private_message_reactions");
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [attachment, setAttachment] = useState<ChatAttachment | null>(null);
  const [validating, setValidating] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [pending, setPending] = useState<ChatAttempt | null>(null);
  const [editing, setEditing] = useState<Msg | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const alive = useRef(true),
    selection = useRef(0);
  const [picker, setPicker] = useState<string | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null),
    fileRef = useRef<HTMLInputElement>(null);
  const nearBottom = useRef(true),
    sending = useRef(false),
    olderHeight = useRef<number | null>(null);
  const [away, setAway] = useState(false),
    threadRef = useRef<HTMLDivElement>(null);
  const chatPageRef=useChatDock();
  const [q, setQ] = useState("");
  const search = useDeferredValue(q.trim());
  const scope = [userId, couple?.coupleId ?? null, couple?.partnerId ?? null];
  useEffect(() => {
    alive.current = true;
    const refresh = () => setOnline(navigator.onLine);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      alive.current = false;
      selection.current++;
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);
  useEffect(() => {
    if (!pending && !voiceBusy && !text && !attachment) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [pending, voiceBusy, text, attachment]);
  const history = useInfiniteQuery({
    queryKey: ["private_messages", "aurora", ...scope, search],
    initialPageParam: null as Msg | null,
    refetchOnMount: "always",
    queryFn: ({ pageParam }) => fetchChatHistory(pageParam, search),
    getNextPageParam: (last) => (last.length === 50 ? (last.at(-1) ?? undefined) : undefined),
    gcTime: 0,
  });
  const msgs = useMemo(
    () =>
      chronological([
        ...new Map((history.data?.pages.flat() ?? []).map((m) => [m.id, m])).values(),
      ]),
    [history.data],
  );
  const ids = useMemo(() => msgs.map((m) => m.id), [msgs]);
  const { data: reactions = [] } = useQuery({
    queryKey: ["private_message_reactions", ...scope, ids],
    enabled: ids.length > 0,
    gcTime: 0,
    queryFn: async (): Promise<Reaction[]> => {
      const result: Reaction[] = [];
      for (let i = 0; i < ids.length; i += 50) {
        const { data, error } = await supabase
          .from("private_message_reactions")
          .select("id,message_id,user_id,emoji")
          .in("message_id", ids.slice(i, i + 50))
          .limit(600);
        if (error) throw error;
        result.push(...(data ?? []));
      }
      return result;
    },
  });
  const byId = useMemo(() => new Map(msgs.map((m) => [m.id, m])), [msgs]);
  const shown = msgs;
  const nameOf = (id: string) =>
    id === userId ? "Tú" : profiles.find((p) => p.id === id)?.name || "Tu pareja";
  const snippet = (m: Msg) =>
    m.content.slice(0, 80) ||
    { image: "Foto", audio: "Audio", video: "Video" }[m.attachment_kind ?? "image"];
  async function chooseFile(file: File) {
    const n = ++selection.current;
    setValidating(true);
    try {
      const m = await validateChatAttachment(file);
      if (alive.current && n === selection.current) setAttachment({ ...m, file });
    } catch (e) {
      if (alive.current && n === selection.current)
        toast.error(e instanceof Error ? e.message : "Archivo no válido");
    } finally {
      if (alive.current && n === selection.current) setValidating(false);
    }
  }

  function bottom() {
    const thread = threadRef.current;
    if (thread) thread.scrollTop = thread.scrollHeight;
    nearBottom.current = true;
    setAway(false);
  }
  useLayoutEffect(() => {
    const thread = threadRef.current;
    if (!thread || q) return;
    if (olderHeight.current !== null) {
      thread.scrollTop += Math.max(0, thread.scrollHeight - olderHeight.current);
      olderHeight.current = null;
    } else if (nearBottom.current) bottom();
  }, [msgs.length, q]);
  async function loadOlder() {
    if (history.isFetchingNextPage || !history.hasNextPage) return;
    olderHeight.current = threadRef.current?.scrollHeight ?? null;
    const result = await history.fetchNextPage();
    if (result.isError || result.data?.pages.at(-1)?.length === 0) olderHeight.current = null;
  }

  useEffect(() => {
    if (search || document.visibilityState !== "visible") return;
    const unread = msgs.filter((m) => m.user_id !== userId && !m.read_at).map((m) => m.id);
    if (unread.length)
      void supabase
        .from("private_messages")
        .update({ read_at: new Date().toISOString() })
        .in("id", unread)
        .is("read_at", null);
  }, [msgs, userId, search]);
  const send = useMutation({
    networkMode: "always",
    mutationFn: async (a: ChatAttempt) => {
      if (!couple?.partnerId || !couple.coupleId) throw Error("Conecta primero con tu pareja");
      const recipient = couple.partnerId,
        space = couple.coupleId;
      return sendAttempt(a, {
        upload: (x) => uploadChatAttempt(x, userId),
        commit: (x) => commitChatAttempt(x, userId, recipient, space),
        notice: async () => {
          if (alive.current)
            await notifyPartner({
              toUserId: recipient,
              type: "mensaje",
              title: "Nuevo mensaje",
              message: "Tienes un mensaje privado.",
              link: "/mensajes",
            });
        },
      });
    },
    onSuccess: () => {
      if (!alive.current) return;
      setPending(null);
      setText("");
      setAttachment(null);
      setReplyTo(null);
      nearBottom.current = true;
      setQ("");
      void qc.invalidateQueries({ queryKey: ["private_messages"] });
    },
    onError: () => {
      if (alive.current) toast.error("No se pudo confirmar el envío. Reintenta el mismo mensaje.");
    },
    onSettled: () => {
      sending.current = false;
    },
  });
  async function submit() {
    if (sending.current || validating || voiceBusy || !couple?.partnerId || !online) return;
    if (editing) {
      if (!text.trim() && !editing.attachment_path) return;
      sending.current = true;
      const { error } = await supabase
        .from("private_messages")
        .update({ content: text.trim() })
        .eq("id", editing.id)
        .eq("user_id", userId);
      sending.current = false;
      if (!alive.current) return;
      if (error) {
        toast.error("No se pudo editar.");
        return;
      }
      setEditing(null);
      setText("");
      void qc.invalidateQueries({ queryKey: ["private_messages"] });
      return;
    }
    if (!pending && !text.trim() && !attachment) return;
    const a = pending ?? {
      id: crypto.randomUUID(),
      content: text.trim(),
      replyId: replyTo?.id ?? null,
      attachment,
    };
    sending.current = true;
    setPending(a);
    send.mutate(a);
  }
  const toggleReaction = async (messageId: string, emoji: string) => {
    if (!user) return;
    setPicker(null);
    const mine = reactions.find(
      (r) => r.message_id === messageId && r.user_id === user.id && r.emoji === emoji,
    );
    const { error } = mine
      ? await supabase.from("private_message_reactions").delete().eq("id", mine.id)
      : await supabase
          .from("private_message_reactions")
          .insert({ message_id: messageId, user_id: user.id, emoji });
    if (error) toast.error("No se pudo reaccionar");
    qc.invalidateQueries({ queryKey: ["private_message_reactions"] });
  };

  const remove = async (id: string) => {
    const m = byId.get(id);
    const { error } = await supabase
      .from("private_messages")
      .delete()
      .eq("id", id)
      .eq("user_id", userId);
    if (error) {
      toast.error("No se pudo borrar");
      return;
    }
    if (m?.attachment_path) {
      const { error: mediaError } = await supabase.storage
        .from(CHAT_BUCKET)
        .remove([m.attachment_path]);
      if (mediaError)
        toast.warning(
          "Mensaje borrado; el archivo pendiente de limpieza no es visible a tu pareja.",
        );
    }
    setDeleteId(null);
    void qc.invalidateQueries({ queryKey: ["private_messages"] });
  };

  return (
    <div ref={chatPageRef} className="chat-page prisma-chat-layout mx-auto flex max-w-5xl flex-col gap-3">
      <div className="chat-reading" role="region" aria-label="Encabezado y conversación" tabIndex={-1}>
      <header className="feature-header flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-3xl font-semibold">Mensajes</h1>
          <p className="text-sm text-muted-foreground">
            <LockKeyhole className="inline size-3" aria-hidden="true" /> Solo para los dos. Fotos,
            videos y notas de voz privadas.
          </p>
        </div>
        <div className="chat-search">
          <Search className="size-4 text-muted-foreground" aria-hidden="true" />
          <input
            aria-label="Buscar mensajes"
            value={q}
            maxLength={200}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar mensajes…"
            className="min-w-0 flex-1 bg-transparent px-1 text-sm outline-none"
          />
          {q && (
            <button
              type="button"
              aria-label="Limpiar búsqueda de mensajes"
              onClick={() => setQ("")}
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      </header>

      <div
        ref={threadRef}
        className="chat-thread flex-1 space-y-3 overflow-y-auto p-4"
        role="log"
        aria-label="Conversación privada"
        onScroll={(e) => {
          const el = e.currentTarget;
          nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
          setAway(!nearBottom.current);
        }}
      >
        {history.hasNextPage && (
          <div className="text-center">
            <Button
              variant="ghost"
              size="sm"
              onClick={loadOlder}
              disabled={history.isFetchingNextPage}
            >
              {history.isFetchingNextPage ? "Cargando…" : "Cargar más mensajes"}
            </Button>
          </div>
        )}
        {history.isPending && (
          <p role="status" className="flow-status">
            Cargando conversación…
          </p>
        )}
        {history.isError && (
          <div role="alert" className="flow-status">
            No se pudo cargar la conversación.{" "}
            <Button variant="outline" size="sm" onClick={() => history.refetch()}>
              Reintentar
            </Button>
          </div>
        )}
        {!history.isPending && !history.isError && !q && msgs.length === 0 && (
          <div className="chat-empty">
            <Heart className="size-9 text-primary" />
            <h2 className="font-semibold">Su conversación empieza aquí</h2>
            <p className="text-sm text-muted-foreground">
              Aún no hay mensajes. ¡Escribe el primero!
            </p>
          </div>
        )}
        {q && !history.isPending && shown.length === 0 && (
          <p className="py-12 text-center text-sm text-muted-foreground">
            No hay coincidencias en el historial.
          </p>
        )}
        {shown.map((m, index) => {
          const mine = m.user_id === user?.id;
          const parent = m.reply_to ? byId.get(m.reply_to) : null;
          const groups = EMOJIS.map((e) => ({
            e,
            list: reactions.filter((r) => r.message_id === m.id && r.emoji === e),
          })).filter((g) => g.list.length);
          return (
            <div key={m.id} className="space-y-1">
              {(index === 0 ||
                localDateKey(new Date(shown[index - 1]!.created_at)) !==
                  localDateKey(new Date(m.created_at))) && (
                <p className="chat-date-divider">
                  {new Date(m.created_at).toLocaleDateString("es", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
                </p>
              )}
              <div
                className={cn(
                  "group flex flex-col",
                  index >= shown.length - 5 && "flow-message",
                  mine ? "items-end" : "items-start",
                )}
              >
                <div
                  className={cn(
                    "chat-bubble max-w-[85%] px-4 py-2",
                    mine
                      ? "chat-bubble-mine bg-primary text-primary-foreground"
                      : "chat-bubble-other bg-card text-foreground",
                  )}
                >
                  {parent && (
                    <div className="mb-1 border-l-2 border-current/40 pl-2 text-xs opacity-75">
                      <span className="font-medium">{nameOf(parent.user_id)}:</span>{" "}
                      {snippet(parent)}
                    </div>
                  )}
                  {m.reply_to && !parent && (
                    <p className="text-xs opacity-75">Respuesta a un mensaje anterior</p>
                  )}
                  {m.attachment_path && <ChatMediaView key={m.id} message={m} />}
                  {m.content && (
                    <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                      {m.content}
                    </p>
                  )}
                  <p className="chat-message-meta mt-1 text-[10px]">
                    {new Date(m.created_at).toLocaleString("es", {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                    {m.edited_at && " · Editado"}
                    {mine && (m.read_at ? " · Visto" : " · Enviado")}
                  </p>
                </div>
                {groups.length > 0 && (
                  <div className="-mt-1 flex gap-1">
                    {groups.map((g) => (
                      <button
                        key={g.e}
                        aria-label={`Reacción ${g.e}`}
                        aria-pressed={g.list.some((r) => r.user_id === user?.id)}
                        onClick={() => toggleReaction(m.id, g.e)}
                        className={cn(
                          "rounded-full border border-border bg-card px-2 text-xs",
                          g.list.some((r) => r.user_id === user?.id) && "border-primary",
                        )}
                      >
                        <Glyph name={g.e} /> {g.list.length > 1 ? g.list.length : ""}
                      </button>
                    ))}
                  </div>
                )}
                <div className="mt-1 flex gap-1 opacity-70 transition group-hover:opacity-100">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-10 w-10"
                    aria-label="Responder"
                    onClick={() => {
                      if (pending || editing || voiceBusy) return;
                      setReplyTo(m);
                      composerRef.current?.focus();
                    }}
                  >
                    <CornerUpLeft className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-10 w-10"
                    aria-label="Reaccionar"
                    aria-expanded={picker === m.id}
                    onClick={() => setPicker(picker === m.id ? null : m.id)}
                  >
                    <SmilePlus className="h-3.5 w-3.5" />
                  </Button>
                  {mine && !pending && !editing && !voiceBusy && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-10 w-10"
                      aria-label="Editar mensaje"
                      onClick={() => {
                        setEditing(m);
                        setText(m.content);
                        setReplyTo(null);
                        setAttachment(null);
                        selection.current++;
                        setValidating(false);
                        composerRef.current?.focus();
                      }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  )}
                  {mine && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-10 w-10"
                      aria-label="Borrar"
                      onClick={() => setDeleteId(m.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
                {deleteId === m.id && (
                  <div
                    role="group"
                    aria-label="Confirmar borrado"
                    className="flex flex-wrap gap-2 text-xs"
                  >
                    <span>¿Borrar para ambos?</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={() => remove(m.id)}
                    >
                      Borrar
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setDeleteId(null)}>
                      Cancelar
                    </Button>
                  </div>
                )}
                {picker === m.id && (
                  <div className="reaction-tray flex flex-wrap gap-1 rounded-full border border-border bg-card px-2 py-1">
                    {EMOJIS.map((e) => (
                      <button
                        key={e}
                        aria-label={`Reacción ${e}`}
                        className="reaction-choice text-lg"
                        onClick={() => toggleReaction(m.id, e)}
                      >
                        <Glyph name={e} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {away && !q && (
        <Button variant="secondary" size="sm" className="self-center flow-reveal" onClick={bottom}>
          <ArrowDown className="size-4" /> Ir al último mensaje
        </Button>
      )}
      {replyTo && (
        <div className="flow-reveal flex items-center justify-between rounded-xl border border-border bg-card px-3 py-2 text-sm">
          <span className="truncate">
            Respondiendo a <b>{nameOf(replyTo.user_id)}</b>: {snippet(replyTo)}
          </span>
          <Button
            size="icon"
            variant="ghost"
            className="h-10 w-10"
            aria-label="Cancelar respuesta"
            disabled={!!pending}
            onClick={() => setReplyTo(null)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}
      {!online && (
        <p role="status" className="text-xs text-muted-foreground flex gap-2 items-center">
          <WifiOff className="size-4" /> Sin conexión. Conservamos el borrador solo mientras esta
          pantalla está abierta.
        </p>
      )}
      {!couple?.partnerId && (
        <p className="text-sm text-muted-foreground">
          Vincula a tu pareja para empezar a enviar mensajes.
        </p>
      )}
      {pending && (
        <div role="status" className="rounded-xl border border-border p-2 text-xs">
          {send.isPending
            ? "Enviando de forma privada…"
            : "Envío sin confirmar. Reintenta sin duplicarlo. El borrador no se guarda fuera de esta pantalla."}
          {!send.isPending && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setPending(null);
                setAttachment(null);
                setText("");
                setReplyTo(null);
                setQ("");
                void qc.invalidateQueries({ queryKey: ["private_messages"] });
              }}
            >
              Descartar borrador (podría haberse enviado)
            </Button>
          )}
        </div>
      )}
      {editing && (
        <div className="flex justify-between items-center text-sm rounded-xl border border-border p-2">
          Editando mensaje
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditing(null);
              setText("");
            }}
          >
            Cancelar
          </Button>
        </div>
      )}
      {attachment && (
        <div className="flex min-w-0 justify-between items-center rounded-xl bg-card border p-2 gap-2 text-sm">
          <ChatAttachmentPreview attachment={attachment} />
          <span className="truncate">
            {attachment.kind === "audio" ? "Audio" : attachment.kind === "video" ? "Video" : "Foto"}{" "}
            · {(attachment.size / 1024 / 1024).toFixed(2)} MB
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Quitar adjunto"
            disabled={!!pending}
            onClick={() => setAttachment(null)}
          >
            <X className="size-4" />
          </Button>
        </div>
      )}
      </div>
      <form
        className="chat-composer flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {!editing && (
          <div className="flex flex-wrap items-center gap-1">
            <input
              ref={fileRef}
              type="file"
              accept={CHAT_ACCEPT}
              className="hidden"
              aria-label="Seleccionar archivo"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void chooseFile(f);
              }}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11"
              disabled={!!pending || validating || voiceBusy || !couple?.partnerId}
              aria-label="Adjuntar foto, video o audio"
              onClick={() => fileRef.current?.click()}
            >
              <Paperclip className="size-5" />
            </Button>
            <VoiceRecorder
              onFile={(f) => void chooseFile(f)}
              onBusy={setVoiceBusy}
              disabled={!!pending || validating || voiceBusy || !couple?.partnerId}
            />
            <span className="text-xs text-muted-foreground">
              {validating ? "Revisando archivo…" : "Fotos/audio 8 MB · video 25 MB"}
            </span>
          </div>
        )}
        <div className="flex items-end gap-2">
          <Textarea
            ref={composerRef}
            value={text}
            maxLength={CHAT_TEXT_LIMIT}
            disabled={!!pending || !couple?.partnerId}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
            }}
            aria-label="Escribir mensaje"
            placeholder="Escribe algo bonito…"
            rows={1}
            className="min-h-11 resize-none min-w-0"
            style={{ minHeight: 44, maxHeight: 112 }}
          />
          <Button
            type="submit"
            className="min-h-11 shrink-0"
            disabled={
              !online ||
              validating ||
              voiceBusy ||
              send.isPending ||
              !couple?.partnerId ||
              (!pending && !text.trim() && !attachment && !editing?.attachment_path)
            }
            aria-label={editing ? "Guardar edición" : pending ? "Reintentar envío" : "Enviar"}
          >
            {send.isPending ? (
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
            ) : editing ? (
              <Pencil className="size-4" />
            ) : (
              <Send className="size-4" />
            )}
            {editing ? "Guardar" : pending && !send.isPending ? "Reintentar" : ""}
          </Button>
        </div>
      </form>
    </div>
  );
}
