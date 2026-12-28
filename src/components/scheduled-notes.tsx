import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, LockKeyhole, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/use-auth";
import { useRealtime } from "@/hooks/use-realtime";
import { useProfiles } from "@/hooks/use-profiles";
import { NOTE_CATEGORIES, labelFor } from "@/lib/content";
import {
  createScheduledNote, editScheduledNote, fetchScheduledBinding, fetchScheduledDetail,
  fetchScheduledPage, fetchScheduledTimes, transitionScheduledNote, type ScheduledDraft,
} from "@/lib/scheduled-notes-api";
import {
  keepScheduledDraft, scheduledScopeKey, validCivilMinute, validScheduledZone, validateTimeSelection,
  type ScheduledBinding, type ScheduledBox, type ScheduledCivil, type ScheduledCategory,
  type ScheduledNoteDetail, type ScheduledNoteSummary, type ScheduledTimeOption,
} from "@/lib/scheduled-notes";

const buttonText = "h-auto min-h-10 min-w-0 whitespace-normal break-words rounded-xl px-3 py-2";
const states = { pending: "Pendiente", available: "Disponible", cancelled: "Cancelada", link_changed: "Vínculo no vigente" } as const;
const readyQuery = (q: { isSuccess: boolean; isFetchedAfterMount: boolean; fetchStatus: string }) =>
  q.isSuccess && q.isFetchedAfterMount && q.fetchStatus === "idle";
const errorText = (error: unknown) => error instanceof Error ? error.message : "No pudimos verificar la operación.";
const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
function offsetText(minutes: number) {
  const abs = Math.abs(minutes);
  return "UTC" + (minutes<0 ? "-" : "+") + String(Math.floor(abs/60)).padStart(2,"0") + ":" + String(abs%60).padStart(2,"0");
}
function defaultZone() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return validScheduledZone(zone) ? zone : "UTC";
}
const emptyDraft = (): ScheduledDraft => ({ title:"",content:"",category:"amor",local:"",zone:defaultZone() });

/** Separate route surface: never query legacy notes for scheduled content or
 * subscribe to its private database table. Unmount and scope changes purge
 * in-memory observers; no persistent caches or background sends. */
