import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { AlbumFlipbook, type AlbumStory } from "@/components/album-flipbook";
import { collectVerifiedAlbumPages } from "@/lib/album-pages";
import { historyBookYear,historyPhotoYearFilter,historyLocalYearRange } from "@/lib/history-recap";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, CalendarHeart, ChevronLeft, ChevronRight, Gift, Heart, Images, Music, NotebookPen, Printer, Video } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useRealtime } from "@/hooks/use-realtime";
import { useHistoryViewport } from "@/hooks/use-history-viewport";
import { useHistoryScope, useHistoryPhoto, withHistorySession, readHistoryScope, fetchHistoryPhoto } from "@/lib/history-access";
import { sameHistoryScope,type HistoryScope } from "@/lib/history-scope";
import { prepareHistoryPrint } from "@/lib/history-print";
import { labelFor, NOTE_CATEGORIES, EVENT_CATEGORIES } from "@/lib/content";
import { photoDate } from "@/lib/memory-tools";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/libro")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Libro de recuerdos — Nuestro Espacio" },
      { name: "description", content: "El resumen de su historia, listo para imprimir o guardar en PDF." },
      { property: "og:title", content: "Libro de recuerdos — Nuestro Espacio" },
      { property: "og:description", content: "Su historia en un libro imprimible." },
    ],
  }),
  validateSearch:(search:Record<string,unknown>)=>{
    const year=historyBookYear(search["year"],new Date().getFullYear());
    return year===null?{}:{year};
  },
  component: BookPage,
});

type Photo = { id: string; file_path: string; caption: string | null; created_at: string; taken_at:string|null; is_favorite: boolean };
type Milestone = { id: string; title: string; description: string | null; date: string };
type EventRow = { id: string; title: string; date: string; category: string; location: string | null };
type NoteRow = { id: string; title: string; content: string; category: string; created_at: string };
type DedicationRow = { id: string; title: string; content: string | null; kind: string; created_at: string };
type SongRow = { id: string; title: string; artist: string | null; note: string | null };

type PreparedPrint={mode:"photos"|"text";urls:Map<string,string>};
function BookPhoto({ path, caption, scope, prepared }: { path: string; caption: string | null; scope:HistoryScope;prepared:PreparedPrint|null }) {
  const {ref,near}=useHistoryViewport<HTMLElement>();
  const {url,unavailable}=useHistoryPhoto(scope,path,near&&!prepared);
  const image=prepared?.mode==="photos"?prepared.urls.get(path):url;
  if(prepared?.mode==="text")return <p className="break-words rounded-xl border p-2 text-xs">{caption||"Recuerdo en fotografía"}</p>;
  return (
    <figure ref={ref} className="min-w-0 break-inside-avoid">
      {image?<img src={image} alt={caption ?? "Recuerdo"} data-history-print-photo={prepared?.mode==="photos"?"true":undefined} loading={prepared?"eager":"lazy"} decoding="async" className="aspect-square w-full rounded-xl object-cover" />:
      <div role="img" aria-label="Foto no cargada o formato no compatible con la vista privada" className="flex aspect-square w-full items-center justify-center rounded-xl bg-muted"><div className="flex min-w-0 flex-col items-center p-2"><Images className="size-5 text-muted-foreground"/>{unavailable&&<span className="text-xs break-words">Sin vista previa</span>}</div></div>}
      {caption && <figcaption className="mt-1 text-center text-xs text-muted-foreground">{caption}</figcaption>}
    </figure>
  );
}

