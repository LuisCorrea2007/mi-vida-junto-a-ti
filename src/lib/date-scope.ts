export type DateScope = {
  owner: string;
  coupleId: string | null;
  partnerId: string | null;
  memberId: string | null;
  partnerMemberId: string | null;
};
type Member = { id: string; user_id: string; couple_id: string };
const uuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
export function dateScopeFromRows(owner: string, rows: readonly Member[]): DateScope {
  if (
    !uuid(owner) ||
    rows.length > 2 ||
    rows.some((r) => !uuid(r.id) || !uuid(r.user_id) || !uuid(r.couple_id))
  )
    throw Error("Espacio sin verificar");
  const own = rows.find((r) => r.user_id === owner);
  if (!rows.length)
    return { owner, coupleId: null, partnerId: null, memberId: null, partnerMemberId: null };
  if (
    !own ||
    rows.some((r) => r.couple_id !== own.couple_id) ||
    new Set(rows.map((r) => r.user_id)).size !== rows.length ||
    new Set(rows.map((r) => r.id)).size !== rows.length
  )
    throw Error("Espacio sin verificar");
  const partner = rows.find((r) => r.user_id !== owner);
  return {
    owner,
    coupleId: own.couple_id,
    partnerId: partner?.user_id ?? null,
    memberId: own.id,
    partnerMemberId: partner?.id ?? null,
  };
}
export const sameDateScope = (a: DateScope | null, b: DateScope | null) =>
  !!a &&
  !!b &&
  a.owner === b.owner &&
  a.coupleId === b.coupleId &&
  a.partnerId === b.partnerId &&
  a.memberId === b.memberId &&
  a.partnerMemberId === b.partnerMemberId;
export const scopeKey = (s: DateScope) =>
  JSON.stringify([s.owner, s.coupleId, s.partnerId, s.memberId, s.partnerMemberId]);
/** Bearer stays in memory, never included in state, cache keys, logs or storage. */
export function createDateEpoch() {
  let owner: string | null = null,
    token: string | null = null,
    epoch = 0;
  return {
    setBearer(nextOwner: string | null, nextToken: string | null) {
      const changed = owner !== nextOwner || token !== nextToken;
      if (changed) {
        owner = nextOwner;
        token = nextToken;
        epoch++;
      }
      return changed;
    },
    invalidate() {
      epoch++;
    },
    pin(expectedOwner: string) {
      if (!token || owner !== expectedOwner) return null;
      const version = epoch,
        bearer = token;
      return () => epoch === version && owner === expectedOwner && token === bearer;
    },
  };
}

export const DATE_SCOPE_LEASE_MS=10_000;
/** Non-destructive verification of the same exact generation is safe only
 * inside this monotonic lease. A changed/expired scope kills the previous
 * operation epoch explicitly; the caller must invalidate on a true result. */
export function createDateScopeLease(now=()=>performance.now()){
 let active:DateScope|null=null,at=0;
 const current=()=>active&&now()>=at&&now()-at<DATE_SCOPE_LEASE_MS?active:null;
 return {
  current,
  renew(scope:DateScope){
    const changed=active!==null&&(!sameDateScope(scope,active)||!current());
    active=scope;at=now();return changed;
  },
  clear(){active=null;at=0;},
 };
}

/** Retry only the previously requested read, never a calendar mutation or a
 * result produced by the old operation. Scope changes permanently discard it. */
export function createDateReadIntent<T>(){
 let pending:{scope:DateScope;value:T;remaining:number;interrupted:boolean}|null=null;
 const clear=()=>{pending=null;};
 return{
  start(scope:DateScope,value:T){pending={scope,value,remaining:2,interrupted:false};},
  interrupt(){
   if(!pending||pending.interrupted)return false;
   pending.interrupted=true;return true;
  },
  resume(scope:DateScope):{kind:"retry";value:T}|{kind:"exhausted"}|null{
   if(!pending)return null;
   if(!sameDateScope(pending.scope,scope)){clear();return null;}
   if(!pending.interrupted)return null;
   if(!pending.remaining){clear();return {kind:"exhausted"};}
   pending.remaining--;pending.interrupted=false;return {kind:"retry",value:pending.value};
  },
  clear,
 };
}

/** Hard revocation changes the mounted form key even when React coalesces
 * clear/refresh state updates for the same exact membership before a paint. */
export const advanceDateFormGeneration=(generation:number,hard:boolean)=>hard?generation+1:generation;
