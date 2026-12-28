import { useCallback,useEffect,useRef,useState,type KeyboardEvent,type PointerEvent } from "react";
import { createFileRoute,Link } from "@tanstack/react-router";
import { ArrowDown,ArrowLeft,ArrowRight,ArrowUp,BookHeart,Check,ChevronDown,Cloud,DoorOpen,Eraser,Gamepad2,Heart,Map,Minus,Moon,Plus,Redo2,RotateCcw,Save,Sparkles,Sun,Undo2,Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useCouple } from "@/hooks/use-couple";
import { WorldCanvas } from "@/components/world-canvas";
import { WorldAdventures } from "@/components/world-adventures";
import { mergeWorlds } from "@/lib/world-merge";
import { ITEMS,canWalk,findPath,initialWorld,parseWorld,outsideSpawn,insideSpawn,isHouse,type Point,type Scene,type Skin,type HairStyle,type Emote,type DecorId,type WorldDoc } from "@/lib/couple-world";
import { ackWorldSave,chooseNextStep,doorApproach,nextWorldEdit,safeSpawn,shouldAdvanceSimulation,withinDoorReach,worldEquals,presenceRetryMs } from "@/lib/world-engine-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import "@/components/world-pixel.css";

export const Route=createFileRoute("/_authenticated/mundo")({
  head:()=>({meta:[{title:"Nuestro Mundo — Nuestro Espacio"},{name:"description",content:"Explora y decora una casa pixel art con tu pareja."}]}),
  component:MundoPage
});
const skins:{id:Skin;label:string;color:string}[]=[
  {id:"rose",label:"Rosa",color:"#e6789d"},{id:"mint",label:"Menta",color:"#63b8aa"},{id:"lavender",label:"Lila",color:"#a38bd4"},{id:"gold",label:"Miel",color:"#e6af5f"}
];
const hairStyles:{id:HairStyle;label:string}[]=[{id:"short",label:"Corto"},{id:"long",label:"Largo"},{id:"curly",label:"Rizado"},{id:"cap",label:"Gorra"}];
const gestures:{id:Emote;label:string;symbol:string}[]=[{id:"heart",label:"Enviar corazón",symbol:"💗"},{id:"wave",label:"Saludar",symbol:"👋"},{id:"dance",label:"Bailar",symbol:"🎵"}];
const directions:Record<string,[number,number]>={arrowup:[0,-1],w:[0,-1],arrowdown:[0,1],s:[0,1],arrowleft:[-1,0],a:[-1,0],arrowright:[1,0],d:[1,0]};
const formatStatus=(v:string)=>v==="ready"?"Conexión compartida disponible":v==="connecting"?"Conectando con tu espacio…":"Modo local";
type Peer={id:string;x:number;y:number;scene:Scene;skin:Skin;hair:HairStyle;emote:Emote|null;name:string;updated_at:string};
type Remote={world:WorldDoc;updated_at:string};
type SessionProps={userId:string;coupleId:string|null;partnerId:string|null};
const samePoint=(a:Point,b:Point)=>a.x===b.x&&a.y===b.y;

function MundoPage(){
  const {user,loading}=useAuth();
  const {data:couple,isLoading,error,refetch}=useCouple(user?.id);
  if(loading||(user&&isLoading))return <section className="feature-header surface p-8" role="status"><h1 className="font-display text-2xl">Nuestro Mundo</h1><p>Preparando tu espacio…</p></section>;
  if(!user)return <section className="feature-header surface p-8"><h1 className="font-display text-2xl">Nuestro Mundo</h1><p>Inicia sesión para acceder a tu mundo.</p></section>;
  if(error)return <section className="feature-header surface p-8"><h1 className="font-display text-2xl">Nuestro Mundo</h1><p>No pudimos verificar tu espacio compartido.</p><Button onClick={()=>void refetch()}>Reintentar</Button></section>;
  return <WorldSession key={user.id+":"+(couple?.coupleId??"local")} userId={user.id} coupleId={couple?.coupleId??null} partnerId={couple?.partnerId??null}/>;
}

