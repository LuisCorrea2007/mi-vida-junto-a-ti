import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { CHAT_BUCKET, type ChatMessage } from "@/lib/aurora-chat-api";
import { CHAT_LIMITS, type ChatAttachment } from "@/lib/aurora-chat";
import { Camera, Film, Mic, Square, Trash2 } from "lucide-react";

export function ChatMediaView({ message }: { message: ChatMessage }) {
  const [url, setUrl] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  const active = useRef(true),
    urlRef = useRef<string | null>(null);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);
  if (!message.attachment_path || !message.attachment_kind) return null;
  const kind = message.attachment_kind;
  const load = async () => {
    if (busy || !message.attachment_path) return;
    setBusy(true);
    setFailed(false);
    try {
      // Authenticated download instead of bearer signed URL; no public URL or storage in React Query.
      const { data, error } = await supabase.storage
        .from(CHAT_BUCKET)
        .download(message.attachment_path);
      if (error || !data || data.size !== message.attachment_size || data.size > CHAT_LIMITS[kind])
        throw Error("No disponible");
      if (!active.current) return;
      const objectUrl = URL.createObjectURL(
        new Blob([data], { type: message.attachment_mime ?? "application/octet-stream" }),
      );
      urlRef.current = objectUrl;
      setUrl(objectUrl);
    } catch {
      if (active.current) setFailed(true);
    } finally {
      if (active.current) setBusy(false);
    }
  };
  return (
    <div className="my-1 min-w-0 max-w-full">
      {url ? (
        kind === "image" ? (
          <img
            src={url}
            alt="Foto adjunta"
            className="max-h-80 max-w-full rounded-xl object-contain"
          />
        ) : kind === "video" ? (
          <video
            src={url}
            controls
            playsInline
            preload="metadata"
            className="w-full max-h-80 rounded-xl"
          />
        ) : (
          <audio src={url} controls preload="metadata" className="max-w-full w-60" />
        )
      ) : (
        <Button
          variant="secondary"
          size="sm"
          type="button"
          onClick={load}
          disabled={busy}
          className="max-w-full min-h-10"
        >
          {kind === "image" ? (
            <Camera className="size-4" />
          ) : kind === "video" ? (
            <Film className="size-4" />
          ) : (
            <Mic className="size-4" />
          )}
          {busy
            ? "Cargando…"
            : failed
              ? "Reintentar adjunto"
              : kind === "image"
                ? "Ver foto"
                : kind === "video"
                  ? "Ver video"
                  : "Escuchar audio"}
        </Button>
      )}
      {failed && (
        <p role="status" className="text-xs">
          No se pudo abrir el adjunto privado.
        </p>
      )}
    </div>
  );
}

