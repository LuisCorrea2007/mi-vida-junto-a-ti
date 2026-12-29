import {expect,test} from "bun:test";
import {createAppWorkerRegistrar,createWorkerRefresh,WORKER_INTERVAL,WORKER_RETRY} from "./worker-update";
test("all callers register canonical root worker without script HTTP cache; coalesce pending registration",async()=>{
 const calls:unknown[][]=[];let resolve!:(value:{id:number})=>void;
 const register=createAppWorkerRegistrar(async(...args)=>{
   calls.push(args);return new Promise<{id:number}>(r=>{resolve=r;});
 });
 const one=register(),two=register();
 expect(one).toBe(two);
 expect(calls).toEqual([["/app-sw.js",{scope:"/",updateViaCache:"none"}]]);
 resolve({id:1});expect(await one).toEqual({id:1});
 const later=register();expect(calls.length).toBe(2);resolve({id:2});expect(await later).toEqual({id:2});
});
test("registration failure does not poison subsequent root or push registration",async()=>{
 let n=0;const register=createAppWorkerRegistrar(async()=>{if(++n===1)throw Error("offline fixture");return{name:"worker"};});
 await expect(register()).rejects.toThrow();
 expect(await register()).toEqual({name:"worker"});expect(n).toBe(2);
});
test("launch and visible updates bounded, concurrent triggers coalesce without reload or storage access",async()=>{
 let now=0,eligible=true,registrations=0,updates=0,finish!:()=>void;
 const refresh=createWorkerRefresh({now:()=>now,eligible:()=>eligible,register:async()=>{registrations++;return{update:async()=>{updates++;await new Promise<void>(r=>{finish=r;});}}}});
 const initial=refresh("launch");await Promise.resolve();
 expect(await refresh("release")).toBe(false);
 expect(registrations).toBe(1);expect(updates).toBe(1);finish();expect(await initial).toBe(true);
 now=WORKER_INTERVAL-1;expect(await refresh("visible")).toBe(false);
 eligible=false;now=WORKER_INTERVAL;expect(await refresh("visible")).toBe(false);
 eligible=true;const second=refresh("visible");await Promise.resolve();finish();expect(await second).toBe(true);
 expect(registrations).toBe(2);expect(updates).toBe(2);
});
test("reconnect after failed update and changed-release signal use bounded backoff; hidden/offline ignored",async()=>{
 let now=0,eligible=true,calls=0;
 const refresh=createWorkerRefresh({now:()=>now,eligible:()=>eligible,register:async()=>({update:async()=>{if(++calls===1)throw Error("offline");}})});
 expect(await refresh("launch")).toBe(false);
 now=WORKER_RETRY-1;expect(await refresh("reconnect")).toBe(false);
 now=WORKER_RETRY;expect(await refresh("reconnect")).toBe(true);
 now+=WORKER_RETRY;expect(await refresh("reconnect")).toBe(false);
 expect(await refresh("release")).toBe(true);
 expect(await refresh("release")).toBe(false);
 eligible=false;now+=WORKER_INTERVAL;expect(await refresh("visible")).toBe(false);
 expect(calls).toBe(3);
});

import {readFileSync} from "node:fs";
test("both app launch and push use one fresh canonical registration; serving rules forbid stale worker scripts",()=>{
 const root=readFileSync("src/routes/__root.tsx","utf8"),push=readFileSync("src/lib/notify.ts","utf8"),headers=readFileSync("public/_headers","utf8");
 expect(root).toContain('refreshWorker?.("launch")');
 expect(root).toContain('refreshWorker?.("release")');
 expect(root).not.toContain("navigator.serviceWorker.register(");
 expect(push).toContain("return registerAppWorker()");
 expect(push).not.toContain("navigator.serviceWorker.register(");
 for(const path of ["/app-sw.js","/push-sw.js"])expect(headers).toContain(path+"\n  Cache-Control: no-cache, no-store, must-revalidate, max-age=0");
});

test("an ordinary visibility return can retry failed/hidden launch only after backoff",async()=>{
 let now=0,eligible=true,attempts=0;
 const refresh=createWorkerRefresh({now:()=>now,eligible:()=>eligible,register:async()=>{attempts++;return{update:async()=>{if(attempts===1)throw Error("offline");}};}});
 expect(await refresh("launch")).toBe(false);
 now=WORKER_RETRY-1;expect(await refresh("visible")).toBe(false);
 now=WORKER_RETRY;expect(await refresh("visible")).toBe(true);
 expect(attempts).toBe(2);
});