export function ScheduledNotes() {
  const { user } = useAuth();
  if (!user) return <p className="text-sm text-muted-foreground">Verificando tu sesión…</p>;
  return <ScheduledWorkspace key={user.id} actor={user.id} />;
}
function ScheduledWorkspace({ actor }: { actor:string }) {
  const qc = useQueryClient();
  const [network,setNetwork] = useState({ready:false,epoch:0});
  const [box,setBox] = useState<ScheduledBox>("owned");
  const [composeBinding,setComposeBinding] = useState<ScheduledBinding|null>(null);
  const [draftNotice,setDraftNotice]=useState("");
  useRealtime("couple_members");
  const { data: profiles } = useProfiles();
  useEffect(() => {
    const refresh = () => {
      const ready = navigator.onLine && document.visibilityState === "visible";
      setNetwork((previous) => previous.ready===ready ? previous : {ready,epoch:previous.epoch+1});
      if (!ready) void qc.cancelQueries({queryKey:["scheduled-note",actor]});
    };
    refresh();
    window.addEventListener("online",refresh); window.addEventListener("offline",refresh);
    document.addEventListener("visibilitychange",refresh);
    return () => {
      window.removeEventListener("online",refresh); window.removeEventListener("offline",refresh);
      document.removeEventListener("visibilitychange",refresh);
      void qc.cancelQueries({queryKey:["scheduled-note",actor]});
      qc.removeQueries({queryKey:["scheduled-note",actor],type:"inactive"});
    };
  },[actor,qc]);
  const bindingQuery=useQuery({
    queryKey:["scheduled-note",actor,"binding",network.epoch],
    queryFn:({signal})=>fetchScheduledBinding(actor,signal),
    enabled:network.ready, staleTime:0, gcTime:0, retry:0,
    refetchOnMount:"always",refetchOnWindowFocus:"always",refetchOnReconnect:"always",
    refetchInterval:network.ready ? 20_000 : false,
  });
  const binding=bindingQuery.data ?? null;
  const bindingReady=network.ready && readyQuery(bindingQuery);
  const generation=JSON.stringify(scheduledScopeKey(actor,binding));
  const paired=bindingReady && !!binding && binding.recipient_id!==actor;
  const name=composeBinding ? profiles?.find((profile)=>profile.id===composeBinding.recipient_id)?.name?.trim() || "tu destinatario confirmado" : "tu pareja vinculada";
  // A transient offline/hidden state is not proof a link changed. Preserve
  // the exact original draft and idempotency key in memory, with writes
  // disabled. Only a fresh verified different generation discards it.
  const composeRetained=!!composeBinding&&keepScheduledDraft(composeBinding,binding,bindingReady);
  const composeAllowed=composeRetained&&paired;
  useEffect(()=>{
    if(composeBinding&&!composeRetained){setComposeBinding(null);setDraftNotice("El vínculo cambió. Cerramos el borrador para no dirigirlo a otra persona.");}
  },[composeBinding,composeRetained]);
  const refresh=()=>{void qc.invalidateQueries({queryKey:["scheduled-note",actor]});};
  return (
    <section className="min-w-0 space-y-5">
      <header className="feature-header flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Badge variant="secondary" className="mb-2 gap-1"><LockKeyhole className="size-3"/> Publicación privada</Badge>
          <h1 className="font-display break-words text-3xl font-semibold">Notas para una fecha</h1>
          <p className="mt-1 text-sm text-muted-foreground">Escribe hoy y comparte después, solo con el vínculo que tienes al confirmar.</p>
        </div>
        <Button className={buttonText} disabled={!paired||!!composeBinding} onClick={()=>{if(paired&&binding){setDraftNotice("");setComposeBinding(binding);}}}><Plus className="mr-1 size-4 shrink-0"/> Programar nota</Button>
      </header>
      <div className="surface min-w-0 space-y-2 p-4">
        <p className="text-sm text-muted-foreground">La nota será visible para ti desde ahora; tu pareja podrá leerla al vencer la fecha solo si conservan el mismo vínculo. Aparecerá al abrir o actualizar la app, sin avisos automáticos.</p>
        {bindingQuery.isError && <p role="alert" className="text-sm">No pudimos verificar el vínculo. No se puede programar ni mostrar notas recibidas.</p>}
        {bindingReady&&!paired&&<p className="text-sm">Necesitas vincularte con tu pareja para programar una nota. Tus notas anteriores siguen siendo tuyas.</p>}
        {draftNotice&&<p role="status" className="text-sm">{draftNotice}</p>}
        {!network.ready&&<p role="status" className="text-sm">Necesitas conexión y una sesión activa para consultar tus notas privadas.</p>}
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2">
          <Button variant={box==="owned"?"default":"outline"} className={buttonText} aria-pressed={box==="owned"} onClick={()=>setBox("owned")}>Mis programadas</Button>
          <Button variant={box==="received"?"default":"outline"} className={buttonText} aria-pressed={box==="received"} onClick={()=>setBox("received")}>Recibidas</Button>
        </div>
      </div>
      {box==="owned" ? (
        <NoteInbox key={actor+"-owned"} actor={actor} box="owned" scope={scheduledScopeKey(actor,null)} permitted={network.ready}
          revalidation={network.epoch} canPublish={paired} bindingVerified={bindingReady} currentBinding={binding} refresh={refresh}/>
      ) : binding&&binding.recipient_id!==actor ? (
        <NoteInbox key={generation+"-"+network.epoch} actor={actor} box="received" scope={scheduledScopeKey(actor,binding)}
          permitted={paired} revalidation={bindingQuery.dataUpdatedAt} canPublish={false} refresh={refresh}/>
      ) : <div className="surface p-4 text-sm" role="status">{bindingReady ? "No tienes un vínculo activo para consultar recibidas." : "Verificando acceso a tus notas recibidas…"}</div>}
      {composeBinding && composeRetained && <DraftDialog actor={actor} key={JSON.stringify(scheduledScopeKey(actor,composeBinding))} binding={composeBinding} recipientName={name} allowed={composeAllowed} onClose={()=>setComposeBinding(null)} onSaved={refresh}/>}
    </section>
  );
}

