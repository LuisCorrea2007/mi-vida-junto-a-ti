import { supabase } from "@/integrations/supabase/client";
import {
  parseScheduledBinding, parseScheduledDetail, parseScheduledPage, parseScheduledReceipt,
  parseScheduledTimeCandidates, validateTimeSelection,
  type ScheduledBinding, type ScheduledBox, type ScheduledCategory, type ScheduledCivil,
  type ScheduledNoteSummary, type ScheduledTimeOption,
} from "./scheduled-notes";
import { runPinnedScheduledRpc, type PinnedSession } from "./scheduled-notes-auth";

type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };
// Installed postgrest-js 2.115.0 setHeader() clones query-specific headers;
// supabase-js fetchWithAuth() only adds Authorization when it is absent.
// Keep existing custom fetch (cache:no-store), endpoint and apikey handling.
type RpcRequest = PromiseLike<RpcResult> & {
  setHeader(name:string,value:string):RpcRequest;
  abortSignal(signal:AbortSignal):RpcRequest;
};
type Rpc = (name: string, args?: Record<string, unknown>) => RpcRequest;
function snapshot(session:{user:{id:string};access_token:string}|null):PinnedSession|null {
  return session?{actor:session.user.id,token:session.access_token}:null;
}
const auth={
  async read(){
    const {data,error}=await supabase.auth.getSession();
    return error?null:snapshot(data.session);
  },
  watch(callback:(session:PinnedSession|null)=>void){
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>callback(snapshot(session)));
    return ()=>subscription.unsubscribe();
  },
};
async function call(actor:string,name: string,args:Record<string,unknown>={},signal?:AbortSignal):Promise<unknown>{
  const {data,error}=await runPinnedScheduledRpc(actor,auth,async(authorization,requestSignal)=>{
    const request=(supabase.rpc as unknown as Rpc)(name,args)
      .setHeader("Authorization",authorization)
      .abortSignal(requestSignal);
    return await request;
  },signal);
  if (error) {
    if (error.code === "40001") throw Error("La nota cambió o ya está disponible. Actualiza y revisa.");
    if (error.code === "42501") throw Error("Tu vínculo cambió o la nota ya no está disponible.");
    if (error.code === "22023") throw Error("Comprueba el contenido y la fecha verificada.");
    throw Error("No se pudo comprobar la operación. Vuelve a intentarlo.");
  }
  return data;
}
export const fetchScheduledBinding = async (actor:string,signal?: AbortSignal) =>
  parseScheduledBinding(await call(actor,"scheduled_note_binding_v1", {}, signal));
export const fetchScheduledTimes = async (actor:string,civil: ScheduledCivil, signal?: AbortSignal) =>
  parseScheduledTimeCandidates(await call(actor,"scheduled_note_time_v1", { local_time: civil.local, zone_name: civil.zone }, signal), civil.local);
export const fetchScheduledPage = async (actor:string,box: ScheduledBox, cursor: Pick<ScheduledNoteSummary, "id" | "created_at"> | null, signal?: AbortSignal) =>
  parseScheduledPage(await call(actor,"scheduled_note_list_v1", { box, after_at: cursor?.created_at ?? null, after_id: cursor?.id ?? null, page_limit: 30 }, signal), box);
export const fetchScheduledDetail = async (actor:string,id: string, box: ScheduledBox, signal?: AbortSignal) =>
  parseScheduledDetail(await call(actor,"scheduled_note_get_v1", { note_id: id }, signal), box,id);

export type ScheduledDraft = ScheduledCivil & {
  title: string;
  content: string;
  category: ScheduledCategory;
};
type VerifiedTime = { civil: ScheduledCivil; options: ScheduledTimeOption[]; chosen: string };
function argsFor(draft: ScheduledDraft, verified: VerifiedTime) {
  const selected = validateTimeSelection(verified.options, verified.civil, draft, verified.chosen);
  if (!draft.title.trim() || [...draft.title].length > 140 || [...draft.content].length > 8000) throw Error("Revisa el título y el contenido.");
  return { local_time: draft.local, zone_name: draft.zone, instant: selected.instant, note_title: draft.title.trim(), note_content: draft.content, note_category: draft.category };
}
export async function createScheduledNote(actor:string,requestId: string, binding: ScheduledBinding, draft: ScheduledDraft, verified: VerifiedTime) {
  return parseScheduledReceipt(await call(actor,"scheduled_note_create_v1", { request_id: requestId, owner_member: binding.owner_member_id, recipient_member: binding.recipient_member_id, ...argsFor(draft,verified) }));
}
export async function editScheduledNote(actor:string,id: string, revision: number, draft: ScheduledDraft, verified: VerifiedTime) {
  return parseScheduledReceipt(await call(actor,"scheduled_note_edit_v1", { note_id: id, expected_revision: revision, ...argsFor(draft,verified) }));
}
export async function transitionScheduledNote(actor:string,id: string, revision: number, action: "cancel" | "publish_now") {
  return parseScheduledReceipt(await call(actor,"scheduled_note_transition_v1", { note_id: id, expected_revision: revision, action }));
}
