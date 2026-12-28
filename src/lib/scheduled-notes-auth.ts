// Session-bound transport policy. The bearer is held only in the request
// closure, never in query keys, persistent storage, logs, URLs, or errors.
export type PinnedSession = { actor:string; token:string };
export type PinnedAuth = {
  read():Promise<PinnedSession|null>;
  watch(callback:(session:PinnedSession|null)=>void):()=>void;
};
const same=(a:PinnedSession|null,b:PinnedSession|null)=>
  a===null||b===null ? a===b : a.actor===b.actor&&a.token===b.token;
class PinnedFailure extends Error {}
const authFailure=()=>new PinnedFailure("La sesión cambió. Vuelve a verificar tu cuenta.");
const transportFailure=()=>new PinnedFailure("No se pudo comprobar la operación. Vuelve a intentarlo.");
function validJwtActor(token:string,actor:string):boolean {
  if(token.length>32768||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return false;
  try{
    const middle=token.split(".")[1]??"";
    const base64=middle.replace(/-/g,"+").replace(/_/g,"/");
    const bytes=Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length/4)*4,"=")),c=>c.charCodeAt(0));
    const payload:unknown=JSON.parse(new TextDecoder().decode(bytes));
    return typeof payload==="object"&&payload!==null&&"sub" in payload&&payload.sub===actor;
  }catch{return false;}
}

/** Explicit Authorization is mandatory. A captured JWT is not re-resolved at
 * send-time from the singleton client's ambient session. The service validates
 * its signature; locally we bind sub to the expected account and reject any
 * observed account/token-generation change, even an ABA before response. */
export async function runPinnedScheduledRpc<T>(actor:string,auth:PinnedAuth,
  send:(authorization:string,signal:AbortSignal)=>Promise<T>,external?:AbortSignal):Promise<T>{
  const controller=new AbortController();
  const abort=()=>controller.abort();
  external?.addEventListener("abort",abort,{once:true});
  if(external?.aborted)abort();
  let pinned:PinnedSession|null=null, observed:PinnedSession|null|undefined, changed=false;
  let unsubscribe=()=>{}, settled=false;
  const assertNotChanged=()=>{
    if(changed||controller.signal.aborted)throw authFailure();
  };
  try{
    unsubscribe=auth.watch((session)=>{
      if(settled)return;
      const next=session?{actor:session.actor,token:session.token}:null;
      if((observed!==undefined&&!same(observed,next))||(pinned&&!same(pinned,next))){
        changed=true;abort();
      }
      observed=next;
    });
    assertNotChanged();
    const current=await auth.read();
    assertNotChanged();
    if(!current||current.actor!==actor||!validJwtActor(current.token,actor)||(observed!==undefined&&!same(observed,current)))throw authFailure();
    pinned={actor:current.actor,token:current.token};
    let result:T;
    try{
      result=await send("Bearer "+pinned.token,controller.signal);
    }catch{
      assertNotChanged();
      throw transportFailure();
    }
    assertNotChanged();
    const after=await auth.read();
    assertNotChanged();
    if(!same(pinned,after))throw authFailure();
    return result;
  }catch(error){
    if(error instanceof PinnedFailure)throw error;
    throw transportFailure();
  }finally{
    settled=true;
    try{unsubscribe();}catch{/* No raw auth error escapes request cleanup. */}
    external?.removeEventListener("abort",abort);
    // Clear closure references to token-bearing snapshots once request settles.
    pinned=null;observed=undefined;
  }
}
