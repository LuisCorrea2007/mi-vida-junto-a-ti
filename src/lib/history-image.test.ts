import {describe,expect,test} from "bun:test";
import {createHistoryLimiter,readHistoryImage} from "./history-image";
const jpg=new Uint8Array([255,216,255,192,0,11,8,0,100,0,100,1,1,17,0,255,217]);
const response=(bytes:Uint8Array,type="image/jpeg")=>new Response(bytes,{headers:{"content-type":type}});
function defer(){let resolve!:()=>void;const promise=new Promise<void>(r=>resolve=r);return{promise,resolve};}
describe("history image resource bounds",()=>{
 test("accepts raster bytes, rejects bad MIME/magic and size",async()=>{
   expect((await readHistoryImage(response(jpg),20,new AbortController().signal))?.type).toBe("image/jpeg");
   expect(await readHistoryImage(response(jpg,"image/svg+xml"),20,new AbortController().signal)).toBeNull();
   expect(await readHistoryImage(response(Uint8Array.from([255,216,255,192,0,11,8,255,255,255,255,1,1,17,0,255,217])),30,new AbortController().signal)).toBeNull();
   expect(await readHistoryImage(response(jpg),4,new AbortController().signal)).toBeNull();
   expect(await readHistoryImage(new Response(jpg,{headers:{"content-length":"999","content-type":"image/jpeg"}}),20,new AbortController().signal)).toBeNull();
 });
 test("unknown content length streaming aborts bounded overlimit",async()=>{
   let cancelled=false;
   const stream=new ReadableStream<Uint8Array>({pull(controller){controller.enqueue(jpg);},cancel(){cancelled=true;}});
   const result=await readHistoryImage(new Response(stream,{headers:{"content-type":"image/jpeg"}}),10,new AbortController().signal);
   expect(result).toBeNull();expect(cancelled).toBe(true);
 });
 test("limiter caps active tasks and aborts queued work before dispatch",async()=>{
   const limit=createHistoryLimiter(2),a=defer(),b=defer();let started=0;
   const controller=new AbortController();
   const run=(wait:Promise<void>)=>limit(async()=>{started++;await wait;return started;},new AbortController().signal);
   const p1=run(a.promise),p2=run(b.promise);
   const p3=limit(async()=>{started++;return 3;},controller.signal);
   const cancelled=p3.then(()=>false,()=>true);
   await Promise.resolve();expect(started).toBe(2);
   controller.abort();expect(await cancelled).toBe(true);expect(started).toBe(2);
   const p4=limit(async()=>{started++;return 4;},new AbortController().signal);
   a.resolve();await p1;expect(await p4).toBe(4);expect(started).toBe(3);
   b.resolve();await p2;
 });
});
