import { describe, it, expect } from "bun:test";
import { QueryClient, dehydrate } from "@tanstack/react-query";
import { createAccountCache, accountCacheKey, LEGACY_CACHE_KEY } from "./account-cache";

const makeStore = () => {
 const data = new Map<string, unknown>();
 return {data, get: async (k:string)=>data.get(k), set: async (k:string,v:unknown)=>{data.set(k,v);}, del: async(k:string)=>{data.delete(k);}};
};
describe("private query cache",()=>{
 it("clears legacy storage and does not restore a different identity",async()=>{
  const s=makeStore(), previous=new QueryClient(), client=new QueryClient();
  previous.setQueryData(["notes"],[{text:"synthetic A"}]);
  s.data.set(LEGACY_CACHE_KEY,{clientState:dehydrate(previous),timestamp:Date.now()});
  s.data.set(accountCacheKey("A"),{owner:"A",timestamp:Date.now(),state:dehydrate(previous)});
  const c=createAccountCache(client,s,0);
  await c.setOwner("B");
  expect(client.getQueryData(["notes"])).toBeUndefined();
  expect(s.data.has(LEGACY_CACHE_KEY)).toBe(false);
  c.dispose();
 });
 it("restores only its own snapshot and deletes on logout without leaking stale writes",async()=>{
  const s=makeStore(), client=new QueryClient(), c=createAccountCache(client,s,0);
  await c.setOwner("A");client.setQueryData(["notes"],["QA A"]);
  await c.flush();expect(s.data.has(accountCacheKey("A"))).toBe(true);
  c.dispose();
  const second=new QueryClient(), d=createAccountCache(second,s,0);
  await d.setOwner("A");expect(second.getQueryData(["notes"])).toEqual(["QA A"]);
  second.setQueryData(["notes"],["queued"]);await d.setOwner(null);
  await d.flush();expect(second.getQueryData(["notes"])).toBeUndefined();
  expect(s.data.has(accountCacheKey("A"))).toBe(false);
  await d.setOwner("B");expect(second.getQueryData(["notes"])).toBeUndefined();
  d.dispose();
 });
 it("ignores delayed restoration after ownership changes",async()=>{
  const s=makeStore(), old=new QueryClient(), client=new QueryClient();
  old.setQueryData(["notes"],["QA A"]);
  let release:(v:unknown)=>void=()=>{};
  const slow={...s,get:async(k:string)=>k===accountCacheKey("A")?new Promise(r=>{release=r}):s.get(k)};
  const c=createAccountCache(client,slow,0);
  const a=c.setOwner("A");await Promise.resolve();await Promise.resolve();
  const b=c.setOwner("B");release({owner:"A",timestamp:Date.now(),state:dehydrate(old)});
  await Promise.all([a,b]);expect(client.getQueryData(["notes"])).toBeUndefined();c.dispose();
 });
});
