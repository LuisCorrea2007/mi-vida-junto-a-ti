import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Layers2, Maximize2, Minimize2, Play, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ndsGamepadInputs } from "@/lib/retro-input";

export function RetroNdsPanel({
  onBack,
  onOpenChange,
  navigationBlocked,
}: {
  onBack: () => void;
  onOpenChange: (open: boolean) => void;
  navigationBlocked: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [padEnabled,setPadEnabled]=useState(false);
  const [padDetected,setPadDetected]=useState(false);
  const frameRef=useRef<HTMLIFrameElement>(null);
  const padSignature=useRef("");
  // Only raw bounded button indices cross into the opaque local iframe, never account information.
  useEffect(()=>{
    const neutral=()=>{
      frameRef.current?.contentWindow?.postMessage({type:"ne-nds-pad-v1",inputs:[]},"*");
      padSignature.current="";
    };
    if(!open||!padEnabled||navigationBlocked||confirmExit||typeof navigator.getGamepads!=="function"){
      neutral();setPadDetected(false);return;
    }
    let id=0,last=-100,present=false,requireNeutral=true,padIndex=-1;
    const poll=(now:number)=>{
      id=requestAnimationFrame(poll);
      if(now-last<30)return;last=now;
      let pad:Gamepad|undefined;
      try{if(!document.hidden&&document.hasFocus())pad=Array.from(navigator.getGamepads()).find(p=>p?.connected&&p.mapping==="standard")??undefined;}catch{}
      if(present!==Boolean(pad)){present=Boolean(pad);setPadDetected(present);}
      if(padIndex!==(pad?.index??-1)){padIndex=pad?.index??-1;requireNeutral=true;neutral();}
      const current=pad?ndsGamepadInputs(pad):[];
      if(!pad)requireNeutral=true;
      else if(requireNeutral&&!current.length)requireNeutral=false;
      const inputs=requireNeutral?[]:current;
      const signature=inputs.join(",");
      if(signature!==padSignature.current){
        frameRef.current?.contentWindow?.postMessage({type:"ne-nds-pad-v1",inputs},"*");
        padSignature.current=signature;
      }
    };
    id=requestAnimationFrame(poll);
    const clear=()=>{requireNeutral=true;neutral();};
    window.addEventListener("blur",clear);document.addEventListener("visibilitychange",clear);
    return()=>{cancelAnimationFrame(id);neutral();window.removeEventListener("blur",clear);document.removeEventListener("visibilitychange",clear);};
  },[open,padEnabled,navigationBlocked,confirmExit]);
  const [expanded, setExpanded] = useState<"none" | "native" | "fixed">("none");
  const panelRef = useRef<HTMLElement>(null);
  const expandRef = useRef<HTMLButtonElement>(null);
  const modeRef = useRef<typeof expanded>("none");
  const generation = useRef(0);
  const mounted = useRef(true);
  const pendingRef = useRef(false);
  const blockedRef = useRef(navigationBlocked);
  blockedRef.current = navigationBlocked;
  const [pending, setPending] = useState(false);
  const setMode = (mode: typeof expanded) => {
    modeRef.current = mode;
    setExpanded(mode);
  };
  const exit = useCallback(() => {
    ++generation.current;
    pendingRef.current = false;
    setPending(false);
    modeRef.current = "none";
    setExpanded("none");
    if (document.fullscreenElement === panelRef.current)
      void document.exitFullscreen().catch(() => {});
    // Do not steal focus from an app-owned navigation confirmation.
    if (!blockedRef.current) expandRef.current?.focus({ preventScroll: true });
  }, []);
  const expand = async () => {
    if (pendingRef.current || blockedRef.current) return;
    if (modeRef.current !== "none") {
      exit();
      return;
    }
    const panel = panelRef.current;
    if (!panel) return;
    const token = ++generation.current;
    pendingRef.current = true;
    setPending(true);
    const stillCurrent = () =>
      mounted.current &&
      token === generation.current &&
      panelRef.current === panel &&
      !blockedRef.current;
    try {
      if (!panel.requestFullscreen) throw Error("Fullscreen unsupported");
      await panel.requestFullscreen();
      if (!stillCurrent()) {
        if (document.fullscreenElement === panel) void document.exitFullscreen().catch(() => {});
        return;
      }
      setMode(document.fullscreenElement === panel ? "native" : "fixed");
    } catch {
      if (stillCurrent()) setMode("fixed");
    } finally {
      if (stillCurrent()) {
        pendingRef.current = false;
        setPending(false);
      }
    }
  };
  useEffect(() => {
    mounted.current = true;
    const panel = panelRef.current;
    const onFullscreen = () => {
      if (!document.fullscreenElement && modeRef.current === "native") exit();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && modeRef.current === "fixed") exit();
    };
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("keydown", onKey);
    return () => {
      mounted.current = false;
      ++generation.current;
      pendingRef.current = false;
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("keydown", onKey);
      if (document.fullscreenElement === panel) void document.exitFullscreen().catch(() => {});
    };
  }, [exit]);
  useEffect(() => {
    if (navigationBlocked && (modeRef.current !== "none" || pendingRef.current)) exit();
  }, [navigationBlocked, exit]);
  useEffect(() => {
    if (expanded === "none") return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const keepFocus = (event: FocusEvent) => {
      if (
        expanded === "fixed" &&
        !blockedRef.current &&
        event.target instanceof Node &&
        !panelRef.current?.contains(event.target)
      )
        expandRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("focusin", keepFocus);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("focusin", keepFocus);
    };
  }, [expanded]);
  return (
    <section
      ref={panelRef}
      data-expanded={expanded}
      role={expanded === "fixed" ? "dialog" : undefined}
      aria-modal={expanded === "fixed" ? true : undefined}
      aria-labelledby="retro-nds-title"
      className="retro-panel retro-nds-panel"
    >
      <header className="retro-nds-header">
        <div className="retro-nds-title">
          <span className="retro-launch-icon">
            <Layers2 size={24} />
          </span>
          <div>
            <span className="retro-kicker">Doble pantalla • entorno aislado</span>
            <h2 id="retro-nds-title">Nintendo DS</h2>
          </div>
        </div>
        <div className="retro-nds-actions">
          {open && (
            <Button
              ref={expandRef}
              variant="outline"
              onClick={() => void expand()}
              disabled={pending}
              aria-pressed={expanded !== "none"}
            >
              {expanded === "none" ? <Maximize2 size={16} /> : <Minimize2 size={16} />}{" "}
              {expanded === "none" ? "Ampliar pantalla DS" : "Reducir pantalla DS"}
            </Button>
          )}
          <Button variant="outline" onClick={() => (open ? setConfirmExit(true) : onBack())}>
            <ArrowLeft size={16} /> Volver
          </Button>
        </div>
      </header>
      {confirmExit && (
        <div role="group" aria-label="Confirmar salida" className="retro-exit">
          <p>Exporta tu partida antes de salir. Los datos de juego de esta sesión se perderán.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setConfirmExit(false)}>
              Seguir jugando
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmExit(false);
                exit();
                setOpen(false);
                setPadEnabled(false);
                onOpenChange(false);
                onBack();
              }}
            >
              <X size={16} /> Cerrar consola
            </Button>
          </div>
        </div>
      )}
      {!open ? (
        <div className="retro-nds-intro">
          <div className="retro-nds-fold" aria-hidden="true">
            <div>
              <span />
            </div>
            <div>
              <span />
            </div>
          </div>
          <div className="retro-psp-copy">
            <h3>Dos pantallas, una aventura.</h3>
            <p>
              Selecciona un cartucho .nds propio o autorizado. La consola se carga solamente cuando
              la abres y tu archivo nunca se sube.
            </p>
            <p className="retro-launch-tip">
              <ShieldCheck className="inline size-4" /> Guardado y exportación local · controles y
              lápiz táctil.
            </p>
            <Button
              className="retro-launch-action"
              onClick={() => {
                onOpenChange(true);
                setOpen(true);
              }}
            >
              <Play size={18} /> Abrir consola DS
            </Button>
          </div>
        </div>
      ) : (
        <>
        <div className="retro-nds-pad">
          <label className="retro-check"><input type="checkbox" checked={padEnabled} onChange={e=>setPadEnabled(e.target.checked)}/> Usar mando Bluetooth o USB</label>
          {padEnabled&&<span role="status" className="retro-launch-tip">{padDetected?"Mando estándar conectado":"Conecta un mando compatible y pulsa un botón"}</span>}
        </div>
        <iframe
          ref={frameRef}
          onLoad={()=>{padSignature.current="";}}
          title="Consola Nintendo DS"
          src="/retro/nds-own-dfb29e35-csp1/player.html"
          sandbox="allow-scripts allow-downloads"
          allow="fullscreen; autoplay"
          referrerPolicy="no-referrer"
          className="retro-nds-frame"
        />
        </>
      )}
    </section>
  );
}
