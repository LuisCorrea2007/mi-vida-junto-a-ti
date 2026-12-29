import { expect, test } from "bun:test";
import { dateScopeFromRows, sameDateScope, createDateEpoch } from "./date-scope";
const id = (n: number) => "aaaaaaaa-aaaa-4aaa-8aaa-" + String(n).padStart(12, "0");
const a = id(1),
  b = id(2),
  c = id(3),
  rows = [
    { id: id(4), user_id: a, couple_id: c },
    { id: id(5), user_id: b, couple_id: c },
  ];
test("strict generations preserve same pair only while both membership row ids match", () => {
  const old = dateScopeFromRows(a, rows);
  expect(old).toMatchObject({
    owner: a,
    coupleId: c,
    partnerId: b,
    memberId: id(4),
    partnerMemberId: id(5),
  });
  expect(sameDateScope(old, dateScopeFromRows(a, [...rows].reverse()))).toBe(true);
  expect(sameDateScope(old, dateScopeFromRows(a, [rows[0]!, { ...rows[1]!, id: id(6) }]))).toBe(
    false,
  );
  expect(sameDateScope(old, dateScopeFromRows(a, [rows[0]!]))).toBe(false);
  expect(dateScopeFromRows(a, [])).toEqual({
    owner: a,
    coupleId: null,
    partnerId: null,
    memberId: null,
    partnerMemberId: null,
  });
  for (const bad of [
    [rows[1]!],
    [...rows, { id: id(7), user_id: id(8), couple_id: c }],
    [...rows, { ...rows[0]! }],
    [rows[0]!, { ...rows[1]!, couple_id: id(9) }],
    [rows[0]!, { ...rows[1]!, id: "bad" }],
  ])
    expect(() => dateScopeFromRows(a, bad)).toThrow();
});
test("operation epoch and bearer prevent stale AJAX after invalidation, offline and account ABA", async () => {
  const gate = createDateEpoch();
  gate.setBearer(a, "token-A");
  const first = gate.pin(a)!;
  expect(first()).toBe(true);
  let resume!: () => void;
  const deferred = new Promise<void>((r) => {
    resume = r;
  }).then(() => first());
  gate.invalidate();
  gate.setBearer(a, "token-A");
  resume();
  expect(await deferred).toBe(false);
  const second = gate.pin(a)!;
  gate.setBearer(b, "token-B");
  gate.setBearer(a, "token-A");
  expect(second()).toBe(false);
  const third = gate.pin(a)!;
  gate.setBearer(a, "refreshed");
  expect(third()).toBe(false);
  expect(gate.pin(b)).toBeNull();
  expect(gate.pin(a)!()).toBe(true);
  gate.setBearer(null, null);
  expect(gate.pin(a)).toBeNull();
});

import {createDateScopeLease,DATE_SCOPE_LEASE_MS} from "./date-scope";
test("ordinary exact-generation verification renews the bounded lease without invalidating a permitted operation",()=>{
 let now=100;
 const lease=createDateScopeLease(()=>now);
 const old=dateScopeFromRows(a,rows),matched=dateScopeFromRows(a,[...rows].reverse()),changed=dateScopeFromRows(a,[rows[0]!]);
 expect(lease.current()).toBeNull();
 expect(lease.renew(old)).toBe(false);
 const gate=createDateEpoch();gate.setBearer(a,"A");const pinned=gate.pin(a)!;
 const current=()=>pinned()&&sameDateScope(lease.current(),old);
 expect(current()).toBe(true);
 now+=8000;
 expect(lease.renew(matched)).toBe(false);
 expect(current()).toBe(true);
 now+=DATE_SCOPE_LEASE_MS-1;expect(current()).toBe(true);
 now++;expect(current()).toBe(false);
 expect(lease.renew(changed)).toBe(true);gate.invalidate();
 expect(current()).toBe(false);
 expect(sameDateScope(lease.current(),changed)).toBe(true);
 lease.clear();expect(lease.current()).toBeNull();
});

import {createDateReadIntent} from "./date-scope";
test("explicit read may restart at most twice only in the same verified generation, never resume cancelled or changed intent",()=>{
 const scope=dateScopeFromRows(a,rows),changed=dateScopeFromRows(a,[rows[0]!]);
 const intent=createDateReadIntent<{preference:string}>();
 expect(intent.resume(scope)).toBeNull();
 intent.start(scope,{preference:"home"});expect(intent.interrupt()).toBe(true);
 expect(intent.interrupt()).toBe(false);
 expect(intent.resume(scope)).toEqual({kind:"retry",value:{preference:"home"}});
 expect(intent.resume(scope)).toBeNull();
 expect(intent.interrupt()).toBe(true);expect(intent.resume(scope)?.kind).toBe("retry");
 expect(intent.interrupt()).toBe(true);expect(intent.resume(scope)?.kind).toBe("exhausted");
 expect(intent.interrupt()).toBe(false);
 intent.start(scope,{preference:"home"});intent.interrupt();
 expect(intent.resume(changed)).toBeNull();expect(intent.resume(scope)).toBeNull();
 intent.start(scope,{preference:"out"});intent.interrupt();intent.clear();
 expect(intent.resume(scope)).toBeNull();
});

import {advanceDateFormGeneration} from "./date-scope";
test("rapid hard clear permanently changes form generation even when same membership returns before paint",()=>{
 const original=5;
 expect(advanceDateFormGeneration(original,false)).toBe(original);
 // React may coalesce hard hide, then same-scope refresh, into one paint.
 const newKey=advanceDateFormGeneration(advanceDateFormGeneration(original,true),false);
 expect(newKey).not.toBe(original);
 expect(advanceDateFormGeneration(newKey,false)).toBe(newKey);
});
