import {photoFileKind} from "./memory-tools";
import {historyRasterDimensions} from "./history-raster";
const aborted=()=>new DOMException("Consulta cancelada","AbortError");
/** Bound bytes before constructing Blob, including missing Content-Length. */
export async function readHistoryImage(response:Response,maximum:number,signal:AbortSignal):Promise<Blob|null>{
  if(signal.aborted)throw aborted();
  if(!response.ok||!Number.isSafeInteger(maximum)||maximum<1||!response.body)return null;
  const advertised=response.headers.get("content-length");
  if(advertised!==null&&Number(advertised)>maximum){await response.body.cancel().catch(()=>{});return null;}
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];
  const cancel=()=>{void reader.cancel().catch(()=>{});};
  signal.addEventListener("abort",cancel,{once:true});
  let size=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(signal.aborted)throw aborted();
      if(done)break;
      if(!value)continue;
      size+=value.byteLength;
      if(size>maximum){await reader.cancel();return null;}
      chunks.push(value);
    }
    if(!size)return null;
    const bytes=new Uint8Array(size);let offset=0;
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    const type=(response.headers.get("content-type")??"").split(";")[0]?.trim()??"";
    const kind=photoFileKind(bytes.subarray(0,32),type==="application/octet-stream"?"":type);
    if(!kind||!historyRasterDimensions(bytes,type==="application/octet-stream"?"":type))return null;
    return new Blob([bytes],{type:kind==="jpeg"?"image/jpeg":"image/"+kind});
  }finally{signal.removeEventListener("abort",cancel);reader.releaseLock();}
}
/** Limit simultaneous private photo downloads, not metadata requests. Queued
 * scopes abort before network dispatch. Active tasks own their AbortSignal. */
export function createHistoryLimiter(maximum:number){
  if(!Number.isSafeInteger(maximum)||maximum<1)throw Error("Límite de fotos inválido");
  let active=0;const queue:(()=>void)[]=[];
  function pump(){while(active<maximum&&queue.length)queue.shift()?.();}
  return function run<T>(task:()=>Promise<T>,signal:AbortSignal):Promise<T>{
    return new Promise((resolve,reject)=>{
      if(signal.aborted){reject(aborted());return;}
      const cancel=()=>{
        const index=queue.indexOf(start);
        if(index>=0){queue.splice(index,1);reject(aborted());}
      };
      function start(){
        signal.removeEventListener("abort",cancel);
        if(signal.aborted){reject(aborted());return;}
        active++;
        Promise.resolve().then(task).then(resolve,reject).finally(()=>{active--;pump();});
      }
      queue.push(start);signal.addEventListener("abort",cancel,{once:true});pump();
    });
  };
}
