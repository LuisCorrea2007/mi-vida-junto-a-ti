export const WORKER_INTERVAL=5*60_000;
export const WORKER_RETRY=15_000;
export const WORKER_RECONNECT_MIN=60_000;
export const APP_WORKER="/app-sw.js";
const OPTIONS={scope:"/",updateViaCache:"none"} as const;

/** Root and explicit push setup use the same canonical root registration.
 * Coalesce concurrent registration calls, without caching a rejected promise. */
export function createAppWorkerRegistrar<T>(register:(url:string,options:RegistrationOptions)=>Promise<T>){
 let pending:Promise<T>|null=null;
 return ()=>{
   if(pending)return pending;
   let next:Promise<T>;
   try{next=register(APP_WORKER,OPTIONS);}catch(error){next=Promise.reject(error);}
   pending=next;
   const clear=()=>{if(pending===next)pending=null;};
   void next.then(clear,clear);
   return next;
 };
}

export const registerAppWorker=createAppWorkerRegistrar((url,options)=>
 navigator.serviceWorker.register(url,options),
);

type Reason="launch"|"visible"|"reconnect"|"release";
type WorkerRefreshDeps={
 now:()=>number;
 eligible:()=>boolean;
 register:()=>Promise<{update:()=>Promise<unknown>}>;
};
/** Refresh script, never navigate, clear storage or alter application state.
 * Browser owns the update request. A stalled attempt blocks concurrent work.
 * Reconnect failures get backoff; a verified new release gets an expedited
 * but bounded refresh. Main UI keeps its explicit reload choice. */
export function createWorkerRefresh(deps:WorkerRefreshDeps){
 let pending=false,last=-Infinity,lastSucceeded=false;
 return async(reason:Reason):Promise<boolean>=>{
   if(pending||!deps.eligible())return false;
   const now=deps.now();
   const interval=reason==="release"?WORKER_RETRY:reason==="reconnect"?
     (lastSucceeded?WORKER_RECONNECT_MIN:WORKER_RETRY):(lastSucceeded?WORKER_INTERVAL:WORKER_RETRY);
   if(now-last<interval)return false;
   pending=true;last=now;lastSucceeded=false;
   try{
     const registration=await deps.register();
     if(!deps.eligible())return false;
     await registration.update();
     lastSucceeded=true;
     return true;
   }catch{
     return false;
   }finally{pending=false;}
 };
}
