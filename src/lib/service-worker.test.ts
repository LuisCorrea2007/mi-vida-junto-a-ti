import { expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
function load(){
 const events=new Map<string,((e:any)=>void)[]>(), stored:string[]=[];
 const self={location:{origin:"https://example.invalid"},addEventListener:(n:string,f:(e:any)=>void)=>events.set(n,[...(events.get(n)||[]),f]),registration:{showNotification:async()=>{}},clients:{matchAll:async()=>[],openWindow:async()=>{},claim:async()=>{}},skipWaiting:()=>{}};
 const cache={put:async(r:any)=>{stored.push(r.url)},match:async()=>undefined};
 const scope={self,URL,Response,fetch:async()=>new Response("<html>synthetic</html>"),caches:{open:async()=>cache,match:cache.match,keys:async()=>[],delete:async()=>true}};
 vm.runInNewContext(readFileSync("public/app-sw.js","utf8"),scope);
 return {events,stored,self};
}
it("one worker has offline and push handlers",()=>{
 const {events}=load();expect(events.has("fetch")).toBe(true);expect(events.has("push")).toBe(true);expect(events.has("notificationclick")).toBe(true);
});
it("does not persist private page navigation",async()=>{
 const {events,stored}=load();let reply:Promise<unknown>|undefined;
 events.get("fetch")![0]!({request:{method:"GET",url:"https://example.invalid/panel",mode:"navigate"},respondWith:(x:Promise<unknown>)=>{reply=x;}});
 await reply;await Promise.resolve();await Promise.resolve();expect(stored).toEqual([]);
});
it("push notifications never navigate to a different origin",async()=>{
 const {events,self}=load();let opened="";self.clients.openWindow=async(url?:string)=>{opened=url||"";};
 let result:Promise<unknown>|undefined;
 events.get("notificationclick")?.[0]?.({notification:{data:{link:"https://external.invalid"},close:()=>{}},waitUntil:(p:Promise<unknown>)=>{result=p;}});
 await result;expect(opened).toBe("https://example.invalid/panel");
});
