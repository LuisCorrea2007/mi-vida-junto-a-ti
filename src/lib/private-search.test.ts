import { expect, it } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { scopePrivateSearch, privateSearchPolicy, purgeSearchScope, isSearchScopeCurrent } from "./private-search";

const ready = { isSuccess: true, isFetchedAfterMount: true, isInvalidated: false, fetchStatus: "idle", data: {coupleId:"c1",partnerId:"b"} } as const;
it("permits only fresh online verified membership, including an explicit solo account", () => {
  expect(scopePrivateSearch("a",ready,true)).toEqual({owner:"a",coupleId:"c1",partnerId:"b"});
  for(const m of [{...ready,isSuccess:false},{...ready,isFetchedAfterMount:false},{...ready,fetchStatus:"fetching"},{...ready,fetchStatus:"paused"},{...ready,data:undefined},{...ready,data:{coupleId:null,partnerId:"b"}}]){
    expect(scopePrivateSearch("a",m,true)).toBeNull();
  }
  expect(scopePrivateSearch("a",ready,false)).toBeNull();
  expect(scopePrivateSearch("",ready,true)).toBeNull();
  expect(scopePrivateSearch("a",{...ready,data:{coupleId:null,partnerId:null}},true)).toEqual({owner:"a",coupleId:null,partnerId:null});
});
it("key and render gate isolate owner, membership, partner, term, and local search", () => {
  const a=scopePrivateSearch("a",ready,true)!;
  const key=privateSearchPolicy(a,"todo","hi","hi");
  expect(key.enabled).toBe(true);
  expect(key.showContent).toBe(true);
  expect(key.key).toEqual(["buscar","private-v2","a","c1","b","hi"]);
  expect(privateSearchPolicy(null,"todo","hi","hi")).toMatchObject({enabled:false,showContent:false});
  expect(privateSearchPolicy(a,"secciones","hi","hi")).toMatchObject({enabled:false,showContent:false});
  expect(privateSearchPolicy(a,"favoritos","hi","hi")).toMatchObject({enabled:true,showContent:true,term:""});
  expect(privateSearchPolicy(a,"todo","new","hi")).toMatchObject({enabled:false,showContent:false});
  expect(privateSearchPolicy({...a,owner:"x"},"todo","hi","hi").key).not.toEqual(key.key);
  expect(privateSearchPolicy({...a,partnerId:null},"todo","hi","hi").key).not.toEqual(key.key);
  expect(privateSearchPolicy({...a,coupleId:"other"},"todo","hi","hi").key).not.toEqual(key.key);
});
it("purges previous and legacy cached search results, preserving unrelated caches", () => {
  const qc=new QueryClient(); const a=scopePrivateSearch("a",ready,true)!;
  const old=privateSearchPolicy(a,"todo","title","title").key;
  const solo=privateSearchPolicy({...a,partnerId:null,coupleId:null},"todo","title","title").key;
  const other=privateSearchPolicy({...a,owner:"x"},"todo","title","title").key;
  qc.setQueryData(old,["old partner title"]);
  qc.setQueryData(solo,["solo title"]);
  qc.setQueryData(other,["other account"]);
  qc.setQueryData(["buscar","legacy"],["legacy"]);
  qc.setQueryData(["notes"],["unrelated"]);
  purgeSearchScope(qc,{...a,partnerId:null,coupleId:null});
  expect(qc.getQueryData(old)).toBeUndefined();
  expect(qc.getQueryData(other)).toBeUndefined();
  expect(qc.getQueryData(["buscar","legacy"])).toBeUndefined();
  expect(qc.getQueryData(solo)).toEqual(["solo title"]);
  purgeSearchScope(qc,null);
  expect(qc.getQueryData(solo)).toBeUndefined();
  expect(qc.getQueryData(["notes"])).toEqual(["unrelated"]);
});
it("revalidation aborts in-flight private content and hides stale result before fresh scope", async()=>{
  const qc=new QueryClient(); const scope=scopePrivateSearch("a",ready,true)!;
  const policy=privateSearchPolicy(scope,"todo","old","old");
  qc.setQueryData(policy.key,["old partner title"]);
  let aborted=0;
  const opts=(current:typeof scope|null)=>{
    const p=privateSearchPolicy(current,"todo","old","old");
    return {...{queryKey:p.key,enabled:p.enabled,retry:false,staleTime:0},queryFn:({signal}:{signal:AbortSignal})=>new Promise<string[]>((_res,reject)=>signal.addEventListener("abort",()=>{aborted++;reject(new Error("abort"));}))};
  };
  const o=new QueryObserver(qc,opts(scope));const stop=o.subscribe(()=>{});
  await Promise.resolve();
  const disabled=privateSearchPolicy(null,"todo","old","old");
  expect(disabled.showContent).toBe(false);
  o.setOptions(opts(null));
  purgeSearchScope(qc,null);
  expect(aborted).toBe(1);
  expect(qc.getQueryData(policy.key)).toBeUndefined();
  expect(o.getCurrentResult().data).toBeUndefined();
  const solo=privateSearchPolicy({...scope,coupleId:null,partnerId:null},"todo","old","old");
  expect(qc.getQueryData(solo.key)).toBeUndefined();
  stop();qc.clear();
});

it("rejects click and request boundaries once membership begins revalidating or changes", async()=>{
 const qc=new QueryClient(),scope=scopePrivateSearch("a",ready,true)!;
 qc.setQueryData(["couple","a"],ready.data);
 expect(isSearchScopeCurrent(qc,scope)).toBe(true);
 const o=new QueryObserver(qc,{queryKey:["couple","a"],staleTime:0,queryFn:({signal})=>new Promise((_res,reject)=>signal.addEventListener("abort",()=>reject(new Error("aborted")),{once:true}))});
 const off=o.subscribe(()=>{});
 expect(isSearchScopeCurrent(qc,scope)).toBe(false);
 off();await qc.cancelQueries({queryKey:["couple","a"]});
 qc.setQueryData(["couple","a"],{coupleId:null,partnerId:null});
 expect(isSearchScopeCurrent(qc,scope)).toBe(false);
 qc.clear();
});

it("invalidated idle membership must hide content and reject click/request scope", async()=>{
 const qc=new QueryClient(), scope=scopePrivateSearch("a",ready,true)!;
 qc.setQueryData(["couple","a"],ready.data);
 expect(isSearchScopeCurrent(qc,scope)).toBe(true);
 await qc.invalidateQueries({queryKey:["couple","a"],refetchType:"none"});
 const state=qc.getQueryState(["couple","a"])!;
 expect(state.status).toBe("success"); expect(state.fetchStatus).toBe("idle");
 expect(state.isInvalidated).toBe(true);
 expect(isSearchScopeCurrent(qc,scope)).toBe(false);
 expect(scopePrivateSearch("a",{...ready,isInvalidated:true},true)).toBeNull();
 qc.clear();
});
