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
