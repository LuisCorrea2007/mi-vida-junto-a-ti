import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useCouple } from "@/hooks/use-couple";
import { useRealtime } from "@/hooks/use-realtime";
import { useProfiles } from "@/hooks/use-profiles";
import { notifyPartner } from "@/lib/notify";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { chronological, notifyAfterSave, localDateKey } from "@/lib/flow";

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

type Msg = {
  id: string;
  user_id: string;
  content: string;
  reply_to: string | null;
  read_at: string | null;
  created_at: string;
};
type Reaction = { id: string; message_id: string; user_id: string; emoji: string };

function MensajesPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data: couple } = useCouple(user?.id);
  const { data: profiles = [] } = useProfiles();
  useRealtime("private_messages", "private_message_reactions");

  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [picker, setPicker] = useState<string | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const nearBottom = useRef(true);
  const sending = useRef(false);
  const olderHeight = useRef<number | null>(null);
  const [away, setAway] = useState(false);
  const threadRef = useRef<HTMLDivElement>(null);

  const history = useInfiniteQuery({
    queryKey: ["private_messages", "history-v2"],
    refetchOnMount: "always",
    initialPageParam: 0,
    queryFn: async ({ pageParam }): Promise<Msg[]> => {
      const { data, error } = await supabase
        .from("private_messages")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(pageParam, pageParam + 99);
      if (error) throw error;
      return data ?? [];
    },
    getNextPageParam: (last, pages) => (last.length === 100 ? pages.length * 100 : undefined),
  });
  const msgs = useMemo(
    () =>
      chronological([
        ...new Map((history.data?.pages.flat() ?? []).map((m) => [m.id, m])).values(),
      ]),
    [history.data],
  );
  const { data: reactions = [] } = useQuery({
    queryKey: ["private_message_reactions"],
    queryFn: async (): Promise<Reaction[]> => {
      const { data, error } = await supabase
        .from("private_message_reactions")
        .select("id,message_id,user_id,emoji");
      if (error) throw error;
      return data ?? [];
    },
  });

  const byId = useMemo(() => new Map(msgs.map((m) => [m.id, m])), [msgs]);
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? msgs.filter((m) => m.content.toLowerCase().includes(s)) : msgs;
  }, [msgs, q]);
  const nameOf = (id: string) =>
    id === user?.id ? "Tú" : profiles.find((p) => p.id === id)?.name || "Tu pareja";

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

  // Marcar como leídos los mensajes de la pareja
  useEffect(() => {
    if (!user) return;
    const unread = msgs.filter((m) => m.user_id !== user.id && !m.read_at).map((m) => m.id);
    if (unread.length) {
      void supabase
        .from("private_messages")
        .update({ read_at: new Date().toISOString() })
        .in("id", unread);
    }
  }, [msgs, user]);

  const send = useMutation({
    mutationFn: async ({ content, replyId }: { content: string; replyId: string | null }) => {
      if (!user || !content) throw new Error("Escribe un mensaje");
      const { error } = await supabase
        .from("private_messages")
        .insert({ user_id: user.id, content, reply_to: replyId });
      if (error) throw error;
      if (couple?.partnerId) {
        await notifyAfterSave(
          () =>
            notifyPartner({
              toUserId: couple.partnerId!,
              type: "mensaje",
              title: "Nuevo mensaje",
              message: content.slice(0, 80),
              link: "/mensajes",
            }),
          () => toast.warning("Mensaje guardado, pero no se pudo avisar a tu pareja"),
        );
      }
    },
    onSuccess: (_data, sent) => {
      setText((current) => (current.trim() === sent.content ? "" : current));
      setReplyTo((current) => (current?.id === sent.replyId ? null : current));
      nearBottom.current = true;
      setQ("");
      qc.invalidateQueries({ queryKey: ["private_messages"] });
    },
    onError: () => toast.error("No se pudo enviar. Tu texto sigue aquí."),
    onSettled: () => {
      sending.current = false;
    },
  });

  function submit() {
    if (sending.current || !text.trim() || !user) return;
    sending.current = true;
    send.mutate({ content: text.trim(), replyId: replyTo?.id ?? null });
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
    const { error } = await supabase.from("private_messages").delete().eq("id", id);
    if (error) toast.error("No se pudo borrar");
    qc.invalidateQueries({ queryKey: ["private_messages"] });
  };

  return (
    <div className="chat-page prisma-chat-layout mx-auto flex max-w-5xl flex-col gap-3">
      <header className="feature-header flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-3xl font-semibold">Mensajes</h1>
          <p className="text-sm text-muted-foreground">
            Solo para los dos. Toca un mensaje para responder o reaccionar.
          </p>
        </div>
        <div className="chat-search">
          <Search className="size-4 text-muted-foreground" aria-hidden="true" />
          <input
            aria-label="Buscar mensajes"
            value={q}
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
              {history.isFetchingNextPage ? "Cargando…" : "Cargar mensajes anteriores"}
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
        {!history.isPending && !history.isError && msgs.length === 0 && (
          <div className="chat-empty">
            <Heart className="size-9 text-primary" />
            <h2 className="font-semibold">Su conversación empieza aquí</h2>
            <p className="text-sm text-muted-foreground">
              Aún no hay mensajes. ¡Escribe el primero!
            </p>
          </div>
        )}
        {q && shown.length === 0 && (
          <p className="py-12 text-center text-sm text-muted-foreground">
            No hay coincidencias en los mensajes cargados.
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
                      {parent.content.slice(0, 80)}
                    </div>
                  )}
                  <p className="whitespace-pre-wrap break-words">{m.content}</p>
                  <p className="mt-1 text-[10px] opacity-70">
                    {new Date(m.created_at).toLocaleString("es", {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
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
                    className="h-7 w-7"
                    aria-label="Responder"
                    onClick={() => {
                      setReplyTo(m);
                      composerRef.current?.focus();
                    }}
                  >
                    <CornerUpLeft className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    aria-label="Reaccionar"
                    aria-expanded={picker === m.id}
                    onClick={() => setPicker(picker === m.id ? null : m.id)}
                  >
                    <SmilePlus className="h-3.5 w-3.5" />
                  </Button>
                  {mine && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      aria-label="Borrar"
                      onClick={() => remove(m.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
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
            Respondiendo a <b>{nameOf(replyTo.user_id)}</b>: {replyTo.content.slice(0, 60)}
          </span>
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            aria-label="Cancelar respuesta"
            onClick={() => setReplyTo(null)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}
      <form
        className="chat-composer flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Textarea
          ref={composerRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          aria-label="Escribir mensaje"
          placeholder="Escribe algo bonito…"
          rows={1}
          className="min-h-11 resize-none"
        />
        <Button
          type="submit"
          size="icon"
          className="h-11 w-11 shrink-0"
          disabled={!text.trim() || send.isPending}
          aria-label="Enviar"
        >
          {send.isPending ? (
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </Button>
      </form>
    </div>
  );
}
