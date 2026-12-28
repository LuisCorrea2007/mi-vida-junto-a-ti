export const CHAT_LIMITS = {
  image: 8 * 1024 * 1024,
  video: 25 * 1024 * 1024,
  audio: 8 * 1024 * 1024,
} as const;
export type ChatMediaKind = keyof typeof CHAT_LIMITS;
export type ChatMedia = { kind: ChatMediaKind; mime: string; size: number };
export type ChatAttachment = ChatMedia & { file: File };
export type ChatAttempt = {
  id: string;
  content: string;
  replyId: string | null;
  attachment: ChatAttachment | null;
};
export const CHAT_ACCEPT =
  "image/jpeg,image/png,image/webp,video/mp4,video/webm,audio/webm,audio/mp4,audio/ogg,audio/mpeg";
export const CHAT_TEXT_LIMIT = 4000;
const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.slice(start, end));
export async function validateChatAttachment(file: File): Promise<ChatMedia> {
  const mime = file.type.split(";")[0]!.toLowerCase();
  const kind = mime.split("/")[0] as ChatMediaKind;
  if (
    !CHAT_ACCEPT.split(",").includes(mime) ||
    !(kind in CHAT_LIMITS) ||
    !file.size ||
    file.size > CHAT_LIMITS[kind]
  )
    throw Error("Formato o tamaño no permitido. Fotos y audios hasta 8 MB; videos hasta 25 MB.");
  const b = new Uint8Array(await file.slice(0, 24).arrayBuffer());
  const webm = b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
  const mp4 = ascii(b, 4, 8) === "ftyp";
  const valid =
    mime === "image/jpeg"
      ? b[0] === 255 && b[1] === 216 && b[2] === 255
      : mime === "image/png"
        ? b[0] === 137 &&
          ascii(b, 1, 4) === "PNG" &&
          b[4] === 13 &&
          b[5] === 10 &&
          b[6] === 26 &&
          b[7] === 10
        : mime === "image/webp"
          ? ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP"
          : mime.endsWith("/webm")
            ? webm
            : mime.endsWith("/mp4")
              ? mp4
              : mime === "audio/ogg"
                ? ascii(b, 0, 4) === "OggS"
                : mime === "audio/mpeg"
                  ? ascii(b, 0, 3) === "ID3" || (b[0] === 255 && (b[1]! & 0xe0) === 0xe0)
                  : false;
  if (!valid) throw Error("El archivo no coincide con el formato indicado.");
  return { kind, mime, size: file.size };
}
export const chatAttachmentPath = (userId: string, messageId: string) => `${userId}/${messageId}`;
export async function sendAttempt(
  a: ChatAttempt,
  transport: {
    upload: (a: ChatAttempt) => Promise<void>;
    commit: (a: ChatAttempt) => Promise<boolean>;
    notice: () => Promise<void>;
  },
): Promise<boolean> {
  if (a.attachment) await transport.upload(a);
  const inserted = await transport.commit(a);
  if (inserted)
    try {
      await transport.notice();
    } catch {
      /* committed; never resend on notice failure */
    }
  return inserted;
}
