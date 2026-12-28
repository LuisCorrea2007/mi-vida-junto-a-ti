import { dehydrate, hydrate, type DehydratedState, type QueryClient } from "@tanstack/react-query";

export const LEGACY_CACHE_KEY = "REACT_QUERY_OFFLINE_CACHE";
export const accountCacheKey = (owner:string) => "ne-private-query-v2:"+owner;
const MAX_AGE = 7*24*60*60*1000;
type Storage = {get:(key:string)=>Promise<unknown>;set:(key:string,value:unknown)=>Promise<unknown>;del:(key:string)=>Promise<unknown>};
type Snapshot = {owner:string;timestamp:number;state:DehydratedState};
function safeSnapshot(value:unknown,owner:string): value is Snapshot {
  if(!value||typeof value!=="object")return false;
  const s=value as Partial<Snapshot>;
  return s.owner===owner && typeof s.timestamp==="number" && s.timestamp<=Date.now()
    && Date.now()-s.timestamp<=MAX_AGE && !!s.state && Array.isArray(s.state.queries) && Array.isArray(s.state.mutations);
}

/** The owner changes synchronously; late IO cannot hydrate or persist as a new user. */
export function createAccountCache(queryClient:QueryClient,storage:Storage,delay=500) {
 let owner:string|null|undefined, generation=0, unsubscribe:(()=>void)|undefined;
 let timer:ReturnType<typeof setTimeout>|undefined, chain=Promise.resolve<unknown>(undefined);
 let dirty=false, disposed=false;
 const stop=()=>{unsubscribe?.();unsubscribe=undefined;if(timer!==undefined)clearTimeout(timer);timer=undefined;dirty=false;};
 const enqueue=(fn:()=>Promise<unknown>)=>{chain=chain.then(fn,fn).catch(()=>undefined);return chain;};
 const persist=()=>{if(!dirty||!owner||disposed)return;dirty=false;const id=owner,epoch=generation;
   const snapshot:Snapshot={owner:id,timestamp:Date.now(),state:dehydrate(queryClient,{shouldDehydrateMutation:()=>false})};
   return enqueue(async()=>{if(!disposed&&owner===id&&generation===epoch)await storage.set(accountCacheKey(id),snapshot);});
 };
 async function setOwner(next:string|null) {
   if(disposed||owner===next)return;
   const previous=owner,epoch=++generation;stop();owner=next;
   // Stop old request subscriptions before clearing. No shared query keys survive an identity transition.
   void queryClient.cancelQueries();queryClient.clear();
   if(previous===undefined)void enqueue(()=>storage.del(LEGACY_CACHE_KEY));
   else if(previous)void enqueue(()=>storage.del(accountCacheKey(previous)));
   if(!next)return;
   let snapshot:unknown;
   try {snapshot=await storage.get(accountCacheKey(next));}catch{snapshot=null;}
   if(disposed||owner!==next||generation!==epoch)return;
   if(safeSnapshot(snapshot,next))hydrate(queryClient,snapshot.state);
   else if(snapshot)void enqueue(()=>storage.del(accountCacheKey(next)));
   unsubscribe=queryClient.getQueryCache().subscribe(()=>{if(owner!==next||generation!==epoch||disposed)return;dirty=true;if(timer!==undefined)clearTimeout(timer);timer=setTimeout(()=>{timer=undefined;void persist();},delay);});
 }
 async function flush(){if(timer!==undefined){clearTimeout(timer);timer=undefined;}await persist();await chain;}
 function dispose(){disposed=true;generation+=1;stop();}
 return {setOwner,flush,dispose};
}
