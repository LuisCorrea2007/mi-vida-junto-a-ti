import {describe,expect,test} from "bun:test";
import {historyBookYear,historyCoverage,historyMonth,historyMonths,historyRecap,stepHistoryMonth,visibleHistoryRows} from "./history-recap";
import type {MemoryEntry} from "./memory-tools";
const today="2026-12-28";
const rows:MemoryEntry[]=[
 {id:"same",kind:"foto",title:"Café",date:"2026-11-30",path:"photos/a/one.jpg"},
 {id:"same",kind:"nota",title:"Carta",date:"2026-11-30"},
 {id:"same",kind:"foto",title:"Café",date:"2026-11-30",path:"photos/a/one.jpg"},
 {id:"f2",kind:"foto",title:"Otra",date:"2026-11-02",path:"photos/a/two.jpg"},
 {id:"v",kind:"video",title:"Video",date:"2026-11-03"},
 {id:"e",kind:"cita",title:"Cita",date:"2026-10-02"},
 {id:"bad",kind:"hito",title:"Inválido",date:"2026-11-31"},
 {id:"future",kind:"hito",title:"Futuro",date:"2027-01-01"},
];
describe("nuestra historia monthly recap",()=>{
 test("strict civil month and safe previous/next no future or invalid year",()=>{
   expect(historyMonth("2026-12",today)).toBe("2026-12");
   for(const m of ["2027-01","2026-00","2026-13","2026-2","0000-01","Infinity","2026-12-01"])expect(historyMonth(m,today)).toBeNull();
   expect(stepHistoryMonth("2026-01",-1,today)).toBe("2025-12");
   expect(stepHistoryMonth("2026-11",1,today)).toBe("2026-12");
   expect(stepHistoryMonth("2026-12",1,today)).toBe("2026-12");
   expect(stepHistoryMonth("0001-01",-1,today)).toBe("0001-01");
 });
 test("annual book deep link accepts valid supported years only",()=>{
   expect(historyBookYear("2025",2026)).toBe(2025);
   expect(historyBookYear(2026,2026)).toBe(2026);
   for(const year of ["2027","1989","NaN","02025",null,2025.1,Infinity])expect(historyBookYear(year,2026)).toBeNull();
 });
 test("coverage is conservative when exact cap or missing source and per-kind",()=>{
   const counts={foto:99,nota:0,video:5,cita:10,hito:2};
   const complete=historyCoverage(counts,100,counts);
   expect(complete.complete).toBe(true);
   const partial=historyCoverage({foto:100,nota:0,video:5,cita:10},100,{foto:300,nota:0,video:5,cita:10});
   expect(partial.complete).toBe(false);expect(partial.partial).toEqual(["foto","hito"]);
   expect(historyCoverage({foto:1000,nota:0,video:0,cita:0,hito:0},1000,{foto:1001,nota:0,video:0,cita:0,hito:0}).complete).toBe(false);
   expect(historyCoverage(counts,100).complete).toBe(false); // no exact count: server may truncate
   expect(historyCoverage(counts,100,{...counts,foto:1000}).partial).toEqual(["foto"]);
   expect(historyCoverage({foto:100,nota:0,video:0,cita:0,hito:0},100,{foto:100,nota:0,video:0,cita:0,hito:0}).complete).toBe(true);
 });
 test("deduplicates exact kind/id, keeps distinct type identities, true dates and loaded counts",()=>{
   const coverage=historyCoverage({foto:100,nota:0,video:5,cita:10,hito:0},100,{foto:101,nota:0,video:5,cita:10,hito:0});
   const recap=historyRecap(rows,"2026-11",today,coverage);
   expect(recap.total).toBe(4);
   expect(recap.counts).toEqual({foto:2,nota:1,video:1,cita:0,hito:0});
   expect(recap.days).toBe(3);
   expect(recap.photos.map(p=>p.id)).toEqual(["same","f2"]);
   expect(recap.complete).toBe(false);
   expect(recap.partialKinds).toEqual(["foto"]);
   expect(historyMonths(rows,today)).toEqual(["2026-11","2026-10"]);
 });
 test("empty month is not a proven empty total when range partial",()=>{
   const partial=historyCoverage({foto:100,nota:0,video:0,cita:0,hito:0},100,{foto:101,nota:0,video:0,cita:0,hito:0});
   const exact=historyCoverage({foto:0,nota:0,video:0,cita:0,hito:0},100,{foto:0,nota:0,video:0,cita:0,hito:0});
   expect(historyRecap(rows,"2025-01",today,partial).empty).toBe("unknown");
   expect(historyRecap(rows,"2025-01",today,exact).empty).toBe("empty");
 });
 test("never return old private rows while scope/loading/error invalid",()=>{
   expect(visibleHistoryRows(rows,{verified:true,pending:false,error:false})).toEqual(rows);
   for(const state of [{verified:false,pending:false,error:false},{verified:true,pending:true,error:false},{verified:true,pending:false,error:true}])
     expect(visibleHistoryRows(rows,state)).toEqual([]);
 });
});

import {historyPhotoYearFilter,historyLocalYearRange} from "./history-recap";
test("annual photo year groups valid capture and only falls back to upload for absent/out-of-domain",()=>{
 const from=new Date(2025,0,1).toISOString(),to=new Date(2026,0,1).toISOString();
 expect(historyPhotoYearFilter(2025)).toBe(`and(taken_at.gte.2025-01-01,taken_at.lt.2026-01-01),and(created_at.gte.${from},created_at.lt.${to},or(taken_at.is.null,taken_at.lt.0001-01-01,taken_at.gt.9999-12-31))`);
 expect(()=>historyPhotoYearFilter(NaN)).toThrow();
 expect(()=>historyPhotoYearFilter(9999)).toThrow();
});

test("local year timestamp range agrees with civil dates at midnight boundary",()=>{
 const range=historyLocalYearRange(2020);
 if(new Date(2021,0,1).getTimezoneOffset()===300){
   expect(range.to).toBe("2021-01-01T05:00:00.000Z");
   expect("2021-01-01T02:00:00.000Z"<range.to).toBe(true);
 }
 expect(range.dateTo).toBe("2021-01-01");
});
