import { useEffect, useRef, useState } from "react";
import { useQuery,useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { runPinnedScheduledRpc, type PinnedSession } from "./scheduled-notes-auth";
import { historyScope, historyStorageUrl, safeHistoryPhotoPath, sameHistoryScope,historyLeaseFresh,HISTORY_SCOPE_LEASE_MS, type HistoryScope } from "./history-scope";
import { createHistoryLimiter, readHistoryImage } from "./history-image";
import {prepareHistoryPreview} from "./history-raster";

// Reuse the audited session-generation + explicit bearer policy of scheduled
// notes. No second auth client, token storage or ambient credential TOCTOU.
function snapshot(session:{user:{id:string};access_token:string}|null):PinnedSession|null {
  return session?{actor:session.user.id,token:session.access_token}:null;
}
const auth={
  async read(){const {data,error}=await supabase.auth.getSession();return error?null:snapshot(data.session);},
  watch(callback:(session:PinnedSession|null)=>void){
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>callback(snapshot(session)));
    return ()=>subscription.unsubscribe();
  },
};
export function withHistorySession<T>(actor:string,run:(authorization:string,signal:AbortSignal)=>Promise<T>,signal?:AbortSignal){
  return runPinnedScheduledRpc(actor,auth,run,signal);
}
export async function readHistoryScope(actor:string,authorization:string,signal:AbortSignal):Promise<HistoryScope>{
  const controller=new AbortController();
  const abort=()=>controller.abort();
  signal.addEventListener("abort",abort,{once:true});
  if(signal.aborted)abort();
  const timeout=setTimeout(abort,7000);
  try{
    const {data,error}=await supabase.from("couple_members").select("id,user_id,couple_id")
      .limit(3).setHeader("Authorization",authorization).abortSignal(controller.signal);
    if(error||controller.signal.aborted)throw Error("No se pudo verificar el espacio privado.");
    return historyScope(actor,data);
  }finally{clearTimeout(timeout);signal.removeEventListener("abort",abort);}
}
export function useHistoryScope(actor?:string){
  const qc=useQueryClient();
  const [network,setNetwork]=useState({available:false,epoch:0});
  const [sessionEpoch,setSessionEpoch]=useState(0);
  useEffect(()=>{
    let previous:PinnedSession|null|undefined;
    return auth.watch(session=>{
      if(previous!==undefined&&(previous?.actor!==session?.actor||previous?.token!==session?.token))setSessionEpoch(value=>value+1);
      previous=session;
    });
  },[]);
  useEffect(()=>{
    const update=()=>{
      const available=navigator.onLine&&document.visibilityState==="visible";
      setNetwork(previous=>previous.available===available?previous:{available,epoch:previous.epoch+1});
    };
    update();
    window.addEventListener("online",update);window.addEventListener("offline",update);
    document.addEventListener("visibilitychange",update);
    return()=>{window.removeEventListener("online",update);window.removeEventListener("offline",update);document.removeEventListener("visibilitychange",update);};
  },[]);
  const key=["couple","history",actor,network.epoch,sessionEpoch];
  const keyId=JSON.stringify(key);
  const lease=useRef<{key:string;updated:number;at:number|null}>({key:"",updated:0,at:null});
  const [,leaseChanged]=useState(0);
  const query=useQuery({
    queryKey:key,
    enabled:!!actor&&network.available,staleTime:0,gcTime:0,retry:0,refetchInterval:network.available?8000:false,refetchIntervalInBackground:false,
    refetchOnMount:"always",refetchOnWindowFocus:"always",refetchOnReconnect:"always",
    queryFn:({signal})=>withHistorySession(actor!, (authorization,requestSignal)=>readHistoryScope(actor!,authorization,requestSignal),signal),
  });
  // A periodic same-generation check does not churn already verified views.
  // The monotonic lease expires independently of a stalled network request.
  if(lease.current.key!==keyId)lease.current={key:keyId,updated:0,at:null};
  if(query.isSuccess&&query.dataUpdatedAt&&lease.current.updated!==query.dataUpdatedAt)
    lease.current={key:keyId,updated:query.dataUpdatedAt,at:performance.now()};
  useEffect(()=>{
    if(lease.current.at===null)return;
    const delay=Math.max(0,HISTORY_SCOPE_LEASE_MS-(performance.now()-lease.current.at));
    const timer=setTimeout(()=>leaseChanged(n=>n+1),delay+1);
    return()=>clearTimeout(timer);
  },[keyId,query.dataUpdatedAt]);
  return {...query,networkAvailable:network.available,historyVerified:network.available&&query.isSuccess&&query.isFetchedAfterMount&&query.fetchStatus!=="paused"&&!qc.getQueryState(key)?.isInvalidated&&historyLeaseFresh(lease.current.at,performance.now())};
}
const PHOTO_LIMIT=10*1024*1024;
const photoLimit=createHistoryLimiter(3);
const previewLimit=createHistoryLimiter(2);
async function decodePreview(blob:Blob,_width:number,_height:number):Promise<Blob|null>{
  if(typeof createImageBitmap==="undefined")return null;
  const bitmap=await createImageBitmap(blob);
  const canvas=document.createElement("canvas");
  const scale=Math.min(1,768/Math.max(bitmap.width,bitmap.height));
  // Browser may apply EXIF rotation; retain actual decoded aspect ratio.
  canvas.width=Math.max(1,Math.min(768,Math.round(bitmap.width*scale)));
  canvas.height=Math.max(1,Math.min(768,Math.round(bitmap.height*scale)));
  try{if(bitmap.width*bitmap.height>12_000_000)return null;const ctx=canvas.getContext("2d");if(!ctx)return null;ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);return await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/webp",0.82));}
  finally{bitmap.close();canvas.width=canvas.height=0;}
}
/** Actual private authenticated storage GET. Exact configured backend only,
 * no signed URL handed to another origin, no disk cache, no redirects.
 * Exact generation is rechecked before returning bytes to any preview. */
