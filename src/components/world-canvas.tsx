import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Gamepad2, LoaderCircle, RefreshCw } from "lucide-react";
import { type WorldRenderState } from "@/lib/world-phaser-engine";
import { Button } from "@/components/ui/button";
import { createClientOnlyFn } from "@tanstack/react-start";
const loadWorldEngine=createClientOnlyFn(()=>import("@/lib/world-phaser-engine"));

type Props=Omit<WorldRenderState,"reducedMotion"> & {
  onKeyDown?: (event:KeyboardEvent<HTMLElement>)=>void;
  onKeyUp?: (event:KeyboardEvent<HTMLElement>)=>void;
};
/** Phaser is pulled into its own client chunk, never evaluated during SSR. */
export function WorldCanvas(props:Props) {
  const host=useRef<HTMLDivElement>(null);
  const state=useRef<WorldRenderState>({...props,reducedMotion:false});
  state.current={...props,reducedMotion:state.current.reducedMotion};
  const [status,setStatus]=useState<"loading"|"ready"|"error">("loading");
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const el=host.current;if(!el)return;
    let active=true;
    let engine:ReturnType<typeof import("@/lib/world-phaser-engine")["startWorldEngine"]>|undefined;
    const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion=()=>{state.current.reducedMotion=motion.matches;};
    const onVisibility=()=>engine?.setVisible(document.visibilityState==="visible");
    onMotion();
    motion.addEventListener("change",onMotion);
    document.addEventListener("visibilitychange",onVisibility);
    setStatus("loading");
    loadWorldEngine().then(module=>{
      if(!active)return;
      engine=module.startWorldEngine(el,()=>state.current,()=>{
        if(!active)return;
        setStatus("ready");
        // Phaser owns the canvas; focus stays on its labelled wrapper.
        el.querySelector("canvas")?.setAttribute("aria-hidden","true");
        onVisibility();
      });
    }).catch(()=>{
      if(active)setStatus("error");
    });
    return()=>{
      active=false;engine?.destroy();motion.removeEventListener("change",onMotion);
      document.removeEventListener("visibilitychange",onVisibility);
    };
  },[attempt]);
  return <div className="pixel-viewport" role="region" aria-label="Mapa de Nuestro Mundo. Usa flechas o W A S D para moverte y E para entrar o salir." tabIndex={0}
    data-engine={status==="ready"?"phaser-3.90":status}
    onKeyDown={props.onKeyDown} onKeyUp={props.onKeyUp}
    onPointerDown={e=>e.currentTarget.focus({preventScroll:true})}>
    <div ref={host} className="pixel-game-host" aria-hidden="true"/>
    {status!=="ready"&&<div className="pixel-game-loading" role="status">
      {status==="loading"?<><LoaderCircle className="size-7 motion-safe:animate-spin"/><span>Preparando el mundo…</span></>:<><Gamepad2 className="size-8"/><p>No se pudo iniciar el motor.</p><Button variant="outline" size="sm" onClick={()=>setAttempt(i=>i+1)}><RefreshCw className="size-4 mr-2"/>Reintentar</Button></>}
    </div>}
  </div>;
}