function WorldSession({userId,coupleId,partnerId}:SessionProps){
  const [world,setWorld]=useState<WorldDoc>(initialWorld);
  const [scene,setScene]=useState<Scene>("garden");
  const [hero,setHero]=useState<Point>(outsideSpawn);
  const [skin,setSkin]=useState<Skin>("rose");
  const [hair,setHair]=useState<HairStyle>("short");
  const [emote,setEmote]=useState<Emote|null>(null);
  const [partner,setPartner]=useState<Peer>();
  const [editing,setEditing]=useState(false);
  const [selected,setSelected]=useState<DecorId|null>("flowers");
  const [night,setNight]=useState(false);
  const [zoom,setZoom]=useState(1);
  const [status,setStatus]=useState(coupleId?"connecting":"local");
  const statusRef=useRef(coupleId?"connecting":"local");
  const changeStatus=useCallback((next:string)=>{statusRef.current=next;setStatus(next);},[]);
  const [dirty,setDirty]=useState(false);
  const [saving,setSaving]=useState(false);
  const [conflict,setConflict]=useState(false);
  const [remoteAvailable,setRemoteAvailable]=useState(false);
  const [steps,setSteps]=useState(0);
  const [panel,setPanel]=useState<"decor"|"avatar"|null>(null);
  const worldRef=useRef(world),baseRef=useRef<WorldDoc>(initialWorld());
  const pendingRemote=useRef<Remote|null>(null);
  const sceneRef=useRef<Scene>("garden"),heroRef=useRef<Point>(outsideSpawn);
  const skinRef=useRef<Skin>("rose"),hairRef=useRef<HairStyle>("short");
  const emoteRef=useRef<{name:Emote|null;at:string|null}>({name:null,at:null});
  const emoteTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const dirtyRef=useRef(false),savingRef=useRef(false),conflictRef=useRef(false);
  const savedVersion=useRef<string|null>(null);
  const epoch=useRef(0),loadBusy=useRef(false),editingRef=useRef(false);
  const walkTimer=useRef<ReturnType<typeof setInterval>|null>(null);
  const holdTimer=useRef<ReturnType<typeof setInterval>|null>(null);
  const pathRef=useRef<Point[]>([]);
  const targetRef=useRef<Point|null>(null);
  const heldKey=useRef<string|null>(null);
  const undoRef=useRef<WorldDoc[]>([]),redoRef=useRef<WorldDoc[]>([]);
  const bucket="ne-world-"+(coupleId??userId);
  const decor=world[scene];

  const markConflict=useCallback((value:boolean,remote:Remote|null=null)=>{
    conflictRef.current=value;pendingRemote.current=remote;
    setConflict(value);setRemoteAvailable(!!remote);
  },[]);
  const persist=useCallback((next:WorldDoc,isDirty:boolean,base?:WorldDoc,version?:string|null)=>{
    try{
      localStorage.setItem(bucket,JSON.stringify(next));
      localStorage.setItem(bucket+":dirty",isDirty?"1":"0");
      if(base)localStorage.setItem(bucket+":base",JSON.stringify(base));
      if(version!==undefined){if(version===null)localStorage.removeItem(bucket+":version");else localStorage.setItem(bucket+":version",version);}
      return true;
    }catch{return false;}
  },[bucket]);
  const updateHero=useCallback((point:Point,countStep=false)=>{
    heroRef.current=point;setHero(point);
    if(countStep)setSteps(n=>n+1);
  },[]);
  const stopWalk=useCallback(()=>{
    pathRef.current=[];targetRef.current=null;
    if(walkTimer.current){clearInterval(walkTimer.current);walkTimer.current=null;}
  },[]);
  const stopHold=useCallback(()=>{
    heldKey.current=null;
    if(holdTimer.current){clearInterval(holdTimer.current);holdTimer.current=null;}
  },[]);
  const stopAll=useCallback(()=>{stopWalk();stopHold();},[stopWalk,stopHold]);
  const setDocument=useCallback((next:WorldDoc,isDirty:boolean)=>{
    worldRef.current=next;setWorld(next);dirtyRef.current=isDirty;setDirty(isDirty);
    const current=heroRef.current;
    if(!canWalk(sceneRef.current,current.x,current.y,next[sceneRef.current]))updateHero(safeSpawn(sceneRef.current,current,next[sceneRef.current]));
  },[updateHero]);
  const apply=useCallback((next:WorldDoc)=>{
    if(worldEquals(next,worldRef.current))return;
    undoRef.current=[...undoRef.current.slice(-49),worldRef.current];redoRef.current=[];
    const changed=!worldEquals(next,baseRef.current);
    setDocument(next,changed);
    if(!persist(next,changed))toast.error("No se pudo guardar la versión local");
  },[persist,setDocument]);
  const restoreHistory=(direction:"undo"|"redo")=>{
    const from=direction==="undo"?undoRef:redoRef,to=direction==="undo"?redoRef:undoRef;
    const next=from.current.pop();if(!next)return;
    to.current=[...to.current.slice(-49),worldRef.current];
    const changed=!worldEquals(next,baseRef.current);
    setDocument(next,changed);persist(next,changed);
  };

  const loadRemote=useCallback(async(force=false)=>{
    if(!coupleId||loadBusy.current||(!force&&savingRef.current))return;
    loadBusy.current=true;
    const requestEpoch=epoch.current;
    try{
      const {data,error}=await supabase.from("couple_worlds" as any).select("world,updated_at").eq("couple_id",coupleId).maybeSingle();
      if(requestEpoch!==epoch.current)return;
      if(error)throw error;
      const row=data as {world:unknown;updated_at:string}|null;
      if(row){
        const remote=parseWorld(row.world);
        if(dirtyRef.current){
          if(savedVersion.current!==row.updated_at)markConflict(true,{world:remote,updated_at:row.updated_at});
          else if(conflictRef.current)markConflict(false);
        }else if(savedVersion.current===row.updated_at&&worldEquals(worldRef.current,remote)){
          markConflict(false);
        }else{
          baseRef.current=remote;savedVersion.current=row.updated_at;
          markConflict(false);setDocument(remote,false);
          undoRef.current=[];redoRef.current=[];
          persist(remote,false,remote,row.updated_at);
        }
      }else if(savedVersion.current!==null){
        markConflict(true,null);
      }else if(conflictRef.current) markConflict(false);
      changeStatus("ready");
    }catch{if(requestEpoch===epoch.current)changeStatus("local");}
    finally{if(requestEpoch===epoch.current)loadBusy.current=false;}
  },[coupleId,markConflict,persist,setDocument,changeStatus]);

  // The keyed session remounts on identity/space change. Epochs also reject late network responses.
  useEffect(()=>{
    const currentEpoch=++epoch.current;
    let next=initialWorld(),lastVersion:string|null=null,base=initialWorld(),isDirty=false;
    try{
      const cached=localStorage.getItem(bucket);
      if(cached)next=parseWorld(JSON.parse(cached));
      const rawBase=localStorage.getItem(bucket+":base");
      if(rawBase)base=parseWorld(JSON.parse(rawBase));
      lastVersion=localStorage.getItem(bucket+":version");
      isDirty=!!cached&&(localStorage.getItem(bucket+":dirty")==="1"||!lastVersion);
      const oldSkin=localStorage.getItem("ne-world-skin-"+userId) as Skin;
      if(skins.some(s=>s.id===oldSkin)){skinRef.current=oldSkin;setSkin(oldSkin);}
      const oldHair=localStorage.getItem("ne-world-hair-"+userId) as HairStyle;
      if(hairStyles.some(h=>h.id===oldHair)){hairRef.current=oldHair;setHair(oldHair);}
      setZoom(window.matchMedia("(max-width: 640px)").matches?1.5:1);
    }catch{}
    baseRef.current=base;savedVersion.current=lastVersion;
    loadBusy.current=false;savingRef.current=false;markConflict(false);
    setDocument(next,isDirty);changeStatus(coupleId?"connecting":"local");
    if(coupleId)void loadRemote();
    return()=>{if(epoch.current===currentEpoch)epoch.current++;stopAll();if(emoteTimer.current)clearTimeout(emoteTimer.current);};
  },[bucket,coupleId,userId,markConflict,setDocument,loadRemote,stopAll,changeStatus]);

  // Private presence stays inside the current couple. Hidden tabs do not poll or write.
  useEffect(()=>{
    if(!coupleId)return;
    let active=true,presenceBusy=false,refreshBusy=false,lastSent=0,lastSignature="";
    let readFailures=0,writeFailures=0,nextRead=0,nextWrite=0;
    const visible=()=>active&&document.visibilityState==="visible";
    const refresh=async()=>{
      if(!visible()||statusRef.current!=="ready"||!partnerId||refreshBusy||Date.now()<nextRead)return;
      refreshBusy=true;
      try{
        const {data,error}=await supabase.from("couple_world_players" as any).select("user_id,x,y,scene,skin,hair,emote,emote_at,name,updated_at").eq("couple_id",coupleId).eq("user_id",partnerId).maybeSingle();
        if(error)throw error;
        if(!active)return;
        readFailures=0;nextRead=0;
        const p=data as {user_id:string;x:number;y:number;scene:string;skin:string;hair:string;emote:string|null;emote_at:string|null;name:string;updated_at:string}|null;
        if(!p||Date.now()-Date.parse(p.updated_at)>20000||!["home","garden"].includes(p.scene)||!Number.isInteger(p.x)||!Number.isInteger(p.y)||p.x<0||p.x>=28||p.y<0||p.y>=20){setPartner(undefined);return;}
        setPartner({id:p.user_id,x:p.x,y:p.y,scene:p.scene as Scene,skin:skins.find(s=>s.id===p.skin)?.id??"mint",hair:hairStyles.find(s=>s.id===p.hair)?.id??"short",
          emote:p.emote_at&&Date.now()-Date.parse(p.emote_at)<5500&&gestures.some(g=>g.id===p.emote)?p.emote as Emote:null,name:p.name,updated_at:p.updated_at});
      }catch{nextRead=Date.now()+presenceRetryMs(++readFailures);}finally{refreshBusy=false;}
    };
    const presence=async()=>{
      if(!visible()||statusRef.current!=="ready"||!partnerId||presenceBusy||Date.now()<nextWrite)return;
      const pos=heroRef.current,gesture=emoteRef.current;
      const signature=[pos.x,pos.y,sceneRef.current,skinRef.current,hairRef.current,gesture.name,gesture.at].join("|");
      if(signature===lastSignature&&Date.now()-lastSent<12000)return;
      presenceBusy=true;
      try{
        const {error}=await supabase.from("couple_world_players" as any).upsert({couple_id:coupleId,user_id:userId,x:pos.x,y:pos.y,scene:sceneRef.current,skin:skinRef.current,hair:hairRef.current,name:"Mi amor",emote:gesture.name,emote_at:gesture.at} as any,{onConflict:"couple_id,user_id"});
        if(error)throw error;
        lastSignature=signature;lastSent=Date.now();writeFailures=0;nextWrite=0;
      }catch{nextWrite=Date.now()+presenceRetryMs(++writeFailures);}finally{presenceBusy=false;}
    };
    const channel=supabase.channel("couple-world-db-"+coupleId)
      .on("postgres_changes",{event:"*",schema:"public",table:"couple_world_players",filter:"couple_id=eq."+coupleId},()=>void refresh())
      .on("postgres_changes",{event:"*",schema:"public",table:"couple_worlds",filter:"couple_id=eq."+coupleId},()=>{if(visible())void loadRemote();});
    channel.subscribe();
    void refresh();void presence();
    const tick=setInterval(()=>{if(visible()){void presence();void refresh();}},1800);
    const onVisible=()=>{if(visible()){void loadRemote();void refresh();void presence();}else stopAll();};
    document.addEventListener("visibilitychange",onVisible);
    window.addEventListener("blur",stopAll);
    return()=>{active=false;clearInterval(tick);void supabase.removeChannel(channel);document.removeEventListener("visibilitychange",onVisible);window.removeEventListener("blur",stopAll);};
  },[coupleId,partnerId,userId,loadRemote,stopAll]);

  const step=useCallback((dx:number,dy:number)=>{
    if(!shouldAdvanceSimulation(document.visibilityState,editingRef.current))return false;
    const next={x:heroRef.current.x+dx,y:heroRef.current.y+dy};
    if(!canWalk(sceneRef.current,next.x,next.y,worldRef.current[sceneRef.current]))return false;
    updateHero(next,true);return true;
  },[updateHero]);
  const changeScene=useCallback(()=>{
    if(!withinDoorReach(sceneRef.current,heroRef.current))return false;
    stopAll();
    const next:Scene=sceneRef.current==="garden"?"home":"garden";
    sceneRef.current=next;setScene(next);
    setSelected(current=>current===null||ITEMS.some(item=>item.id===current&&(item.scene==="both"||item.scene===next))?current:(next==="garden"?"flowers":"plant"));
    updateHero(safeSpawn(next,next==="garden"?outsideSpawn:insideSpawn,worldRef.current[next]));
    return true;
  },[stopAll,updateHero]);
  const visit=useCallback((point:Point,enter=false)=>{
    if(editingRef.current)return;
    stopAll();
    const area=sceneRef.current,map=worldRef.current[area];
    if(!canWalk(area,point.x,point.y,map)){toast.info("Ese lugar no está disponible");return;}
    if(samePoint(heroRef.current,point)){if(enter)changeScene();return;}
    pathRef.current=findPath(area,heroRef.current,point,map);
    if(!pathRef.current.length){toast.info("No hay un camino disponible");return;}
    targetRef.current=point;
    const run=()=>{
      if(!shouldAdvanceSimulation(document.visibilityState,editingRef.current)||sceneRef.current!==area){stopWalk();return;}
      const current=heroRef.current,goal=targetRef.current;
      if(!goal){stopWalk();return;}
      if(samePoint(current,goal)){stopWalk();if(enter)changeScene();return;}
      const cached=pathRef.current.shift(),currentMap=worldRef.current[area];
      const next=chooseNextStep(area,current,goal,currentMap,cached);
      if(!next){stopWalk();toast.info("El camino cambió. Elige otro lugar.");return;}
      if(!cached||!samePoint(cached,next))pathRef.current=findPath(area,next,goal,currentMap);
      updateHero(next,true);
      if(samePoint(next,goal)){stopWalk();if(enter)changeScene();}
    };
    walkTimer.current=setInterval(run,115);run();
  },[changeScene,stopAll,stopWalk,updateHero]);
  const goThroughDoor=useCallback(()=>{
    if(editingRef.current){toast.info("Termina de decorar antes de cambiar de escena");return;}
    if(!changeScene())visit(doorApproach(sceneRef.current),true);
  },[changeScene,visit]);
  const startHold=(key:string,dx:number,dy:number)=>{
    if(heldKey.current===key)return;
    stopAll();heldKey.current=key;step(dx,dy);
    holdTimer.current=setInterval(()=>{if(heldKey.current!==key)return;step(dx,dy);},120);
  };
  const keyDown=(event:KeyboardEvent<HTMLElement>)=>{
    if(event.target!==event.currentTarget)return;
    const key=event.key.toLowerCase(),direction=directions[key];
    if(direction){event.preventDefault();startHold(key,...direction);}
    else if(key==="e"&&!event.repeat){event.preventDefault();goThroughDoor();}
  };
  const keyUp=(event:KeyboardEvent<HTMLElement>)=>{if(heldKey.current===event.key.toLowerCase())stopHold();};
  useEffect(()=>{const stop=()=>{if(document.visibilityState!=="visible")stopAll();};document.addEventListener("visibilitychange",stop);window.addEventListener("blur",stopAll);
    const up=(e:globalThis.KeyboardEvent)=>{if(heldKey.current===e.key.toLowerCase())stopHold();};
    window.addEventListener("keyup",up);
    return()=>{document.removeEventListener("visibilitychange",stop);window.removeEventListener("blur",stopAll);window.removeEventListener("keyup",up);};
  },[stopAll,stopHold]);
  const toggleEditing=()=>{
    stopAll();const next=!editingRef.current;editingRef.current=next;setEditing(next);
    if(next)setPanel("decor");
    else setPanel(null);
  };
  const clickTile=(p:Point)=>{
    if(editingRef.current){
      const result=nextWorldEdit(worldRef.current,sceneRef.current,p,heroRef.current,selected,partner?.scene===sceneRef.current?partner:undefined);
      if(!result.ok){toast.info(result.reason);return;}
      apply(result.world);return;
    }
    if(sceneRef.current==="garden"&&isHouse(p.x,p.y)){goThroughDoor();return;}
    if(sceneRef.current==="home"&&p.y>=18&&Math.abs(p.x-13)<=1){goThroughDoor();return;}
    visit(p);
  };

  const save=async()=>{
    if(!coupleId){toast.info("Vincula a tu pareja para guardar el mundo en común");return;}
    if(savingRef.current||!dirtyRef.current||conflictRef.current||status!=="ready")return;
    const requestEpoch=epoch.current,snapshot=worldRef.current,version=savedVersion.current;
    if(new TextEncoder().encode(JSON.stringify(snapshot)).length>30_000){toast.error("El mundo ocupa demasiado espacio para sincronizar; tu copia local se conserva.");return;}
    savingRef.current=true;setSaving(true);
    try{
      const table=supabase.from("couple_worlds" as any);
      const {data,error}=version?await table.update({world:snapshot,updated_by:userId} as any).eq("couple_id",coupleId).eq("updated_at",version).select("updated_at").maybeSingle()
        :await table.insert({couple_id:coupleId,world:snapshot,updated_by:userId} as any).select("updated_at").maybeSingle();
      if(requestEpoch!==epoch.current)return;
      if(error&&(error.code==="23505"||error.code==="409")){markConflict(true);await loadRemote(true);return;}
      if(error)throw error;
      if(!data){markConflict(true);toast.error("Tu pareja guardó otra versión. Revisa los cambios antes de guardar.");await loadRemote(true);return;}
      const nextVersion=(data as unknown as {updated_at:string}).updated_at;
      const ack=ackWorldSave(snapshot,worldRef.current,nextVersion);
      savedVersion.current=ack.version;baseRef.current=ack.base;
      markConflict(false);setDocument(ack.world,ack.dirty);
      persist(ack.world,ack.dirty,ack.base,ack.version);
      changeStatus("ready");
      toast.success(ack.dirty?"Guardamos la versión enviada. Tienes nuevos cambios pendientes.":"Mundo guardado para los dos");
    }catch{if(requestEpoch===epoch.current){changeStatus("local");toast.error("No se pudo sincronizar. Tu versión local se conserva.");}}
    finally{if(requestEpoch===epoch.current){savingRef.current=false;setSaving(false);if(!conflictRef.current)void loadRemote();}}
  };
  const exportBackup=()=>{
    const blob=new Blob([JSON.stringify(worldRef.current,null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="nuestro-mundo-respaldo.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const combineChanges=()=>{
    const latest=pendingRemote.current;if(!latest)return;
    const {merged,conflicts}=mergeWorlds(baseRef.current,worldRef.current,latest.world);
    baseRef.current=latest.world;savedVersion.current=latest.updated_at;
    undoRef.current=[];redoRef.current=[];const changed=!worldEquals(merged,latest.world);
    markConflict(false);setDocument(merged,changed);persist(merged,changed,latest.world,latest.updated_at);
    toast.info(conflicts.length?"Se unieron ambos mundos. En "+conflicts.length+" casilla(s) disputadas se conservaron tus cambios.":"Se unieron los cambios de ambos.");
  };
  const chooseSkin=(next:Skin)=>{skinRef.current=next;setSkin(next);try{localStorage.setItem("ne-world-skin-"+userId,next);}catch{}};
  const chooseHair=(next:HairStyle)=>{hairRef.current=next;setHair(next);try{localStorage.setItem("ne-world-hair-"+userId,next);}catch{}};
  const sendGesture=(value:Emote)=>{
    if(emoteTimer.current)clearTimeout(emoteTimer.current);
    emoteRef.current={name:value,at:new Date().toISOString()};setEmote(value);
    emoteTimer.current=setTimeout(()=>{emoteRef.current={name:null,at:null};setEmote(null);},4700);
  };
  const options=ITEMS.filter(item=>item.scene==="both"||item.scene===scene);
  const moveButton=(key:string,dx:number,dy:number,label:string,Icon:typeof ArrowUp)=><Button variant="outline" size="icon" aria-label={label} disabled={editing}
    onPointerDown={(event:PointerEvent<HTMLButtonElement>)=>{event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);startHold(key,dx,dy);}}
    onPointerUp={stopHold} onPointerCancel={stopHold} onLostPointerCapture={stopHold}
    onClick={e=>{if(e.detail===0){stopAll();step(dx,dy);}}}><Icon className="size-5"/></Button>;

  return <section aria-labelledby="world-heading" className="pixel-world mx-auto max-w-6xl space-y-5">
    <header className="feature-header pixel-hero surface">
      <div><span className="pixel-eyebrow"><Gamepad2 className="size-4"/> Tu rincón para dos</span>
        <h1 id="world-heading" className="font-display">Nuestro Mundo</h1>
        <p>Explora, decora y vive aventuras en pareja.</p></div>
      <div className="pixel-hero-actions">
        <Button asChild variant="outline"><Link to="/libro"><BookHeart className="size-4"/>Álbum</Link></Button>
        <Button disabled={!coupleId||saving||!dirty||conflict||status!=="ready"} onClick={()=>void save()}><Save className="size-4"/>{saving?"Guardando…":dirty?"Guardar cambios":"Guardado"}</Button>
      </div>
    </header>
    <div className="pixel-status-bar" role="status">
      <div className="pixel-status-details"><strong>{world.name||"Nuestro rincón"}</strong><span className="pixel-pill">{scene==="garden"?"🌷 Jardín":"🏡 Casa"}</span><span className="pixel-pill" data-testid="world-steps">{steps} pasos</span></div>
      <div className="pixel-sync"><span className={"pixel-dot "+(status==="ready"?"pixel-dot-ready":"")}/>{formatStatus(status)}{dirty?" · cambios locales":""}{partner?.scene===scene?" · pareja presente":""}
        {coupleId&&status==="local"&&<Button variant="ghost" size="sm" onClick={()=>void loadRemote(true)}>Reconectar</Button>}</div>
    </div>
    {conflict&&<div role="alert" className="pixel-conflict surface">
      <p><strong>Hay cambios de otro dispositivo.</strong> Tu versión local está protegida. No se guardarán cambios hasta comparar ambas versiones.</p>
      <div><Button variant="outline" size="sm" onClick={exportBackup}>Descargar respaldo</Button>
        {remoteAvailable?<Button size="sm" onClick={combineChanges}>Combinar cambios</Button>:<Button size="sm" onClick={()=>void loadRemote(true)}>Volver a comprobar</Button>}</div>
    </div>}
    <div className="pixel-playground">
      <div className="pixel-frame">
        <div className="pixel-toolbar">
          <div className="pixel-location"><span>{night?"🌙":"☀️"}</span><div><b>{scene==="garden"?"Jardín de los dos":"Hogar de los dos"}</b><small>{night?"Noche serena":"Primavera · Día"}</small></div></div>
          <div className="pixel-toolset">
            <Button variant="ghost" size="icon" aria-label="Alejar mapa" disabled={zoom<=1} onClick={()=>setZoom(v=>Math.max(1,v-.5))}><Minus className="size-4"/></Button>
            <span className="pixel-zoom">{zoom}×</span>
            <Button variant="ghost" size="icon" aria-label="Acercar mapa" disabled={zoom>=2.5} onClick={()=>setZoom(v=>Math.min(2.5,v+.5))}><Plus className="size-4"/></Button>
            <Button variant="ghost" size="icon" aria-label={night?"Cambiar a día":"Cambiar a noche"} onClick={()=>setNight(v=>!v)}>{night?<Sun className="size-4"/>:<Moon className="size-4"/>}</Button>
          </div>
        </div>
        <WorldCanvas scene={scene} hero={hero} skin={skin} hair={hair} emote={emote} {...partner?.scene===scene?{partner}:{}}
          decor={decor} editing={editing} selected={selected} night={night} zoom={zoom} onTile={clickTile} onKeyDown={keyDown} onKeyUp={keyUp}/>
        <div className="pixel-map-footer">
          <span data-testid="world-position" aria-label={"Casilla "+(hero.x+1)+", "+(hero.y+1)}><Map className="size-3.5"/> {hero.x+1} · {hero.y+1}</span>
          <span>{editing?"Toca el mapa para "+(selected===null?"retirar":"colocar")+" objetos":"Toca el mapa para caminar"}</span>
          <span>{partner?.scene===scene?"💗 Juntos aquí":"🌿 A tu ritmo"}</span>
        </div>
      </div>
      <aside className="pixel-controls surface">
        <div className="pixel-control-heading"><span><Gamepad2 className="size-4"/> Explorar</span><span className="pixel-engine-label">Phaser 3</span></div>
        <div className="pixel-dpad">
          <span/>{moveButton("up",0,-1,"Arriba",ArrowUp)}<span/>
          {moveButton("left",-1,0,"Izquierda",ArrowLeft)}<Button size="icon" variant="outline" aria-label="Volver al punto de inicio" onClick={()=>visit(safeSpawn(scene,scene==="garden"?outsideSpawn:insideSpawn,decor))}><RotateCcw className="size-4"/></Button>{moveButton("right",1,0,"Derecha",ArrowRight)}
          <span/>{moveButton("down",0,1,"Abajo",ArrowDown)}<span/>
        </div>
        <p className="pixel-help">Mantén pulsado para caminar. Enfoca el mapa y usa WASD o flechas.</p>
        <Button variant="outline" className="pixel-full" onClick={goThroughDoor} disabled={editing}><DoorOpen className="size-4"/>{scene==="garden"?"Entrar a casa":"Volver al jardín"}</Button>
        <Button variant={editing?"default":"outline"} className="pixel-full" aria-pressed={editing} onClick={toggleEditing}>{editing?<Check className="size-4"/>:<Sparkles className="size-4"/>}{editing?"Terminar decoración":"Decorar"}</Button>
        <span className="pixel-help"><Users className="size-4"/>{partnerId?"Espacio vinculado":"Vincula a tu pareja en Ajustes"}</span>
      </aside>
    </div>
    <section className="pixel-workshop surface">
      <div className="pixel-workshop-head">
        <h2><Sparkles className="size-5"/> Taller creativo</h2>
        <div className="pixel-panel-tabs">
          <button type="button" aria-expanded={panel==="decor"} onClick={()=>setPanel(v=>v==="decor"?null:"decor")}>Decoración <ChevronDown className="size-4"/></button>
          <button type="button" aria-expanded={panel==="avatar"} onClick={()=>setPanel(v=>v==="avatar"?null:"avatar")}>Personaje <ChevronDown className="size-4"/></button>
        </div>
      </div>
      {panel==="decor"&&<div className="pixel-panel" aria-label="Herramientas de decoración">
        <div className="pixel-editor-head">
          <p>{editing?"Selecciona un objeto y toca una casilla.":"Activa «Decorar» para cambiar el mapa."}</p>
          <div><Button size="sm" variant="outline" onClick={()=>restoreHistory("undo")} disabled={!undoRef.current.length}><Undo2 className="size-4"/> Deshacer</Button><Button size="sm" variant="outline" onClick={()=>restoreHistory("redo")} disabled={!redoRef.current.length}><Redo2 className="size-4"/> Rehacer</Button></div>
        </div>
        <div className="pixel-items" role="group" aria-label="Muebles y decoraciones">
          <button type="button" aria-pressed={selected===null} onClick={()=>{setSelected(null);if(!editingRef.current)toggleEditing();}}><Eraser className="size-5"/>Retirar</button>
          {options.map(item=><button type="button" key={item.id} aria-pressed={selected===item.id} onClick={()=>{setSelected(item.id);if(!editingRef.current)toggleEditing();}}><span aria-hidden="true">{item.icon}</span>{item.name}</button>)}
        </div>
        <label className="pixel-name">Nombre de su mundo<Input type="text" maxLength={48} value={world.name} onChange={event=>apply({...worldRef.current,name:event.target.value})}/></label>
      </div>}
      {panel==="avatar"&&<div className="pixel-panel pixel-avatar-panel" aria-label="Personaliza tu personaje">
        <div><h3>Atuendo</h3><div className="pixel-swatches">{skins.map(option=><button key={option.id} type="button" aria-label={"Atuendo "+option.label} aria-pressed={skin===option.id} onClick={()=>chooseSkin(option.id)}><span style={{backgroundColor:option.color}}/>{option.label}</button>)}</div></div>
        <div><h3>Peinado</h3><div className="pixel-avatar-actions">{hairStyles.map(style=><Button key={style.id} size="sm" aria-pressed={hair===style.id} variant={hair===style.id?"default":"outline"} onClick={()=>chooseHair(style.id)}>{style.label}</Button>)}</div></div>
        <div><h3>Gestos para tu pareja</h3><div className="pixel-avatar-actions">{gestures.map(gesture=><Button key={gesture.id} size="sm" variant="outline" onClick={()=>sendGesture(gesture.id)}>{gesture.symbol} {gesture.label}</Button>)}</div></div>
      </div>}
      {!panel&&<p className="pixel-help">Decora cada rincón o cambia tu avatar. Los cambios visuales del mundo se guardan localmente hasta sincronizar.</p>}
    </section>
    <WorldAdventures userId={userId} scene={scene} hero={hero} steps={steps} furnitureCount={Object.keys(world.garden).length+Object.keys(world.home).length}/>
    <footer className="pixel-foot"><Cloud className="size-4"/> Las decoraciones se guardan en este dispositivo. «Guardar cambios» sincroniza el mundo compartido. <Button variant="ghost" size="sm" onClick={exportBackup}>Descargar copia</Button></footer>
  </section>;
}
