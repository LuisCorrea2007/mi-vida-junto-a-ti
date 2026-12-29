import {expect,test} from "bun:test";
import {printDimensions,prepareHistoryPrint} from "./history-print";
const jpg=(w:number,h:number)=>new Blob([Uint8Array.from([255,216,255,192,0,11,8,h>>8,h&255,w>>8,w&255,1,1,17,0,255,217])],{type:"image/jpeg"});
const signal=new AbortController().signal;
test("bounds dimension headers without decoding arbitrary large images",async()=>{
 expect(await printDimensions(jpg(100,200))).toEqual({width:100,height:200});
 expect(await printDimensions(jpg(0,200))).toBeNull();
 expect(await printDimensions(new Blob(["GIF89a"],{type:"image/gif"}))).toBeNull();
});
test("prepares complete bounded unique photo set, never silently omits an image",async()=>{
 let calls=0;
 const load=async()=>{calls++;return jpg(100,100);};
 const result=await prepareHistoryPrint(["a","a","b"],load,signal,{photos:3,bytes:100,pixels:30000});
 expect(result?.size).toBe(2);expect(calls).toBe(2);
 expect(await prepareHistoryPrint(["a","b"],load,signal,{photos:1,bytes:100,pixels:20000})).toBeNull();
 expect(await prepareHistoryPrint(["a"],async()=>null,signal)).toBeNull();
 expect(await prepareHistoryPrint(["a"],async()=>jpg(100,100),signal,{photos:2,bytes:100,pixels:99})).toBeNull();
 expect(await prepareHistoryPrint(["a"],async()=>jpg(100,100),signal,{photos:2,bytes:4,pixels:20000})).toBeNull();
});

test("duplicated file paths cannot bypass rendered photo count or pixel budget",async()=>{
 let calls=0;
 const load=async()=>{calls++;return jpg(100,100);};
 expect(await prepareHistoryPrint(Array(61).fill("same"),load,signal)).toBeNull();
 expect(calls).toBe(0);
 expect(await prepareHistoryPrint(["same","same"],load,signal,{photos:2,bytes:100,pixels:15000})).toBeNull();
 expect(calls).toBe(1);
});
