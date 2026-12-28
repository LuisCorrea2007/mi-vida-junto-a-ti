// Verifies the installed SDK's real per-request override path without network.
// Usage: bun header-contract.mjs /path/to/node_modules/@supabase/supabase-js/dist/index.mjs
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const modulePath=process.argv[2];
if(!modulePath)throw Error("Provide the installed SDK ESM entry; no download is performed");
const {createClient}=await import(pathToFileURL(modulePath).href);
const a="synthetic-A",b="synthetic-B";let ambient=a;const seen=[];
const sdk=createClient("http://127.0.0.1:18765","sb_publishable_synthetic_only",{
 accessToken:async()=>ambient,
 auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
 global:{fetch:async(input,init)=>{
   const headers=new Headers(init?.headers);
   seen.push({a:headers.get("Authorization")==="Bearer "+a,b:headers.get("Authorization")==="Bearer "+b,signal:!!init?.signal});
   return new Response(JSON.stringify({ok:true}),{status:200,headers:{"content-type":"application/json"}});
 }},
});
const controller=new AbortController();
const pinned=sdk.rpc("scheduled_note_binding_v1").setHeader("Authorization","Bearer "+a).abortSignal(controller.signal);
ambient=b; // asynchronous fetchWithAuth obtains B, but explicit header must remain A
assert.equal((await pinned).error,null);
assert.equal((await sdk.rpc("scheduled_note_binding_v1")).error,null);
assert.deepEqual(seen,[{a:true,b:false,signal:true},{a:false,b:true,signal:false}]);
console.log("PASS installed SDK explicit per-RPC Authorization pins A despite ambient B; default control uses B; abort signal forwarded");