export function ChatAttachmentPreview({ attachment }: { attachment: ChatAttachment }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(attachment.file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [attachment.file]);
  if (!url) return null;
  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-xl">
      {attachment.kind === "image" ? (
        <img alt="Vista previa del adjunto" src={url} className="size-16 rounded-lg object-cover" />
      ) : attachment.kind === "video" ? (
        <video
          aria-label="Vista previa del video"
          src={url}
          controls
          playsInline
          preload="metadata"
          className="max-h-28 max-w-full rounded-lg"
        />
      ) : (
        <audio
          aria-label="Vista previa de nota de voz"
          src={url}
          controls
          preload="metadata"
          className="w-44 max-w-full"
        />
      )}
    </div>
  );
}
export function VoiceRecorder({
  onFile,
  disabled,
  onBusy,
}: {
  onFile: (file: File) => void;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const [recording, setRecording] = useState(false),
    [requesting, setRequesting] = useState(false),
    [seconds, setSeconds] = useState(0),
    [error, setError] = useState("");
  const permissionGeneration = useRef(0);
  const stream = useRef<MediaStream | null>(null),
    recorder = useRef<MediaRecorder | null>(null),
    timer = useRef<ReturnType<typeof setInterval> | null>(null),
    alive = useRef(true),
    discard = useRef(false);
  const release = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      permissionGeneration.current++;
      discard.current = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
      release();
    };
  }, []);
  const stop = (cancel = false) => {
    discard.current = cancel;
    if (recorder.current?.state === "recording") recorder.current.stop();
    release();
    setRecording(false);
  };
  useEffect(() => {
    if (!recording && !requesting) return;
    function suspend() {
      if (document.visibilityState !== "hidden") return;
      permissionGeneration.current++;
      discard.current = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
      release();
      setRecording(false);
      setRequesting(false);
      onBusy(false);
      setError("Grabación descartada al salir de la pantalla.");
    }
    document.addEventListener("visibilitychange", suspend);
    return () => document.removeEventListener("visibilitychange", suspend);
  }, [recording, requesting, onBusy]);
  async function begin() {
    if (requesting || recording || disabled) return;
    setError("");
    const generation = ++permissionGeneration.current;
    setRequesting(true);
    onBusy(true);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Este navegador no permite grabar. Puedes adjuntar un audio.");
      setRequesting(false);
      onBusy(false);
      return;
    }
    const timeout = setTimeout(() => {
      if (alive.current && generation === permissionGeneration.current) {
        permissionGeneration.current++;
        setRequesting(false);
        onBusy(false);
        setError(
          "El permiso del micrófono sigue pendiente. Puedes volver a intentarlo o adjuntar audio.",
        );
      }
    }, 20000);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (!alive.current || generation !== permissionGeneration.current) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = s;
      const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((t) =>
        MediaRecorder.isTypeSupported(t),
      );
      if (!mime) throw Error("unsupported");
      const r = new MediaRecorder(s, { mimeType: mime, audioBitsPerSecond: 64000 });
      recorder.current = r;
      discard.current = false;
      const parts: Blob[] = [];
      let size = 0;
      r.ondataavailable = (e) => {
        if (e.data.size) {
          size += e.data.size;
          parts.push(e.data);
        }
        if (size > CHAT_LIMITS.audio) {
          discard.current = true;
          if (r.state === "recording") r.stop();
          release();
          if (alive.current) {
            setRecording(false);
            setError("La grabación supera 8 MB.");
          }
        }
      };
      r.onstop = () => {
        release();
        if (!alive.current) return;
        setRecording(false);
        onBusy(false);
        if (!discard.current && size > 0 && size <= CHAT_LIMITS.audio) {
          const type = r.mimeType.split(";")[0]!;
          onFile(new File(parts, "nota-de-voz", { type }));
        }
      };
      r.onerror = () => {
        discard.current = true;
        release();
        if (alive.current) {
          setRecording(false);
          onBusy(false);
          setError("No se pudo grabar el audio.");
        }
      };
      r.start(1000);
      setSeconds(0);
      setRecording(true);
      const start = Date.now();
      timer.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - start) / 1000);
        setSeconds(elapsed);
        if (elapsed >= 120) stop();
      }, 250);
    } catch {
      if (generation !== permissionGeneration.current) return;
      release();
      if (alive.current) {
        onBusy(false);
        setError("No se pudo acceder al micrófono. Revisa los permisos o adjunta un audio.");
      }
    } finally {
      clearTimeout(timeout);
      if (alive.current && generation === permissionGeneration.current) setRequesting(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-1 min-w-0">
      {requesting ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            permissionGeneration.current++;
            setRequesting(false);
            onBusy(false);
          }}
        >
          Cancelar permiso
        </Button>
      ) : recording ? (
        <>
          <span aria-live="off" className="text-xs tabular-nums">
            Grabando {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className="size-11"
            aria-label="Terminar grabación"
            onClick={() => stop()}
          >
            <Square className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label="Descartar grabación"
            onClick={() => stop(true)}
          >
            <Trash2 className="size-4" />
          </Button>
        </>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11"
          aria-label="Grabar nota de voz"
          disabled={disabled || requesting}
          onClick={begin}
        >
          <Mic className="size-5" />
        </Button>
      )}
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}
