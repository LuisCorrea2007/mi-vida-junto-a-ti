import { supabase } from "@/integrations/supabase/client";
import { chatAttachmentPath, type ChatAttempt, type ChatMediaKind } from "./aurora-chat";
export type ChatMessage = {
  id: string;
  user_id: string;
  content: string;
  reply_to: string | null;
  read_at: string | null;
  created_at: string;
  recipient_id: string | null;
  space_id: string | null;
  edited_at: string | null;
  attachment_kind: ChatMediaKind | null;
  attachment_mime: string | null;
  attachment_size: number | null;
  attachment_path: string | null;
};
type ErrorResult = { data: unknown; error: { message: string } | null };
// Local typed adapter until Lovable regenerates its global Database types after migration.
const rpc = (name: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => PromiseLike<ErrorResult>)(
    name,
    args,
  );
export const CHAT_BUCKET = "aurora-chat-private";
export async function fetchChatHistory(
  before: ChatMessage | null,
  query: string,
): Promise<ChatMessage[]> {
  const { data, error } = await rpc("ne_chat_history_v1", {
    p_before_time: before?.created_at ?? null,
    p_before_id: before?.id ?? null,
    p_query: query,
  });
  if (error) throw Error(error.message);
  return (data ?? []) as ChatMessage[];
}
export async function commitChatAttempt(
  a: ChatAttempt,
  userId: string,
  recipient: string,
  space: string,
): Promise<boolean> {
  const media = a.attachment;
  const { data, error } = await rpc("ne_chat_send_v1", {
    p_id: a.id,
    p_recipient: recipient,
    p_space: space,
    p_content: a.content,
    p_reply: a.replyId,
    p_kind: media?.kind ?? null,
    p_mime: media?.mime ?? null,
    p_size: media?.size ?? null,
    p_path: media ? chatAttachmentPath(userId, a.id) : null,
  });
  if (error) throw Error(error.message);
  return data === true;
}
export async function uploadChatAttempt(a: ChatAttempt, userId: string) {
  if (!a.attachment) return;
  const { error } = await supabase.storage
    .from(CHAT_BUCKET)
    .upload(chatAttachmentPath(userId, a.id), a.attachment.file, {
      contentType: a.attachment.mime,
      upsert: false,
      cacheControl: "0",
    });
  // The same random ID is retained in memory. An interrupted upload may already be committed.
  // Only an explicit duplicate response is safe to retry; the SQL verifies the object's metadata.
  if (error) {
    const code = String((error as { statusCode?: string | number }).statusCode ?? "");
    if (code !== "409" && !/^the resource already exists\.?$/i.test(error.message)) throw error;
  }
}