function BookGate({children}:{children:ReactNode}){
  return <div className="space-y-4"><header className="feature-header"><p className="text-xs uppercase tracking-wider text-primary">Su historia</p><h1 className="font-display text-3xl font-semibold">Libro de recuerdos</h1></header>{children}</div>;
}
function BookPage(){
  const {user,loading}=useAuth();
  const membership=useHistoryScope(user?.id);
  useRealtime("couple_members","profiles","photos","milestones","events","notes","dedications","songs","videos_diarios");
  const search=Route.useSearch();
  if(loading||(!membership.data&&membership.isFetching))return <BookGate><div className="surface p-5" role="status">Verificando el libro privado…</div></BookGate>;
  if(!user||!membership.networkAvailable)return <BookGate><div className="surface p-5" role="status">Necesitas conexión para consultar el libro privado.</div></BookGate>;
  if(!membership.data)return <BookGate><div className="surface space-y-3 p-5" role="alert">No se pudo verificar tu espacio privado. <Button onClick={()=>void membership.refetch()}>Reintentar</Button></div></BookGate>;
  const scope=membership.data;
  const verified=membership.historyVerified;
  return <ScopedBook key={scope.actor+":"+scope.signature+":"+(search.year??"current")} scope={scope} verified={verified} membershipError={membership.isError} retryMembership={()=>void membership.refetch()}/>;
}
function ScopedBook({scope,verified,membershipError,retryMembership}:{scope:HistoryScope;verified:boolean;membershipError:boolean;retryMembership:()=>void}) {
  const currentYear = new Date().getFullYear();
  const search=Route.useSearch();
  const navigate=Route.useNavigate();
  const year=search.year??currentYear;
  const setYear=(value:number)=>{void navigate({search:{year:value},replace:true});};
  const [flipMode,setFlipMode] = useState(false);
  const years = useMemo(() => Array.from({length:currentYear-1990+1},(_,i)=>currentYear-i), [currentYear]);

  const range = historyLocalYearRange(year);

  async function load(authorization:string,signal:AbortSignal){
      const before=await readHistoryScope(scope.actor,authorization,signal);
      if(!sameHistoryScope(scope,before))throw Error("El vínculo cambió.");
      const userIds=scope.userIds;
      const [photos,milestones,events,notes,dedications,songs,videos,profiles] = await Promise.all([
        collectVerifiedAlbumPages<Photo>((from,to)=>supabase.from("photos")
          .select("id, file_path, caption, created_at, taken_at, is_favorite",{count:"exact"})
          .or(historyPhotoYearFilter(year))
          .order("is_favorite",{ascending:false}).order("created_at").order("id").range(from,to).in("user_id",userIds).setHeader("Authorization",authorization).abortSignal(signal)),
        collectVerifiedAlbumPages<Milestone>((from,to)=>supabase.from("milestones")
          .select("id, title, description, date",{count:"exact"})
          .gte("date",range.dateFrom).lt("date",range.dateTo).order("date").order("id").range(from,to).in("user_id",userIds).setHeader("Authorization",authorization).abortSignal(signal)),
        collectVerifiedAlbumPages<EventRow>((from,to)=>supabase.from("events")
          .select("id, title, date, category, location",{count:"exact"})
          .gte("date",range.dateFrom).lt("date",range.dateTo).order("date").order("id").range(from,to).in("user_id",userIds).setHeader("Authorization",authorization).abortSignal(signal)),
        collectVerifiedAlbumPages<NoteRow>((from,to)=>supabase.from("notes")
          .select("id, title, content, category, created_at",{count:"exact"})
          .gte("created_at",range.from).lt("created_at",range.to)
          .order("created_at").order("id").range(from,to).in("user_id",userIds).setHeader("Authorization",authorization).abortSignal(signal)),
        collectVerifiedAlbumPages<DedicationRow>((from,to)=>supabase.from("dedications")
          .select("id, title, content, kind, created_at",{count:"exact"})
          .gte("created_at",range.from).lt("created_at",range.to)
          .order("created_at").order("id").range(from,to).in("user_id",userIds).setHeader("Authorization",authorization).abortSignal(signal)),
        collectVerifiedAlbumPages<SongRow>((from,to)=>supabase.from("songs")
          .select("id, title, artist, note",{count:"exact"})
          .gte("created_at",range.from).lt("created_at",range.to)
          .order("created_at").order("id").range(from,to).in("user_id",userIds).setHeader("Authorization",authorization).abortSignal(signal)),
        supabase.from("videos_diarios").select("id",{count:"exact",head:true})
          .gte("created_at",range.from).lt("created_at",range.to).in("user_id",userIds).setHeader("Authorization",authorization).abortSignal(signal),
        supabase.from("profiles").select("id,name,anniversary_date").in("id",userIds).order("id").setHeader("Authorization",authorization).abortSignal(signal),
      ]);
      if(videos.error||videos.count===null||profiles.error)throw Error("No se pudo verificar el álbum.");
      const after=await readHistoryScope(scope.actor,authorization,signal);
      if(!sameHistoryScope(before,after))throw Error("El vínculo cambió.");
      return {photos,milestones,events,notes,dedications,songs,videoCount:videos.count,profiles:profiles.data??[]};
  }
  const query=useQuery({
    queryKey:["libro",scope.actor,scope.signature,year],enabled:verified,gcTime:0,staleTime:0,retry:0,refetchOnMount:"always",
    queryFn:({signal})=>withHistorySession(scope.actor,load,signal),
  });
  const {isLoading,error,refetch}=query;
  const data=verified&&query.isSuccess&&query.isFetchedAfterMount&&query.fetchStatus==="idle"?query.data:undefined;
  const [prepared,setPrepared]=useState<PreparedPrint|null>(null);
  const [printing,setPrinting]=useState(false);
  const [printError,setPrintError]=useState("");
  const active=useRef<AbortController|null>(null);
  const urls=useRef<Map<string,string>>(new Map());
  const cleanup=()=>{active.current?.abort();active.current=null;for(const url of urls.current.values())URL.revokeObjectURL(url);urls.current.clear();};
  useEffect(()=>{if(!active.current){setPrepared(null);setPrinting(false);}return cleanup;},[data]);
  useEffect(()=>{
    const clear=()=>{cleanup();setPrepared(null);setPrinting(false);};
    window.addEventListener("afterprint",clear);
    return()=>window.removeEventListener("afterprint",clear);
  },[]);
  async function print(mode:"photos"|"text"){
    if(!data||active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setPrinting(true);setPrintError("");
    let launched=false;
    try{
      const fresh=await withHistorySession(scope.actor,async(authorization,signal)=>{
        const verified=await load(authorization,signal);
        if(JSON.stringify(verified)!==JSON.stringify(data))return {kind:"changed" as const};
        const images=mode==="photos"?await prepareHistoryPrint(verified.photos.map(p=>p.file_path),path=>fetchHistoryPhoto(path,authorization,signal),signal):new Map<string,Blob>();
        if(!images)return {kind:"large" as const};
        const last=await load(authorization,signal);
        return JSON.stringify(last)===JSON.stringify(verified)?{kind:"ready" as const,images}:{kind:"changed" as const};
      },ctrl.signal);
      if(ctrl.signal.aborted)return;
      if(fresh.kind!=="ready"){
        setPrintError(fresh.kind==="large"?"No se pueden preparar todas las fotos de forma segura. Imprime solo el texto o genera el PDF de un mes desde Nuestra historia.":"Los recuerdos cambiaron. Actualiza el libro antes de imprimir.");
        return;
      }
      // Only materialize object URLs after the pinned generation and all rows
      // have been revalidated. A second check follows DOM decode.
      const map=urls.current;
      for(const [path,blob] of fresh.images)map.set(path,URL.createObjectURL(blob));
      flushSync(()=>setPrepared({mode,urls:new Map(map)}));
      const rendered=[...document.querySelectorAll<HTMLImageElement>('img[data-history-print-photo="true"]')];
      if(mode==="photos"&&rendered.length!==data.photos.length)throw Error("No se pudo preparar el libro.");
      await Promise.all(rendered.map(img=>img.decode()));
      await withHistorySession(scope.actor,async(authorization,signal)=>{
        const last=await load(authorization,signal);
        if(JSON.stringify(last)!==JSON.stringify(data))throw Error("Los recuerdos cambiaron.");
      },ctrl.signal);
      if(!ctrl.signal.aborted){window.print();launched=true;}
    }catch{
      if(!ctrl.signal.aborted)setPrintError("No se pudo verificar o preparar el libro. Reintenta o elige solo texto.");
    }finally{
      if(!launched&&active.current===ctrl){cleanup();setPrepared(null);setPrinting(false);}
    }
  }


  const stories: AlbumStory[] = data ? [
    {id:"cover",title:"Nuestro año",text:"Una historia de dos.",kind:"cover"},
    ...data.photos.map(p=>({id:"photo-"+p.id,title:p.caption||"Un momento especial",text:p.caption||"Un recuerdo que merece una página.",kind:"photo" as const,date:photoDate(p)??undefined,path:p.file_path,favorite:p.is_favorite})),
    ...data.milestones.map(m=>({id:"milestone-"+m.id,title:m.title,text:m.description||"",kind:"milestone" as const,date:m.date})),
    ...data.events.map(e=>({id:"event-"+e.id,title:e.title,text:e.location||"Una cita para recordar",kind:"event" as const,date:e.date})),
    ...data.notes.map(n=>({id:"note-"+n.id,title:n.title,text:n.content,kind:"note" as const,date:n.created_at})),
    ...data.dedications.map(d=>({id:"dedication-"+d.id,title:d.title,text:d.content||"",kind:"dedication" as const,date:d.created_at})),
    ...data.songs.map(n=>({id:"song-"+n.id,title:n.title,text:[n.artist,n.note].filter(Boolean).join(" · "),kind:"song" as const})),
  ] : [];
  const anniversary = data?.profiles.find(p=>!!p.anniversary_date)?.anniversary_date??null;
  const names = data?.profiles.map((p) => p.name).filter(Boolean).join(" & ") || "Ustedes dos";
  const days = anniversary
    ? Math.max(0, Math.floor((Date.now() - new Date(`${anniversary}T00:00:00`).getTime()) / 86_400_000))
    : null;

  return (
    <div className={prepared&&data?"space-y-6 print:space-y-8":"space-y-6 print:hidden"}>
      <header className="feature-header min-w-0 flex flex-wrap items-end justify-between gap-4 print:hidden">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-primary">Su historia</p>
          <h1 className="mt-1 font-display text-3xl font-semibold">Libro de recuerdos</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Un resumen de su año, listo para imprimir o guardar como PDF. Las fotos se agrupan por fecha del recuerdo; si no tiene, por la fecha de carga.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" className="rounded-full min-h-11 h-auto whitespace-normal break-words" onClick={()=>{setFlipMode(v=>!v);}}>{flipMode?"Ver libro completo":"Pasar páginas"}</Button>
          <label className="flex items-center gap-2 text-sm">
            Año
            <select aria-label="Seleccionar año del álbum" value={year}
              onChange={event=>setYear(Number(event.target.value))}
              className="rounded-xl border border-border bg-background px-3 py-2">
              {years.map(y=><option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <Button disabled={!data||printing} className="rounded-full min-h-11 h-auto whitespace-normal" onClick={() => void print("photos")}>
            <Printer className="mr-2 size-4" /> Imprimir / PDF
          </Button>
          <Button variant="outline" disabled={!data||printing} className="min-h-11 h-auto whitespace-normal rounded-full" onClick={()=>void print("text")}>Solo texto</Button>
        </div>
      </header>

      {!verified&&<div className="surface space-y-2 p-4" role={membershipError?"alert":"status"}>{membershipError?"No se pudo verificar el espacio privado.":"Verificando el espacio privado…"}{membershipError&&<Button variant="outline" onClick={retryMembership}>Reintentar</Button>}</div>}
      {printing&&<p role="status" className="text-sm print:hidden">Verificando y preparando el libro privado…</p>}
      {printError&&<p role="alert" className="surface p-4 text-sm print:hidden">{printError}</p>}
      {verified&&error && <div role="alert" className="surface space-y-3 p-5">
        <p className="font-semibold">No pudimos cargar todos los recuerdos de este año.</p>
        <p className="text-sm text-muted-foreground">{error instanceof Error?error.message:"Se produjo un error al consultar tus datos."}</p>
        <Button size="sm" variant="outline" onClick={()=>void refetch()}>Reintentar</Button>
      </div>}
      {flipMode && data && <AlbumFlipbook stories={stories} names={names} year={year} scope={scope} />}
      {verified&&(isLoading || (!data && !error)) ? (
        <div className="space-y-4">
          <Skeleton className="h-64 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
      ) : !data ? null : (
        <div className={flipMode&&!prepared ? "hidden print:block print:space-y-10" : "space-y-8 print:space-y-10"}>
          {/* Portada */}
          <section className="annual-cover surface warm-gradient break-inside-avoid p-5 text-center sm:p-10 print:rounded-none">
            <BookOpen className="mx-auto size-8 text-primary" />
            <p className="mt-4 text-xs uppercase tracking-[0.3em] text-primary">Nuestro Espacio · {year}</p>
            <h2 className="mt-3 font-display text-4xl font-semibold sm:text-5xl">{names}</h2>
            {anniversary && (
              <p className="mt-3 text-sm text-muted-foreground">
                Juntos desde el{" "}
                {new Date(`${anniversary}T00:00:00`).toLocaleDateString("es", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
                {days != null && ` · ${days.toLocaleString("es")} días de amor`}
              </p>
            )}
            <div className="mx-auto mt-6 grid max-w-md grid-cols-2 gap-3 text-center min-[420px]:grid-cols-4">
              {[
                { icon: Images, n: data.photos.length, label: "Fotos" },
                { icon: NotebookPen, n: data.notes.length, label: "Notas" },
                { icon: CalendarHeart, n: data.events.length, label: "Citas" },
                { icon: Video, n: data.videoCount, label: "Videos" },
              ].map((s) => (
                <div key={s.label} className="rounded-xl bg-background/40 p-3">
                  <s.icon className="mx-auto size-4 text-primary" />
                  <p className="mt-1 font-display text-xl font-semibold">{s.n}</p>
                  <p className="text-[10px] text-muted-foreground">{s.label}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Fotos */}
          {data.photos.length > 0 && (
            <section className="break-inside-avoid">
              <h3 className="mb-3 flex items-center gap-2 font-display text-2xl font-semibold">
                <Images className="size-5 text-primary" /> Momentos en fotos
              </h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {data.photos.map((p) => (
                  <BookPhoto key={p.id} path={p.file_path} caption={p.caption} scope={scope} prepared={prepared} />
                ))}
              </div>
            </section>
          )}

          {/* Hitos */}
          {data.milestones.length > 0 && (
            <section className="break-inside-avoid">
              <h3 className="mb-3 flex items-center gap-2 font-display text-2xl font-semibold">
                <Heart className="size-5 text-primary" /> Hitos del año
              </h3>
              <ul className="space-y-2">
                {data.milestones.map((m) => (
                  <li key={m.id} className="rounded-xl border border-border/60 p-4">
                    <p className="font-medium">{m.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(`${m.date}T00:00:00`).toLocaleDateString("es", {
                        day: "numeric",
                        month: "long",
                      })}
                      {m.description ? ` · ${m.description}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Citas */}
          {data.events.length > 0 && (
            <section className="break-inside-avoid">
              <h3 className="mb-3 flex items-center gap-2 font-display text-2xl font-semibold">
                <CalendarHeart className="size-5 text-primary" /> Citas y celebraciones
              </h3>
              <ul className="grid gap-2 sm:grid-cols-2">
                {data.events.map((e) => (
                  <li key={e.id} className="rounded-xl border border-border/60 p-4">
                    <p className="font-medium">{e.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {labelFor(EVENT_CATEGORIES, e.category)} ·{" "}
                      {new Date(`${e.date}T00:00:00`).toLocaleDateString("es", {
                        day: "numeric",
                        month: "long",
                      })}
                      {e.location ? ` · ${e.location}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Notas */}
          {data.notes.length > 0 && (
            <section className="break-inside-avoid">
              <h3 className="mb-3 flex items-center gap-2 font-display text-2xl font-semibold">
                <NotebookPen className="size-5 text-primary" /> Palabras que se escribieron
              </h3>
              <div className="space-y-3">
                {data.notes.map((n) => (
                  <blockquote
                    key={n.id}
                    className="rounded-xl border-l-2 border-primary bg-muted/40 p-4"
                  >
                    <p className="font-display font-semibold">{n.title}</p>
                    <p className="mt-1 break-words line-clamp-3 print:line-clamp-none text-sm italic text-muted-foreground">
                      “{n.content}”
                    </p>
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      {labelFor(NOTE_CATEGORIES, n.category)} ·{" "}
                      {new Date(n.created_at).toLocaleDateString("es", {
                        day: "numeric",
                        month: "long",
                      })}
                    </p>
                  </blockquote>
                ))}
              </div>
            </section>
          )}

          {/* Dedicatorias */}
          {data.dedications.length > 0 && (
            <section className="break-inside-avoid">
              <h3 className="mb-3 flex items-center gap-2 font-display text-2xl font-semibold">
                <Gift className="size-5 text-primary" /> Dedicatorias del año
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {data.dedications.map((d) => (
                  <div key={d.id} className="rounded-xl border border-border/60 p-4">
                    <p className="font-display font-semibold">{d.title}</p>
                    {d.content && (
                      <p className="mt-1 break-words line-clamp-3 print:line-clamp-none text-sm text-muted-foreground">{d.content}</p>
                    )}
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      {new Date(d.created_at).toLocaleDateString("es", { day: "numeric", month: "long" })}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Canciones */}
          {data.songs.length > 0 && (
            <section className="break-inside-avoid">
              <h3 className="mb-3 flex items-center gap-2 font-display text-2xl font-semibold">
                <Music className="size-5 text-primary" /> La banda sonora
              </h3>
              <ul className="grid gap-2 sm:grid-cols-2">
                {data.songs.map((s) => (
                  <li key={s.id} className="rounded-xl border border-border/60 p-4">
                    <p className="font-medium">{s.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {s.artist ?? "Artista desconocido"}
                      {s.note ? ` · ${s.note}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}


          <p className="pt-4 text-center text-xs text-muted-foreground">
            Hecho con amor en Nuestro Espacio · {year}
          </p>
        </div>
      )}
    </div>
  );
}
