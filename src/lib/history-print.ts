// Conservative preparation for the explicit print operation. Inspect still
// image dimensions before DOM decode; animated/unknown formats are never
// silently omitted. Text-only printing remains a separate explicit choice.
import {historyRasterDimensions} from "./history-raster";
export async function printDimensions(blob:Blob):Promise<{width:number;height:number}|null>{
 return historyRasterDimensions(new Uint8Array(await blob.arrayBuffer()),blob.type);
}
type Budget={photos:number;bytes:number;pixels:number};
const DEFAULT_BUDGET:Budget={photos:60,bytes:24*1024*1024,pixels:20_000_000};
export async function prepareHistoryPrint(paths:readonly string[],load:(path:string)=>Promise<Blob|null>,signal:AbortSignal,budget=DEFAULT_BUDGET):Promise<Map<string,Blob>|null>{
 if(paths.length>budget.photos)return null;
 const multiplicity=new Map<string,number>();
 for(const path of paths)multiplicity.set(path,(multiplicity.get(path)??0)+1);
 const unique=[...multiplicity.keys()];
 const photos=new Map<string,Blob>();let bytes=0,pixels=0;
 for(const path of unique){
   if(signal.aborted)throw new DOMException("Cancelado","AbortError");
   const blob=await load(path);
   if(signal.aborted)throw new DOMException("Cancelado","AbortError");
   if(!blob||bytes+blob.size>budget.bytes)return null;
   const size=await printDimensions(blob);
   if(!size||pixels+size.width*size.height*multiplicity.get(path)!>budget.pixels)return null;
   bytes+=blob.size;pixels+=size.width*size.height*multiplicity.get(path)!;photos.set(path,blob);
 }
 return photos;
}
