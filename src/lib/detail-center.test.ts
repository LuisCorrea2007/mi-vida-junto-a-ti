import { expect, test } from "bun:test";
import { AREAS } from "./navigation";
import { DETAIL_INTENTS, DETAIL_TYPES, filterDetails, recommendedDetail } from "./detail-center";

test("catalog preserves the canonical six detail routes exactly once", () => {
  const group = AREAS[1].groups.find((g) => g.label === "Detalles de amor")!;
  expect(DETAIL_TYPES.map(({to,label})=>({to,label}))).toEqual(group.items);
  expect(filterDetails("all","").map(x=>x.to)).toEqual(group.items.map(x=>x.to));
  expect(new Set(DETAIL_TYPES.map(x=>x.to)).size).toBe(6);
});
test("intent choices produce deterministic routes, including actionable suggestions", () => {
  expect(DETAIL_INTENTS.map(x=>x.id)).toEqual(["affection","experience","commitment","future"]);
  expect(filterDetails("affection","").map(x=>x.to)).toEqual(["/cartas","/cumplidos","/dedicatorias"]);
  expect(filterDetails("experience","").map(x=>x.to)).toEqual(["/cupones","/sorpresas"]);
  expect(filterDetails("commitment","").map(x=>x.to)).toEqual(["/promesas"]);
  expect(filterDetails("future","").map(x=>x.to)).toEqual(["/sorpresas"]);
  for(const intent of DETAIL_INTENTS) {
    const results=filterDetails(intent.id,"");
    expect(recommendedDetail(intent.id,results)).toBe(intent.primary);
    expect(results.some(x=>x.to===intent.primary)).toBe(true);
  }
  expect(recommendedDetail("all",filterDetails("all",""))).toBeUndefined();
});
test("search is local static catalog by accents, case and multiple word tokens", () => {
  expect(filterDetails("all","  CUPÓN   canjear ").map(x=>x.to)).toEqual(["/cupones"]);
  expect(filterDetails("affection","dedicacion audiovisual").map(x=>x.to)).toEqual(["/dedicatorias"]);
  expect(filterDetails("experience","promesas")).toEqual([]);
  expect(filterDetails("all","noexiste#privado")).toEqual([]);
  expect(filterDetails("all","  \t ").length).toBe(6);
  expect(filterDetails("all","a".repeat(50000))).toEqual([]);
  const filtered=filterDetails("affection","cumplidos");
  expect(recommendedDetail("affection",filtered)).toBeUndefined();
  expect(filterDetails("unknown","")).toEqual([]); // unknown state fails closed
});