type Scope = ReturnType<typeof scheduledScopeKey>;
type Cursor = Pick<ScheduledNoteSummary,"created_at"|"id">;
function NoteInbox({ actor,box,scope,permitted,revalidation,canPublish,bindingVerified=false,currentBinding=null,refresh }: {
  actor:string; box:ScheduledBox; scope:Scope; permitted:boolean; revalidation:number; canPublish:boolean;
  bindingVerified?:boolean; currentBinding?:ScheduledBinding|null; refresh:()=>void;
}) {
  const [cursors,setCursors]=useState<(Cursor|null)[]>([null]);
  const [search,setSearch]=useState("");
  const [selected,setSelected]=useState<string|null>(null);
  const [editing,setEditing]=useState<{note:ScheduledNoteDetail,binding:ScheduledBinding}|null>(null);
  const [confirm,setConfirm]=useState<"cancel"|"publish_now"|null>(null);
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false);
  const alive=useRef(true);
  const [error,setError]=useState("");
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const cursor=cursors.at(-1)??null;
  const query=useQuery({
    queryKey:[...scope,box,"list",revalidation,cursor?.created_at??null,cursor?.id??null],
    queryFn:({signal})=>fetchScheduledPage(actor,box,cursor,signal),enabled:permitted,
    staleTime:0,gcTime:0,retry:0,refetchOnMount:"always",refetchOnWindowFocus:"always",refetchOnReconnect:"always",
    refetchInterval:box==="owned"&&permitted ? 30_000 : false,
  });
  const detailQuery=useQuery({
    queryKey:[...scope,box,"detail",revalidation,selected],
    queryFn:({signal})=>fetchScheduledDetail(actor,selected!,box,signal),enabled:permitted&&selected!==null,
    staleTime:0,gcTime:0,retry:0,refetchOnMount:"always",refetchOnWindowFocus:"always",refetchOnReconnect:"always",
    refetchInterval:box==="owned"&&permitted&&selected ? 30_000 : false,
  });
  const listReady=permitted&&readyQuery(query), detailReady=permitted&&readyQuery(detailQuery);
  const rows=listReady?query.data?.items??[]:[];
  const detail=detailReady?detailQuery.data:null;
  const visible=rows.filter((note)=>normalize(note.title+" "+labelFor(NOTE_CATEGORIES,note.category)).includes(normalize(search.trim())));
  const serverNow=query.data?.server_now;
  const canCancel=!!(detail&&detail.is_owner&&serverNow&&(detail.status==="pending"||detail.status==="link_changed")&&Date.parse(detail.release_at)>Date.parse(serverNow));
  const canEdit=!!(detail?.is_owner&&detail.status==="pending"&&canPublish&&currentBinding?.recipient_id===detail.recipient_id);
  const editRetained=!!editing&&keepScheduledDraft(editing.binding,currentBinding,bindingVerified);
  useEffect(()=>{if(editing&&!editRetained)setEditing(null);},[editing,editRetained]);
  function closeDetail(){if(busyRef.current)return;setSelected(null);setEditing(null);setConfirm(null);setError("");}
  async function commitAction(){
    if(!detail||!confirm||busyRef.current||!permitted)return;
    if((confirm==="publish_now"&&!canEdit)||(confirm==="cancel"&&!canCancel))return;
    busyRef.current=true;setBusy(true);setError("");
    try{
      const result=await transitionScheduledNote(actor,detail.id,detail.revision,confirm);
      if(result.id!==detail.id||result.revision!==detail.revision+1)throw Error("No pudimos confirmar el cambio.");
      if(alive.current){setConfirm(null);refresh();}
    }catch(error){if(alive.current){setError(errorText(error));refresh();}}
    finally{busyRef.current=false;if(alive.current)setBusy(false);}
  }
  const previous=()=>{setCursors((p)=>p.length>1?p.slice(0,-1):p);setSearch("");};
  const next=()=>{const last=rows.at(-1);if(last){setCursors((p)=>[...p,{id:last.id,created_at:last.created_at}]);setSearch("");}};
  return <div className="space-y-3 min-w-0">
    <div className="flex flex-wrap gap-2 items-end">
      <div className="min-w-0 flex-1 basis-full sm:basis-auto"><Label htmlFor={"scheduled-search-"+box}>Buscar en esta página</Label>
        <Input id={"scheduled-search-"+box} className="w-full min-w-0" value={search} onChange={(e)=>setSearch(e.target.value)} disabled={!listReady}/></div>
      <Button variant="outline" className={buttonText} onClick={refresh}><RefreshCw className="mr-1 size-4 shrink-0"/> Actualizar</Button>
    </div>
    {!permitted||query.isFetching||!listReady&&!query.isError ? <p role="status" className="surface p-4 text-sm">Verificando acceso…</p> : null}
    {permitted&&query.isError&&<p role="alert" className="surface p-4 text-sm">No se pudo comprobar el contenido. Actualiza para volver a consultar.</p>}
    {listReady&&visible.length===0&&<p className="surface p-4 text-sm text-muted-foreground">{search.trim()?"No hay coincidencias en esta página.":box==="owned"?"Todavía no has programado notas.":"Todavía no hay notas disponibles."}</p>}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2">
      {visible.map((note)=><button type="button" key={note.id} onClick={()=>{setError("");setSelected(note.id);setConfirm(null);}} className="surface min-w-0 flex flex-col items-start gap-2 p-4 text-left focus-visible:ring-2 focus-visible:ring-primary rounded-2xl">
        <div className="flex flex-wrap items-center gap-2"><Badge variant="secondary">{states[note.status]}</Badge><span className="text-xs text-muted-foreground">{labelFor(NOTE_CATEGORIES,note.category)}</span></div>
        <span className="break-words min-w-0 max-w-full font-display text-lg font-semibold">{note.title}</span>
        <span className="text-sm text-muted-foreground flex items-start gap-2 break-all"><CalendarClock className="shrink-0 size-4"/>{note.local_time.slice(0,16).replace("T"," ")} · {note.zone_name}</span>
      </button>)}
    </div>
    {listReady&&(rows.length===30||cursors.length>1)&&<div className="flex flex-wrap gap-2"><Button variant="outline" className={buttonText} disabled={cursors.length===1} onClick={previous}>Anterior</Button><Button variant="outline" className={buttonText} disabled={rows.length!==30} onClick={next}>Siguiente</Button></div>}
    <Dialog open={selected!==null&&!editing} onOpenChange={(open)=>{if(!open)closeDetail();}}>
      <DialogContent presentation="sheet" className="min-w-0">
        <DialogHeader><DialogTitle className="break-words">{detail?.title??"Nota programada"}</DialogTitle><DialogDescription>Contenido verificado con el servidor.</DialogDescription></DialogHeader>
        {detail ? <div className="min-w-0 space-y-4">
          <Badge variant="secondary">{states[detail.status]}</Badge>
          <p className="break-words whitespace-pre-wrap">{detail.content}</p>
          <p className="text-sm text-muted-foreground break-all">Fecha prevista: {detail.local_time.slice(0,16).replace("T"," ")} · {detail.zone_name}</p>
          {detail.status==="link_changed"&&<p className="text-sm">El vínculo original ya no está vigente. Esta nota no se comparte con otros vínculos.</p>}
          {error&&<p role="alert" className="text-sm break-words">{error}</p>}
          {confirm?<div className="surface space-y-3 p-3">
            <p>{confirm==="cancel"?"La nota permanecerá solo para ti, sin publicarse.":"La nota será visible desde ahora para el mismo vínculo. No se enviará un aviso."}</p>
            <div className="flex flex-wrap gap-2"><Button className={buttonText} disabled={busy||!(confirm==="cancel"?canCancel:canEdit)} onClick={commitAction}>{confirm==="cancel"?"Confirmar cancelación":"Confirmar publicación"}</Button>
            <Button variant="outline" className={buttonText} disabled={busy} onClick={()=>setConfirm(null)}>Volver</Button></div>
          </div>:<div className="flex flex-wrap gap-2">
            {canEdit&&<><Button variant="outline" className={buttonText} onClick={()=>{if(currentBinding)setEditing({note:detail,binding:currentBinding});}}>Editar nota</Button><Button className={buttonText} onClick={()=>setConfirm("publish_now")}>Publicar ahora</Button></>}
            {canCancel&&<Button variant="outline" className={buttonText} onClick={()=>setConfirm("cancel")}>Cancelar publicación</Button>}
          </div>}
        </div>: <div role={detailQuery.isError?"alert":"status"} className="text-sm">{detailQuery.isError?"No se pudo comprobar la nota.":detailReady?"La nota ya no está disponible.":"Verificando acceso…"}</div>}
        <DialogFooter><Button variant="outline" className={buttonText} onClick={closeDetail} disabled={busy}>Cerrar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    {editing&&editRetained&&<DraftDialog actor={actor} key={editing.note.id+"-"+editing.note.revision} existing={editing.note} allowed={editRetained&&canPublish} recipientName="el vínculo original" onClose={()=>setEditing(null)} onSaved={()=>{setEditing(null);setSelected(null);refresh();}}/>}
  </div>;
}
function DraftDialog({actor,binding,existing,recipientName,allowed,onClose,onSaved}:{
  actor:string; binding?:ScheduledBinding; existing?:ScheduledNoteDetail; recipientName:string; allowed:boolean; onClose:()=>void; onSaved:()=>void;
}) {
  const [draft,setDraft]=useState<ScheduledDraft>(()=>existing?{title:existing.title,content:existing.content,category:existing.category,local:existing.local_time.slice(0,16),zone:existing.zone_name}:emptyDraft());
  const [preview,setPreview]=useState<{civil:ScheduledCivil;options:ScheduledTimeOption[]}|null>(null);
  const [chosen,setChosen]=useState("");
  const [busy,setBusy]=useState(false),[checking,setChecking]=useState(false),[uncertain,setUncertain]=useState(false);
  const [error,setError]=useState("");
  const active=useRef(true),controller=useRef<AbortController|null>(null),busyRef=useRef(false),attempt=useRef<string|null>(null);
  useEffect(()=>{active.current=true;return()=>{active.current=false;controller.current?.abort();};},[]);
  const enabled=allowed&&!busy&&!checking;
  function change<K extends keyof ScheduledDraft>(key:K,value:ScheduledDraft[K]){
    if(uncertain||busyRef.current)return;
    setDraft((p)=>({...p,[key]:value}));setError("");
    if(key==="local"||key==="zone"){controller.current?.abort();setChecking(false);setPreview(null);setChosen("");}
  }
  async function checkTime(){
    if(!enabled||!validCivilMinute(draft.local)||!validScheduledZone(draft.zone))return;
    controller.current?.abort();
    const current=new AbortController();controller.current=current;
    const civil={local:draft.local,zone:draft.zone};
    setChecking(true);setPreview(null);setChosen("");setError("");
    try{
      const options=await fetchScheduledTimes(actor,civil,current.signal);
      if(!active.current||current.signal.aborted)return;
      setPreview({civil,options});setChosen(options.length===1?(options[0]?.instant??""):"");
    }catch(error){if(active.current&&!current.signal.aborted)setError(errorText(error));}
    finally{if(active.current&&!current.signal.aborted)setChecking(false);}
  }
  async function save(){
    if(!enabled||busyRef.current||!preview||!chosen||!draft.title.trim())return;
    busyRef.current=true;setBusy(true);setError("");
    try{
      validateTimeSelection(preview.options,preview.civil,draft,chosen);
      const verified={...preview,chosen};
      if(existing){
        const receipt=await editScheduledNote(actor,existing.id,existing.revision,draft,verified);
        if(receipt.id!==existing.id||receipt.revision!==existing.revision+1)throw Error("No pudimos confirmar el cambio.");
      }else{
        if(!binding)throw Error("Verifica el vínculo primero.");
        attempt.current??=crypto.randomUUID();
        await createScheduledNote(actor,attempt.current,binding,draft,verified);
      }
      if(active.current){onSaved();onClose();}
    }catch(error){if(active.current){setError(errorText(error));setUncertain(true);}}
    finally{busyRef.current=false;if(active.current)setBusy(false);}
  }
  const verified=!!preview&&!!chosen&&preview.civil.local===draft.local&&preview.civil.zone===draft.zone;
  const inputDisabled=busy||uncertain;
  return <Dialog open onOpenChange={(open)=>{if(!open&&!busyRef.current)onClose();}}>
    <DialogContent presentation="sheet" className="min-w-0">
      <DialogHeader><DialogTitle>{existing?"Editar publicación":"Publicar en una fecha"}</DialogTitle><DialogDescription>Tu nota permanecerá privada hasta la fecha elegida para {recipientName} y solo mientras siga vigente este vínculo.</DialogDescription></DialogHeader>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="space-y-1"><Label htmlFor="sn-title">Título</Label><Input id="sn-title" value={draft.title} disabled={inputDisabled} maxLength={140} className="w-full min-w-0" onChange={(e)=>change("title",e.target.value)}/></div>
        <div className="space-y-1"><Label htmlFor="sn-content">Contenido</Label><Textarea id="sn-content" value={draft.content} disabled={inputDisabled} maxLength={8000} rows={5} className="min-w-0" onChange={(e)=>change("content",e.target.value)}/></div>
        <div className="space-y-1"><Label htmlFor="sn-category">Categoría</Label><select id="sn-category" value={draft.category} disabled={inputDisabled} className="bg-background w-full min-w-0 rounded-xl border p-3" onChange={(e)=>change("category",e.target.value as ScheduledCategory)}>{NOTE_CATEGORIES.map((c)=><option key={c.value} value={c.value}>{c.label}</option>)}</select></div>
        <div className="space-y-1"><Label htmlFor="sn-local">Fecha y hora local</Label><Input id="sn-local" type="datetime-local" value={draft.local} disabled={inputDisabled} step={60} className="w-full min-w-0" onChange={(e)=>change("local",e.target.value)}/></div>
        <div className="space-y-1"><Label htmlFor="sn-zone">Zona horaria (IANA)</Label><Input id="sn-zone" value={draft.zone} disabled={inputDisabled} className="w-full min-w-0" maxLength={128} onChange={(e)=>change("zone",e.target.value)}/><p className="text-xs text-muted-foreground">Ejemplo: America/Guayaquil. Verifica la fecha y el desplazamiento antes de guardar.</p></div>
        <Button variant="outline" className={buttonText} disabled={!enabled||uncertain||!validCivilMinute(draft.local)||!validScheduledZone(draft.zone)} onClick={checkTime}>{checking?"Verificando…":"Verificar fecha"}</Button>
        {preview&&<fieldset className="min-w-0 space-y-2"><legend className="text-sm font-medium">Hora verificada por servidor</legend>
          {preview.options.length===0?<p role="alert" className="text-sm">No hay una hora futura válida. Elige otra fecha u hora.</p>:preview.options.map((option)=><label key={option.instant} className="surface flex gap-2 items-start min-w-0 p-3 text-sm break-words"><input type="radio" name="sn-instant" className="mt-1 shrink-0" checked={chosen===option.instant} disabled={inputDisabled} onChange={()=>setChosen(option.instant)}/><span className="min-w-0 break-words">{draft.local.replace("T"," ")} · {offsetText(option.offset_minutes)}<br/>{draft.zone}</span></label>)}
        </fieldset>}
        <p className="text-sm text-muted-foreground">Tú podrás leer tu nota. La otra persona podrá verla al abrir o actualizar la app; no recibirá una notificación automática.</p>
        {!allowed&&<p role="status" className="text-sm">Verificando el vínculo. No se publicará hasta comprobarlo.</p>}
        {error&&<p role="alert" className="text-sm break-words">{error}</p>}
        {uncertain&&<p className="text-sm">{existing?"No se confirmó el cambio. Cierra y vuelve a abrir la nota para revisar su versión.":"No se confirmó el cambio. Puedes reintentar con los mismos datos o cerrar y revisar tus notas."}</p>}
      </div>
      <DialogFooter><Button variant="outline" className={buttonText} disabled={busy} onClick={onClose}>Cerrar</Button><Button className={buttonText} disabled={!enabled||!verified||!draft.title.trim()||!!existing&&uncertain} onClick={save}>{busy?"Guardando…":uncertain?"Reintentar":existing?"Guardar cambios":"Confirmar fecha y guardar"}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
