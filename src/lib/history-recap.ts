import { memoryDateKey, type MemoryEntry, type MemoryKind } from "./memory-tools";

export const HISTORY_KINDS = ["foto","nota","video","cita","hito"] as const satisfies readonly MemoryKind[];
type Counts = Record<MemoryKind,number>;
export type HistoryCoverage = {complete:boolean;partial:MemoryKind[]};
export function historyMonth(value:string,today:string):string|null {
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)||value.startsWith("0000")||!memoryDateKey(today))return null;
  return value<=today.slice(0,7)?value:null;
}
export function stepHistoryMonth(value:string,step:-1|1,today:string):string|null {
  const month=historyMonth(value,today);if(!month)return null;
  const index=Number(month.slice(0,4))*12+Number(month.slice(5,7))-1;
  const next=index+step;
  if(next<12)return month;
  const candidate=String(Math.floor(next/12)).padStart(4,"0")+"-"+String(next%12+1).padStart(2,"0");
  return historyMonth(candidate,today)??month;
}
/** Only an exact RLS-scoped count equal to fetched rows proves exhaustion.
 * A backend may impose a row cap below the requested limit. */
export function historyCoverage(lengths:Partial<Counts>,limit:number,totals:Partial<Counts>={}):HistoryCoverage {
  const partial=HISTORY_KINDS.filter(kind=>{
    const length=lengths[kind];
    const total=totals[kind];
    return !Number.isSafeInteger(limit)||limit<1||length===undefined||!Number.isSafeInteger(length)||length<0||length>limit||total===undefined||!Number.isSafeInteger(total)||total!==length;
  });
  return {complete:partial.length===0,partial};
}
function validEntries(rows:readonly MemoryEntry[],today:string):MemoryEntry[]{
  const unique=new Map<string,MemoryEntry>();
  for(const row of rows){
    if(!row.id||!HISTORY_KINDS.includes(row.kind)||memoryDateKey(row.date)!==row.date||row.date>today)continue;
    const id=row.kind+":"+row.id;
    if(!unique.has(id))unique.set(id,row);
  }
  return [...unique.values()].sort((a,b)=>b.date.localeCompare(a.date)||HISTORY_KINDS.indexOf(a.kind)-HISTORY_KINDS.indexOf(b.kind)||a.id.localeCompare(b.id));
}
export function historyMonths(rows:readonly MemoryEntry[],today:string):string[]{
  return [...new Set(validEntries(rows,today).map(row=>row.date.slice(0,7)))];
}
export function historyRecap(rows:readonly MemoryEntry[],month:string,today:string,coverage:HistoryCoverage){
  if(!historyMonth(month,today))throw Error("Mes de recuerdos inválido");
  const entries=validEntries(rows,today).filter(row=>row.date.slice(0,7)===month);
  const counts:Counts={foto:0,nota:0,video:0,cita:0,hito:0};
  for(const row of entries)counts[row.kind]++;
  return {
    month,counts,total:entries.length,days:new Set(entries.map(row=>row.date)).size,
    photos:entries.filter(row=>row.kind==="foto"&&!!row.path).slice(0,3),
    complete:coverage.complete,partialKinds:coverage.partial,
    empty:entries.length?"has-content":coverage.complete?"empty":"unknown",
  } as const;
}
export function visibleHistoryRows<T>(rows:readonly T[],state:{verified:boolean;pending:boolean;error:boolean}):readonly T[]{
  return state.verified&&!state.pending&&!state.error?rows:[];
}
/** The existing annual book UI supports 1990 through the current year. */
export function historyBookYear(value:unknown,currentYear:number):number|null {
  if(typeof value!=="number"&&!(typeof value==="string"&&/^\d{4}$/.test(value)))return null;
  const year=Number(value);
  return Number.isInteger(currentYear)&&Number.isInteger(year)&&year>=1990&&year<=currentYear?year:null;
}

/** Annual album follows the same capture-date-first grouping as the timeline;
 * null or out-of-supported-domain historical PostgreSQL DATE falls back to
 * upload date. All range bounds are constructed from a validated integer. */
export function historyLocalYearRange(year:number){
 if(!Number.isSafeInteger(year)||year<1990||year>=9999)throw Error("Año del libro inválido.");
 return {from:new Date(year,0,1).toISOString(),to:new Date(year+1,0,1).toISOString(),dateFrom:year+"-01-01",dateTo:(year+1)+"-01-01"};
}
export function historyPhotoYearFilter(year:number):string{
 const {from,to,dateFrom,dateTo}=historyLocalYearRange(year);
 return `and(taken_at.gte.${dateFrom},taken_at.lt.${dateTo}),and(created_at.gte.${from},created_at.lt.${to},or(taken_at.is.null,taken_at.lt.0001-01-01,taken_at.gt.9999-12-31))`;
}
