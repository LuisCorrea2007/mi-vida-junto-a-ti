import { describe, expect, test } from "bun:test";
import { runPinnedScheduledRpc, type PinnedSession } from "./scheduled-notes-auth";
const a="11111111-1111-4111-8111-111111111111",b="22222222-2222-4222-8222-222222222222";
const segment=(value:unknown)=>btoa(JSON.stringify(value)).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
const token=(actor:string,marker:string)=>[segment({alg:"none"}),segment({sub:actor,marker}),"synthetic"].join(".");
const sa={actor:a,token:token(a,"a")}, sb={actor:b,token:token(b,"b")};
function mock(initial:PinnedSession|null=sa){
 let current=initial, listener:((s:PinnedSession|null)=>void)|undefined;
 return {
   read:async()=>current,
   watch:(callback:(s:PinnedSession|null)=>void)=>{listener=callback;return()=>{listener=undefined;};},
   switch:(session:PinnedSession|null)=>{current=session;listener?.(session);},
   silentSwitch:(session:PinnedSession|null)=>{current=session;},
   watching:()=>!!listener,
 };
}
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return{promise,resolve};}
describe("scheduled RPC exact bearer and session epoch",()=>{
 test("pins one bearer even if ambient session changes before network dispatch",async()=>{
   const auth=mock();
   const sent=deferred<void>(),release=deferred<void>();
   const work=runPinnedScheduledRpc(a,auth,async(header,signal)=>{
     auth.silentSwitch(sb); // transport's ambient default is now wrong account
     sent.resolve();
     await release.promise;
     // Actual mock request sees only pinned header, never ambient token.
     return {owner:header==="Bearer "+sa.token?a:b};
   });
   await sent.promise;auth.silentSwitch(sa);release.resolve();
   expect(await work).toEqual({owner:a});expect(auth.watching()).toBe(false);
 });
 test("A→B→A events abort and reject a late result even if token equals original on return",async()=>{
   const auth=mock();const started=deferred<void>(),finish=deferred<void>();
   let aborted=false;
   const work=runPinnedScheduledRpc(a,auth,async(header,signal)=>{
     expect(header==="Bearer "+sa.token).toBe(true);
     started.resolve();await finish.promise;aborted=signal.aborted;
     return {body:"wrong/late response must not be returned"};
   });
   const rejected=work.then(()=>false,()=>true);
   await started.promise;auth.switch(sb);auth.switch(sa);finish.resolve();
   expect(await rejected).toBe(true);expect(aborted).toBe(true);expect(auth.watching()).toBe(false);
 });
 test("different token same actor or silent account change after response rejects",async()=>{
   const auth=mock();
   await expect(runPinnedScheduledRpc(a,auth,async()=>{auth.silentSwitch({actor:a,token:token(a,"new")});return 7;})).rejects.toThrow();
   auth.silentSwitch(sa);
   await expect(runPinnedScheduledRpc(a,auth,async()=>{auth.silentSwitch(sb);return 8;})).rejects.toThrow();
 });
 test("external abort prevents dispatch or discards late response and unsubscribes",async()=>{
   const auth=mock();const canceled=new AbortController();canceled.abort();let sends=0;
   await expect(runPinnedScheduledRpc(a,auth,async()=>{sends++;return 1;},canceled.signal)).rejects.toThrow();
   expect(sends).toBe(0);
   const controller=new AbortController(),started=deferred<void>(),finish=deferred<void>();
   const work=runPinnedScheduledRpc(a,auth,async(_header,signal)=>{started.resolve();await finish.promise;expect(signal.aborted).toBe(true);return "late";},controller.signal);
   const rejected=work.then(()=>false,()=>true);await started.promise;controller.abort();finish.resolve();
   expect(await rejected).toBe(true);expect(auth.watching()).toBe(false);
 });
 test("session user mismatch, JWT subject mismatch, malformed token fail before transport",async()=>{
   for(const session of [sb,{actor:a,token:sb.token},{actor:a,token:"not-a-jwt"},null]){
     const auth=mock(session);let sent=false;
     await expect(runPinnedScheduledRpc(a,auth,async()=>{sent=true;return true;})).rejects.toThrow();
     expect(sent).toBe(false);expect(auth.watching()).toBe(false);
   }
 });
 test("INITIAL_SESSION same identity does not spuriously invalidate; token never included in error",async()=>{
   const auth=mock();const result=await runPinnedScheduledRpc(a,auth,async()=>{auth.switch(sa);return "safe";});
   expect(result).toBe("safe");
   await expect(runPinnedScheduledRpc(a,auth,async()=>{throw Error(sa.token);})).rejects.toThrow("No se pudo comprobar la operación");
 });
});
