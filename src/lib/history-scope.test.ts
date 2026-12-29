import {describe,expect,test} from "bun:test";
import {historyScope,historyStorageUrl,safeHistoryPhotoPath,sameHistoryScope} from "./history-scope";
const a="11111111-1111-4111-8111-111111111111",b="22222222-2222-4222-8222-222222222222",c="33333333-3333-4333-8333-333333333333";
const space="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",ma="dddddddd-dddd-4ddd-8ddd-dddddddddddd",mb="eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const me={id:ma,user_id:a,couple_id:space},partner={id:mb,user_id:b,couple_id:space};
describe("history private scope",()=>{
 test("solo and pair scope exact generation, order-independent",()=>{
   const empty=historyScope(a,[]);expect(empty.partnerId).toBeNull();
   const one=historyScope(a,[me]);expect(one.partnerId).toBeNull();
   expect(sameHistoryScope(empty,one)).toBe(false);
   const pair=historyScope(a,[partner,me]);expect(pair.partnerId).toBe(b);
   expect(sameHistoryScope(pair,historyScope(a,[me,partner]))).toBe(true);
   expect(sameHistoryScope(pair,historyScope(a,[me,{...partner,id:c}]))).toBe(false);
   expect(sameHistoryScope(pair,historyScope(b,[me,partner]))).toBe(false);
 });
 test("invalid/missing actor, duplicate members, overcapacity or different space fail closed",()=>{
   for(const data of [[partner],[me,me],[me,partner,{id:c,user_id:c,couple_id:space}],[me,{...partner,couple_id:c}],[me,{...partner,id:ma}],[me,{...partner,id:null}],null])
     expect(()=>historyScope(a,data)).toThrow();
 });
 test("only authenticated storage paths beneath photos, safe encoded segments",()=>{
   expect(safeHistoryPhotoPath("photos/a/recuerdo 1.jpg")).toBe(true);
   expect(historyStorageUrl("https://backend.example","photos/a/recuerdo #1.jpg")).toBe("https://backend.example/storage/v1/object/media/photos/a/recuerdo%20%231.jpg");
   expect(historyStorageUrl("http://127.0.0.1:18945","photos/a/p.webp")).toBe("http://127.0.0.1:18945/storage/v1/object/media/photos/a/p.webp");
   for(const path of ["photos/../secret","photos/a/..","photos//a","photos/a\\b","photos/a/%2e%2e","photos/a/https://evil","https://evil/x","videos/x","photos/a/\nfoo","photos/"])
     expect(safeHistoryPhotoPath(path)).toBe(false);
   for(const base of ["http://evil.example","https://user:pass@example.com","https://example.com/path","https://example.com?token=x","javascript:x"])
     expect(()=>historyStorageUrl(base,"photos/a/p.jpg")).toThrow();
 });
});

import {historyLeaseFresh} from "./history-scope";
test("scope lease hard-expires at ten seconds; absence or backwards time never qualifies",()=>{
 expect(historyLeaseFresh(100,100)).toBe(true);
 expect(historyLeaseFresh(100,10099)).toBe(true);
 expect(historyLeaseFresh(100,10100)).toBe(false);
 expect(historyLeaseFresh(null,10)).toBe(false);
 expect(historyLeaseFresh(100,99)).toBe(false);
});
