import {photoFileKind} from "./memory-tools";
export const MAX_HISTORY_PIXELS=12_000_000;
const MAX_DIMENSION=8192;
const dimensions=(width:number,height:number)=>Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&width<=MAX_DIMENSION&&height<=MAX_DIMENSION&&width*height<=MAX_HISTORY_PIXELS?{width,height}:null;
const ascii=(bytes:Uint8Array,start:number,length:number)=>String.fromCharCode(...bytes.subarray(start,start+length));
/** Inspect bounded bytes BEFORE creating any browser-decoded image. Unknown or
 * animated formats are deliberately unavailable in history previews; original
 * files remain unchanged and accessible through existing authorized gallery. */
export function historyRasterDimensions(bytes:Uint8Array,mime:string){
 const kind=photoFileKind(bytes,mime);
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(kind==="png"){
   if(bytes.length<45||v.getUint32(8)!==13||v.getUint32(12)!==0x49484452)return null;
   const d=dimensions(v.getUint32(16),v.getUint32(20));if(!d)return null;
   let offset=8;
   while(offset+12<=bytes.length){
     const length=v.getUint32(offset),chunk=v.getUint32(offset+4);
     if(length>bytes.length-offset-12||(offset!==8&&chunk===0x49484452)||chunk===0x6163544c||chunk===0x6663544c||chunk===0x66644154)return null;
     offset+=length+12;
     if(chunk===0x49454e44)return length===0&&offset===bytes.length?d:null;
   }
   return null;
 }
 if(kind==="jpeg"){
   let offset=2,frame:{width:number;height:number}|null=null;
   // Walk all marker segments and entropy scans, not only the first SOF:
   // a malformed later frame cannot bypass the first dimension check.
   while(offset+2<=bytes.length){
     if(bytes[offset++]!==255)return null;
     while(offset<bytes.length&&bytes[offset]===255)offset++;
     const marker=bytes[offset++];
     if(marker===0xd9)return offset===bytes.length?frame:null;
     if(offset+2>bytes.length||marker===0xd8||marker===0||marker===undefined)return null;
     const length=v.getUint16(offset);
     if(length<2||offset+length>bytes.length)return null;
     if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){
       if(frame||![0xc0,0xc1,0xc2].includes(marker)||length<8)return null;
       frame=dimensions(v.getUint16(offset+5),v.getUint16(offset+3));
       if(!frame)return null;
     }
     offset+=length;
     if(marker===0xda){
       if(!frame)return null;
       // Entropy stuffing FF00 and restart markers are not segments.
       while(offset<bytes.length){
         if(bytes[offset]!==255){offset++;continue;}
         const start=offset;
         while(offset<bytes.length&&bytes[offset]===255)offset++;
         const next=bytes[offset];
         if(next===0||next!==undefined&&next>=0xd0&&next<=0xd7){offset++;continue;}
         offset=start;break;
       }
     }
   }
   return null;
 }
 if(kind==="webp"){
   if(bytes.length<20||v.getUint32(4,true)!==bytes.length-8)return null;
   let offset=12,canvas:{width:number;height:number}|null=null,frame:{width:number;height:number}|null=null;
   while(offset+8<=bytes.length){
     const chunk=ascii(bytes,offset,4),length=v.getUint32(offset+4,true),start=offset+8;
     if(length>bytes.length-start||chunk==="ANIM"||chunk==="ANMF")return null;
     if(chunk==="VP8X"){
       if(canvas||length!==10||(bytes[start]!&0xc3))return null;
       const u24=(a:number)=>bytes[a]!|(bytes[a+1]!<<8)|(bytes[a+2]!<<16);
       canvas=dimensions(u24(start+4)+1,u24(start+7)+1);if(!canvas)return null;
     }else if(chunk==="VP8 "){
       if(frame||length<10||(bytes[start]!&1)||bytes[start+3]!==0x9d||bytes[start+4]!==1||bytes[start+5]!==0x2a)return null;
       frame=dimensions(v.getUint16(start+6,true)&0x3fff,v.getUint16(start+8,true)&0x3fff);if(!frame)return null;
     }else if(chunk==="VP8L"){
       if(frame||length<5||bytes[start]!==0x2f)return null;
       const packed=v.getUint32(start+1,true);
       if(packed>>>29)return null;
       frame=dimensions((packed&0x3fff)+1,((packed>>>14)&0x3fff)+1);if(!frame)return null;
     }
     offset=start+length+(length&1);
   }
   return frame&&offset===bytes.length&&(!canvas||(canvas.width===frame.width&&canvas.height===frame.height))?frame:null;
 }
 return null;
}
export type PreviewDecoder=(blob:Blob,width:number,height:number)=>Promise<Blob|null>;
export async function prepareHistoryPreview(blob:Blob,decode:PreviewDecoder,signal:AbortSignal):Promise<Blob|null>{
 if(signal.aborted)return null;
 const d=historyRasterDimensions(new Uint8Array(await blob.arrayBuffer()),blob.type);
 if(!d||signal.aborted)return null;
 const scale=Math.min(1,768/Math.max(d.width,d.height));
 const output=await decode(blob,Math.max(1,Math.round(d.width*scale)),Math.max(1,Math.round(d.height*scale)));
 return !signal.aborted&&output&&output.size<=2*1024*1024?output:null;
}
