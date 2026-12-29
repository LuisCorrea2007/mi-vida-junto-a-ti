import {expect,test} from "bun:test";
import {historyRasterDimensions,MAX_HISTORY_PIXELS,prepareHistoryPreview} from "./history-raster";
const jpeg=(w:number,h:number)=>Uint8Array.from([255,216,255,192,0,11,8,h>>8,h&255,w>>8,w&255,1,1,17,0,255,217]);
function png(w:number,h:number,animated=false){
 const bytes=new Uint8Array(animated?65:45),v=new DataView(bytes.buffer);
 bytes.set([137,80,78,71,13,10,26,10]);v.setUint32(8,13);v.setUint32(12,0x49484452);v.setUint32(16,w);v.setUint32(20,h);
 if(animated){v.setUint32(33,8);v.setUint32(37,0x6163544c);v.setUint32(57,0x49454e44);}else v.setUint32(37,0x49454e44);
 return bytes;
}
test("static raster dimensions validated before decode; tiny hostile huge headers rejected",()=>{
 expect(historyRasterDimensions(jpeg(100,200),"image/jpeg")).toEqual({width:100,height:200});
 expect(historyRasterDimensions(png(100,200),"image/png")).toEqual({width:100,height:200});
 expect(historyRasterDimensions(jpeg(8192,8192),"image/jpeg")).toBeNull();
 expect(historyRasterDimensions(png(65535,65535),"image/png")).toBeNull();
 expect(historyRasterDimensions(png(MAX_HISTORY_PIXELS,1),"image/png")).toBeNull();
 expect(historyRasterDimensions(png(10,10,true),"image/png")).toBeNull();
 expect(historyRasterDimensions(new TextEncoder().encode("GIF89a"),"image/gif")).toBeNull();
 expect(historyRasterDimensions(jpeg(0,100),"image/jpeg")).toBeNull();
});
test("rejected photo never reaches decoder, preview resize constraint is explicit",async()=>{
 let calls=0;
 const decode=async(_blob:Blob,w:number,h:number)=>{calls++;expect([w,h]).toEqual([768,384]);return new Blob(["preview"],{type:"image/webp"});};
 expect(await prepareHistoryPreview(new Blob([jpeg(8192,8192)],{type:"image/jpeg"}),decode,new AbortController().signal)).toBeNull();
 expect(await prepareHistoryPreview(new Blob([png(20,20,true)],{type:"image/png"}),decode,new AbortController().signal)).toBeNull();
 expect(calls).toBe(0);
 expect(await prepareHistoryPreview(new Blob([jpeg(2000,1000)],{type:"image/jpeg"}),decode,new AbortController().signal)).not.toBeNull();
 expect(calls).toBe(1);
});

test("rejects a second oversized JPEG frame and WebP animation or huge static header",()=>{
 const first=jpeg(10,10),second=jpeg(65535,65535);
 const multi=new Uint8Array([...first.subarray(0,first.length-2),...second.subarray(2)]);
 expect(historyRasterDimensions(multi,"image/jpeg")).toBeNull();
 const webp=(w:number,h:number)=>{const b=new Uint8Array(30),v=new DataView(b.buffer);b.set(new TextEncoder().encode("RIFF"));v.setUint32(4,22,true);b.set(new TextEncoder().encode("WEBPVP8 "),8);v.setUint32(16,10,true);b.set([0x9d,1,0x2a],23);v.setUint16(26,w,true);v.setUint16(28,h,true);return b;};
 expect(historyRasterDimensions(webp(100,200),"image/webp")).toEqual({width:100,height:200});
 expect(historyRasterDimensions(webp(8192,8192),"image/webp")).toBeNull();
 const a=webp(100,200);a.set(new TextEncoder().encode("ANIM"),12);expect(historyRasterDimensions(a,"image/webp")).toBeNull();
});