export async function fetchHistoryPhoto(path:string,authorization:string,signal:AbortSignal):Promise<Blob|null>{
  if(!safeHistoryPhotoPath(path))return null;
  const base=import.meta.env["VITE_SUPABASE_URL"];
  const key=import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if(typeof base!=="string"||typeof key!=="string"||!key)return null;
  return photoLimit(async()=>{
    const response=await fetch(historyStorageUrl(base,path),{
      headers:{Authorization:authorization,apikey:key},
      cache:"no-store",credentials:"omit",redirect:"error",signal,
    });
    return readHistoryImage(response,PHOTO_LIMIT,signal);
  },signal);
}
/** Shared in-memory query per verified actor/generation/path; lazy callers
 * never start a request for unseen images. Object URL belongs to observer
 * and is revoked on data/scope/unmount. No hour-long signed URL cache. */
export function useHistoryPhoto(scope:HistoryScope,path:string|null,enabled:boolean){
  const active=enabled&&!!path&&safeHistoryPhotoPath(path);
  const query=useQuery({
    queryKey:["history-photo",scope.actor,scope.signature,active?path:null],
    enabled:active,staleTime:30_000,gcTime:0,retry:0,
    queryFn:({signal})=>withHistorySession(scope.actor,async(authorization,requestSignal)=>{
      const preview=await previewLimit(async()=>{
        const bytes=await fetchHistoryPhoto(path!,authorization,requestSignal);
        return bytes?prepareHistoryPreview(bytes,decodePreview,requestSignal):null;
      },requestSignal);
      const current=await readHistoryScope(scope.actor,authorization,requestSignal);
      if(!sameHistoryScope(scope,current))throw Error("El vínculo cambió.");
      return preview;
    },signal),
  });
  const data=active&&query.isSuccess&&!query.isError?query.data:null;
  const [image,setImage]=useState<{blob:Blob;url:string}|null>(null);
  useEffect(()=>{
    if(!data){setImage(null);return;}
    const url=URL.createObjectURL(data);
    setImage({blob:data,url});
    return()=>URL.revokeObjectURL(url);
  },[data]);
  return {url:data&&image?.blob===data?image.url:null,unavailable:active&&(query.isError||(query.isSuccess&&!query.data))};
}
