import { Link } from "@tanstack/react-router";
import { BookOpen,CalendarHeart,ChevronLeft,ChevronRight,Heart,Images,NotebookPen,Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useHistoryViewport } from "@/hooks/use-history-viewport";
import { useHistoryPhoto } from "@/lib/history-access";
import { historyBookYear,historyMonth,stepHistoryMonth,type historyRecap } from "@/lib/history-recap";
import { monthLabel,type MemoryEntry } from "@/lib/memory-tools";
import type { HistoryScope } from "@/lib/history-scope";

const categories=[
 {kind:"foto",label:"Fotos",icon:Images},
 {kind:"nota",label:"Notas",icon:NotebookPen},
 {kind:"video",label:"Videos",icon:Video},
 {kind:"cita",label:"Citas",icon:CalendarHeart},
 {kind:"hito",label:"Hitos",icon:Heart},
] as const;
const compactButton="min-h-11 min-w-0 h-auto whitespace-normal break-words rounded-xl px-3 py-2";
function RecapPhoto({entry,scope,lead}:{entry:MemoryEntry;scope:HistoryScope;lead:boolean}){
 const {ref,near}=useHistoryViewport<HTMLSpanElement>();
 const {url,unavailable}=useHistoryPhoto(scope,entry.path??null,near);
 return <Link to="/galeria" search={{foto:entry.id}} className={`min-w-0 overflow-hidden rounded-2xl border border-border/50 bg-card/60 focus-visible:ring-2 focus-visible:ring-primary ${lead?"col-span-2 sm:col-span-1":""}`}>
  <span ref={ref} className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-primary/10">
   {url?<img src={url} alt="" loading="lazy" decoding="async" className="size-full object-cover"/>:<span className="flex min-w-0 flex-col items-center gap-1 p-2"><Images aria-hidden="true" className="size-8 text-primary"/>{unavailable&&<span className="text-center text-xs break-words">Sin vista previa</span>}</span>}
  </span>
  <span className="block break-words px-3 py-2 text-xs font-medium">{entry.title}</span>
 </Link>;
}
/** Derived from the same already scoped timeline rows; no extra metadata
 * dataset or photo list. A bounded partial snapshot is never presented as a
 * complete monthly total. */
export function HistoryMonthRecap({scope,recap,today,selected,disabled,onMonth,onAll}:{
 scope:HistoryScope;recap:ReturnType<typeof historyRecap>;today:string;selected:boolean;disabled:boolean;onMonth:(month:string)=>void;onAll:()=>void;
}){
 const prev=stepHistoryMonth(recap.month,-1,today),next=stepHistoryMonth(recap.month,1,today);
 const year=historyBookYear(recap.month.slice(0,4),Number(today.slice(0,4)));
 return <section aria-labelledby="history-recap-title" className="min-w-0 overflow-hidden rounded-3xl border border-border/60 bg-card/60 p-4 sm:p-5">
  <header className="flex flex-wrap items-start justify-between gap-3">
   <div className="min-w-0">
    <p className="text-xs font-semibold uppercase tracking-wider text-primary">Nuestra historia</p>
    <h3 id="history-recap-title" className="mt-1 font-display text-2xl font-semibold capitalize text-balance">{monthLabel(recap.month)}</h3>
    <p role="status" className="mt-1 text-sm text-muted-foreground">
      {recap.total} {recap.total===1?"recuerdo":"recuerdos"}{recap.complete?" del mes":" cargados · resumen parcial"} · {recap.days} {recap.days===1?"día representado":"días representados"}
    </p>
   </div>
   {year!==null&&<Link to="/libro" search={{year}} className="flex min-h-11 min-w-0 items-center gap-2 rounded-xl border border-border bg-card/70 px-3 py-2 text-sm font-medium break-words"><BookOpen className="size-4 shrink-0 text-primary" aria-hidden="true"/>Libro {year}</Link>}
  </header>
  <div className="mt-4 grid min-w-0 grid-cols-2 min-[420px]:grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
   <Button variant="outline" size="icon" className="size-11 rounded-xl shrink-0 order-2 min-[420px]:order-none" aria-label="Mes anterior" disabled={disabled||!prev||prev===recap.month} onClick={()=>prev&&onMonth(prev)}><ChevronLeft className="size-5"/></Button>
   <Input aria-label="Elegir mes de recuerdos" type="month" min="0001-01" max={today.slice(0,7)} value={recap.month} disabled={disabled} className="w-full min-w-0 col-span-2 min-[420px]:col-span-1" onChange={e=>{const value=historyMonth(e.target.value,today);if(value)onMonth(value);}}/>
   <Button variant="outline" size="icon" className="size-11 rounded-xl shrink-0 order-3 justify-self-end min-[420px]:order-none" aria-label="Mes siguiente" disabled={disabled||!next||next===recap.month} onClick={()=>next&&onMonth(next)}><ChevronRight className="size-5"/></Button>
  </div>
  {!recap.complete&&<p role="status" className="mt-3 rounded-2xl bg-muted/50 p-3 text-xs text-muted-foreground">Aún no se han cargado todos los registros: {recap.partialKinds.map(k=>categories.find(c=>c.kind===k)?.label).join(", ")}. Los conteos incluyen solo lo comprobado; carga recuerdos anteriores para ampliar.</p>}
  {recap.photos.length>0&&<div className="mt-4 grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">{recap.photos.map((photo,index)=><RecapPhoto key={photo.id} entry={photo} scope={scope} lead={index===0}/>)}</div>}
  <div className="mt-4 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2 sm:grid-cols-3 lg:grid-cols-5">
   {categories.map(({kind,label,icon:Icon})=><div key={kind} className="min-w-0 rounded-2xl bg-background/50 p-3">
    <Icon className="size-4 text-primary" aria-hidden="true"/>
    <p className="mt-1 font-display text-xl font-semibold">{recap.counts[kind]}</p>
    <p className="text-xs break-words text-muted-foreground">{label}{recap.partialKinds.includes(kind)?" cargados":""}</p>
   </div>)}
  </div>
  {!recap.total&&<p className="mt-3 text-sm text-muted-foreground">{recap.empty==="unknown"?"Todavía no hay recuerdos cargados de este mes; puede haber más.":"Este mes aún no tiene recuerdos."}</p>}
  <div className="mt-4 flex flex-wrap gap-2">
   {selected?<Button variant="outline" className={compactButton} disabled={disabled} onClick={onAll}>Ver todos los meses</Button>:<Button className={compactButton} disabled={disabled} onClick={()=>onMonth(recap.month)}>Ver este mes</Button>}
  </div>
 </section>;
}
