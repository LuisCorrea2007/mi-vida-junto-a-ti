export type HistoryScope = {actor:string;partnerId:string|null;signature:string;userIds:string[]};
const isUuid=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
type Membership={id:string;user_id:string;couple_id:string};
function membership(raw:unknown):Membership {
  if(!raw||typeof raw!=="object"||!("id" in raw)||!("user_id" in raw)||!("couple_id" in raw)||!isUuid(raw.id)||!isUuid(raw.user_id)||!isUuid(raw.couple_id))throw Error("No se pudo verificar el espacio privado.");
  return {id:raw.id,user_id:raw.user_id,couple_id:raw.couple_id};
}
/** RLS returns only current memberships. Reject inconsistent/overcapacity
 * results rather than infer a partner from an arbitrary first row. */
export function historyScope(actor:string,raw:unknown):HistoryScope {
  if(!isUuid(actor)||!Array.isArray(raw)||raw.length>2)throw Error("No se pudo verificar el espacio privado.");
  const rows=raw.map(membership);
  if(!rows.length)return {actor,partnerId:null,signature:"solo:"+actor,userIds:[actor]};
  const own=rows.find(row=>row.user_id===actor);
  if(!own||new Set(rows.map(row=>row.id)).size!==rows.length||new Set(rows.map(row=>row.user_id)).size!==rows.length||rows.some(row=>row.couple_id!==own.couple_id))throw Error("No se pudo verificar el espacio privado.");
  const partner=rows.find(row=>row.user_id!==actor);
  return {actor,partnerId:partner?.user_id??null,signature:[own.couple_id,own.id,partner?.id??null].join(":"),userIds:partner?[actor,partner.user_id]:[actor]};
}
export const sameHistoryScope=(a:HistoryScope,b:HistoryScope)=>a.actor===b.actor&&a.signature===b.signature&&a.partnerId===b.partnerId;
export function safeHistoryPhotoPath(path:string):boolean {
  if(!path.startsWith("photos/")||path.length>1024||/[\\%:\x00-\x1f\x7f]/.test(path))return false;
  const segments=path.split("/");
  return segments.length>=3&&segments.every(segment=>!!segment&&segment!=="."&&segment!=="..");
}
export function historyStorageUrl(base:string,path:string):string {
  if(!safeHistoryPhotoPath(path))throw Error("Ruta de foto no válida.");
  const url=new URL(base);
  if(url.username||url.password||url.search||url.hash||url.pathname!=="/"||
    (url.protocol!=="https:"&&!(url.protocol==="http:"&&url.hostname==="127.0.0.1")))throw Error("Backend de recuerdos no válido.");
  return url.origin+"/storage/v1/object/media/"+path.split("/").map(encodeURIComponent).join("/");
}

export const HISTORY_SCOPE_LEASE_MS=10_000;
export function historyLeaseFresh(verifiedAt:number|null,now:number):boolean{
 return verifiedAt!==null&&Number.isFinite(verifiedAt)&&Number.isFinite(now)&&now>=verifiedAt&&now-verifiedAt<HISTORY_SCOPE_LEASE_MS;
}
