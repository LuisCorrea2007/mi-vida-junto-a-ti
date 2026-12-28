import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Download,
  Gamepad2,
  HardDrive,
  LockKeyhole,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import {
  controlFromKey,
  detectRetroSystem,
  RETRO_SYSTEMS,
  localSaveFile,
  romNamespace,
  startRetro,
  syntheticCode,
  validateRomBytes,
  validateRomFile,
  type GbaControl,
  type RetroSystem,
  type RetroPlay,
  type RetroSlot,
} from "@/lib/retro-gba";
import { RetroInput, dpadDirections } from "@/lib/retro-input";
import "@/components/retro-gba.css";

export const Route = createFileRoute("/_authenticated/mundo")({
  head: () => ({
    meta: [
      { title: "Sala de juegos retro — Nuestro Espacio" },
      {
        name: "description",
        content: "Tu consola retro privada y local: Game Boy Advance, Game Boy y Game Boy Color.",
      },
    ],
  }),
  component: RetroPage,
});
function RetroPage() {
  const { user, loading } = useAuth();
  return (
    <section className="retro-room">
      <header className="feature-header retro-heading">
        <div className="retro-icon">
          <Gamepad2 size={26} />
        </div>
        <div>
          <span className="retro-kicker">TU ESPACIO · JUEGOS</span>
          <h1>Sala de juegos retro</h1>
          <p>Una pequeña consola, grandes aventuras.</p>
        </div>
        <span className="retro-private">
          <LockKeyhole size={15} /> Privado, en este dispositivo
        </span>
      </header>
      {loading || !user ? (
        <p className="retro-panel" role="status">
          Preparando tu espacio…
        </p>
      ) : (
        <RetroSession key={user.id} userId={user.id} />
      )}
    </section>
  );
}
const keys: Record<GbaControl, string> = {
  up: "Arriba",
  down: "Abajo",
  left: "Izquierda",
  right: "Derecha",
  a: "A",
  b: "B",
  l: "L",
  r: "R",
  start: "START",
  select: "SELECT",
};
function RetroSession({ userId }: { userId: string }) {
  const [authorized, setAuthorized] = useState(false),
    [file, setFile] = useState<File | null>(null),
    [phase, setPhase] = useState<"idle" | "starting" | "running" | "paused" | "closing">("idle"),
    [message, setMessage] = useState(""),
    [muted, setMuted] = useState(true),
    [slots, setSlots] = useState<RetroSlot[]>([]),
    [busy, setBusy] = useState(false),
    [confirmSlot, setConfirmSlot] = useState<number | null>(null),
    [frames, setFrames] = useState(0);
  const [system, setSystem] = useState<RetroSystem>("gba"),
    [systemFilter, setSystemFilter] = useState<RetroSystem | "all">("all");
  const [held, setHeld] = useState<GbaControl[]>([]),
    [immersive, setImmersive] = useState<"none" | "native" | "modal" | "fixed">("none");
  const shell = useRef<HTMLDialogElement>(null),
    immersiveRef = useRef<typeof immersive>("none"),
    returnFocus = useRef<HTMLElement | null>(null),
    pulseTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const canvas = useRef<HTMLCanvasElement>(null),
    play = useRef<RetroPlay | null>(null),
    epoch = useRef(0),
    mounted = useRef(true),
    manualPause = useRef(false),
    hidden = useRef(false),
    op = useRef(false),
    stopFrames = useRef<() => void>(() => {});
  const inputRef = useRef<RetroInput | null>(null);
  if (!inputRef.current)
    inputRef.current = new RetroInput(
      (control, down) =>
        window.dispatchEvent(
          new window.KeyboardEvent(down ? "keydown" : "keyup", {
            code: syntheticCode(control),
            bubbles: false,
          }),
        ),
      (controls) => {
        if (mounted.current) setHeld(controls);
      },
    );
  const releaseAll = useCallback(() => {
    for (const timer of pulseTimers.current.values()) clearTimeout(timer);
    pulseTimers.current.clear();
    inputRef.current?.clear();
  }, []);
  const press = (id: string, controls: GbaControl[]) => {
    if (!play.current || phase !== "running") return;
    inputRef.current?.set(id, controls);
  };
  const release = (id: string) => inputRef.current?.release(id);
  const pulse = (control: GbaControl) => {
    const id = `pulse:${control}`;
    const previous = pulseTimers.current.get(id);
    if (previous) clearTimeout(previous);
    press(id, [control]);
    pulseTimers.current.set(
      id,
      setTimeout(() => {
        release(id);
        pulseTimers.current.delete(id);
      }, 120),
    );
  };
  const immersiveMode = (mode: typeof immersive) => {
    immersiveRef.current = mode;
    setImmersive(mode);
  };
  const exitImmersive = useCallback(() => {
    releaseAll();
    const el = shell.current;
    const mode = immersiveRef.current;
    immersiveRef.current = "none";
    setImmersive("none");
    if (mode === "native" && document.fullscreenElement === el)
      void document.exitFullscreen().catch(() => {});
    if (mode === "modal" && el?.open) {
      el.close();
      el.setAttribute("open", "");
    }
    returnFocus.current?.focus({ preventScroll: true });
    returnFocus.current = null;
  }, [releaseAll]);
  const expand = async () => {
    if (!shell.current) return;
    if (immersiveRef.current !== "none") {
      exitImmersive();
      return;
    }
    releaseAll();
    const el = shell.current;
    returnFocus.current = document.activeElement as HTMLElement;
    try {
      if (!el.requestFullscreen) throw Error("No native fullscreen");
      await el.requestFullscreen();
      if (!mounted.current) return;
      immersiveMode("native");
    } catch {
      if (!mounted.current) return;
      try {
        if (!el.showModal) throw Error("No modal");
        el.close();
        el.showModal();
        immersiveMode("modal");
      } catch {
        el.setAttribute("open", "");
        immersiveMode("fixed");
      }
    }
    canvas.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const onFullscreen = () => {
      if (!document.fullscreenElement && immersiveRef.current === "native") exitImmersive();
    };
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => document.removeEventListener("fullscreenchange", onFullscreen);
  }, [exitImmersive]);
  useEffect(() => {
    if (immersive === "none") return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [immersive]);
  const reconcile = useCallback(() => {
    const engine = play.current;
    if (!engine) return;
    if (manualPause.current || hidden.current) {
      releaseAll();
      engine.pause("retro-host");
      setPhase("paused");
    } else {
      engine.resume("retro-host");
      setPhase("running");
    }
  }, [releaseAll]);
  useEffect(() => {
    mounted.current = true;
    const onVisibility = () => {
      hidden.current = document.hidden;
      reconcile();
    };
    window.addEventListener("blur", releaseAll);
    window.addEventListener("pagehide", releaseAll);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      mounted.current = false;
      ++epoch.current;
      releaseAll();
      stopFrames.current();
      const e = play.current;
      play.current = null;
      if (e) void e.destroy().catch(() => {});
      window.removeEventListener("blur", releaseAll);
      window.removeEventListener("pagehide", releaseAll);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [releaseAll, reconcile]);
  const choose = (next: File | undefined) => {
    setMessage("");
    if (!next) {
      setFile(null);
      return;
    }
    const error = validateRomFile(next);
    setFile(error ? null : next);
    if (error) setMessage(error);
    else setSystem(detectRetroSystem(next.name));
  };
  const start = async () => {
    if (!file || !authorized || !canvas.current || phase !== "idle" || op.current) return;
    op.current = true;
    const token = ++epoch.current;
    const target = canvas.current;
    setPhase("starting");
    setMessage("");
    setFrames(0);
    try {
      const bytes = await file.arrayBuffer();
      if (!validateRomBytes(bytes, system))
        throw new Error("El archivo no tiene un encabezado de cartucho válido.");
      const namespace = await romNamespace(userId, bytes);
      if (!mounted.current || token !== epoch.current) return;
      const e = await startRetro(bytes, namespace, target, system);
      if (!mounted.current || token !== epoch.current) {
        await e.destroy();
        return;
      }
      play.current = e;
      let count = 0;
      stopFrames.current = e.onFrames((n) => {
        count += n;
        if (count === n || count % 60 < n) setFrames(count);
      });
      manualPause.current = false;
      hidden.current = document.hidden;
      setMuted(true);
      setSlots(e.states.list());
      reconcile();
      setMessage("Consola lista. Tu archivo nunca sale del navegador.");
      target.focus();
    } catch (err) {
      if (mounted.current && token === epoch.current) {
        setPhase("idle");
        setMessage(
          err instanceof Error && err.message.includes("encabezado")
            ? err.message
            : "No pudimos iniciar el juego. Verifica el archivo y usa un navegador actualizado con WebAssembly y AudioWorklet.",
        );
      }
    } finally {
      op.current = false;
    }
  };
  const close = async () => {
    if (!play.current || op.current) return;
    op.current = true;
    setPhase("closing");
    exitImmersive();
    releaseAll();
    stopFrames.current();
    const engine = play.current;
    play.current = null;
    try {
      await engine.destroy();
    } catch {
    } finally {
      op.current = false;
      if (mounted.current) {
        setPhase("idle");
        setSlots([]);
        setFile(null);
        setAuthorized(false);
        setConfirmSlot(null);
        setMessage("Sesión cerrada. El archivo de juego no se conserva.");
        const ctx = canvas.current?.getContext("2d");
        if (ctx && canvas.current) ctx.clearRect(0, 0, canvas.current.width, canvas.current.height);
      }
    }
  };
  const toggle = () => {
    manualPause.current = !manualPause.current;
    reconcile();
  };
  const save = async (slot: number) => {
    const e = play.current;
    if (!e || op.current) return;
    if (slots[slot]?.savedAt && confirmSlot !== slot) {
      setConfirmSlot(slot);
      setMessage("Vuelve a pulsar Guardar para reemplazar esta ranura.");
      return;
    }
    setConfirmSlot(null);
    op.current = true;
    setBusy(true);
    try {
      await e.states.save(slot);
      const persisted = await localSaveFile(e, slot);
      if (!persisted.size) throw new Error("empty");
      setSlots(e.states.list());
      setMessage(`Partida guardada en la ranura ${slot + 1} de este dispositivo.`);
    } catch {
      setSlots(e.states.list());
      setMessage(
        "No se pudo confirmar un guardado persistente. Revisa el almacenamiento del navegador.",
      );
    } finally {
      op.current = false;
      setBusy(false);
    }
  };
  const load = (slot: number) => {
    if (!play.current || op.current) return;
    releaseAll();
    try {
      setMessage(
        play.current.states.load(slot)
          ? `Partida ${slot + 1} recuperada.`
          : "Esta partida no es compatible o está vacía.",
      );
    } catch {
      setMessage("No se pudo recuperar la partida.");
    }
  };
  const download = async (slot: number) => {
    if (!play.current || op.current) return;
    try {
      const data = await localSaveFile(play.current, slot);
      const url = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = url;
      link.download = `partida-retro-${slot + 1}.state`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setMessage("No hay una copia persistente para esta ranura.");
    }
  };
  const pointerDown = (e: PointerEvent<HTMLButtonElement>, c: GbaControl) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    press(`p:${e.pointerId}`, [c]);
  };
  const pad = (c: GbaControl, content: React.ReactNode, cls = "", direction = false) => (
    <button
      type="button"
      className={`retro-key ${cls}`}
      aria-label={keys[c]}
      data-pressed={held.includes(c)}
      disabled={phase !== "running"}
      onPointerDown={direction ? undefined : (e) => pointerDown(e, c)}
      onPointerUp={direction ? undefined : (e) => release(`p:${e.pointerId}`)}
      onPointerCancel={direction ? undefined : (e) => release(`p:${e.pointerId}`)}
      onLostPointerCapture={direction ? undefined : (e) => release(`p:${e.pointerId}`)}
      onClick={(e) => {
        if (e.detail === 0 && phase === "running") pulse(c);
      }}
    >
      {content}
    </button>
  );
  const dpadMove = (e: PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - b.left) / b.width,
      y = (e.clientY - b.top) / b.height;
    if (x < -0.2 || x > 1.2 || y < -0.2 || y > 1.2) {
      release(`p:${e.pointerId}`);
      return;
    }
    press(`p:${e.pointerId}`, dpadDirections(x, y));
  };
  const active = phase === "running" || phase === "paused";
  const changeSound = () => {
    const next = !muted;
    play.current?.settings.write("volume", next ? 0 : 0.65);
    setMuted(next);
  };
  return (
    <div className="retro-layout">
      <dialog
        open
        ref={shell}
        className="retro-console retro-panel"
        data-immersive={immersive}
        data-system={system}
        aria-label="Consola Retro Advance"
        onCancel={(e) => {
          e.preventDefault();
          exitImmersive();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && immersiveRef.current !== "none") {
            e.preventDefault();
            exitImmersive();
          }
        }}
      >
        <div className="retro-console-top">
          <span className="retro-power">
            <span className={`retro-led ${active ? "on" : ""}`} />
            {active ? "POWER" : "STANDBY"}
          </span>
          <strong>
            RETRO <em>ADVANCE</em>
          </strong>
          <button
            className="retro-expand"
            type="button"
            aria-label={immersive === "none" ? "Ampliar pantalla" : "Salir de pantalla ampliada"}
            onClick={() => void expand()}
            title={immersive === "none" ? "Ampliar pantalla" : "Salir de pantalla ampliada"}
          >
            {immersive === "none" ? <Maximize2 size={19} /> : <Minimize2 size={19} />}
          </button>
        </div>
        <div className="retro-machine">
          <div className="retro-screen-housing">
            <div
              className="retro-screen"
              onKeyDown={(e: KeyboardEvent) => {
                const c = controlFromKey(e.code);
                if (c && active) {
                  e.preventDefault();
                  if (!e.repeat) press(`k:${e.code}`, [c]);
                }
              }}
              onKeyUp={(e) => {
                const c = controlFromKey(e.code);
                if (c) {
                  e.preventDefault();
                  release(`k:${e.code}`);
                }
              }}
              onBlur={releaseAll}
            >
              <canvas
                width={240}
                height={160}
                ref={canvas}
                tabIndex={active ? 0 : -1}
                aria-label="Pantalla de juego. Flechas, X, Z, A, S, Enter y Shift derecho."
                data-frames={frames}
              />
              {!active && (
                <div className="retro-screen-overlay">
                  <Gamepad2 size={38} />
                  <b>
                    {phase === "starting"
                      ? "Iniciando consola…"
                      : phase === "closing"
                        ? "Cerrando sesión…"
                        : "Tu próxima aventura"}
                  </b>
                  <small>{phase === "idle" ? "Importa tu cartucho" : "Un momento"}</small>
                </div>
              )}
              {phase === "paused" && (
                <div className="retro-screen-overlay">
                  <Pause />
                  <b>En pausa</b>
                </div>
              )}
            </div>
            <div className="retro-screen-brand">
              <span>RETRO ADVANCE</span>
              <i>{system === "gba" ? "240 × 160" : "160 × 144"}</i>
            </div>
          </div>
          <div className="retro-shoulders">
            {pad("l", "L")}
            {pad("r", "R")}
          </div>
          <div className="retro-controller">
            <div
              className="retro-dpad"
              onPointerDown={(e) => {
                if (e.pointerType === "mouse" && e.button !== 0) return;
                e.preventDefault();
                if (phase !== "running") return;
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {}
                dpadMove(e);
              }}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) dpadMove(e);
              }}
              onPointerUp={(e) => release(`p:${e.pointerId}`)}
              onPointerCancel={(e) => release(`p:${e.pointerId}`)}
              onLostPointerCapture={(e) => release(`p:${e.pointerId}`)}
            >
              {pad("up", <ArrowUp />, "up", true)}
              {pad("left", <ArrowLeft />, "left", true)}
              <span className="retro-dpad-center" />
              {pad("right", <ArrowRight />, "right", true)}
              {pad("down", <ArrowDown />, "down", true)}
            </div>
            <div className="retro-actions">
              {pad("b", "B", "letter b")}
              {pad("a", "A", "letter a")}
            </div>
          </div>
          <div className="retro-select">
            {pad("select", "SELECT")}
            {pad("start", "START")}
          </div>
        </div>
        <div className="retro-console-footer">
          <span className="retro-speaker" aria-hidden="true" />
          <div className="retro-quick-tools">
            {active && (
              <>
                <button
                  type="button"
                  onClick={toggle}
                  aria-label={phase === "paused" ? "Continuar" : "Pausa"}
                >
                  {phase === "paused" ? <Play size={18} /> : <Pause size={18} />}
                </button>
                <button
                  type="button"
                  onClick={changeSound}
                  aria-label={muted ? "Activar sonido" : "Silenciar"}
                >
                  {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
                </button>
              </>
            )}
            <span>mGBA · LOCAL</span>
          </div>
          <span className="retro-speaker" aria-hidden="true" />
        </div>
      </dialog>
      <aside className="retro-sidebar">
        <article className="retro-panel retro-config">
          <div className="retro-panel-heading">
            <Upload size={19} />
            <h2>Tu cartucho</h2>
          </div>
          {!active ? (
            <>
              <p>
                Juega tus copias autorizadas de Game Boy Advance, Game Boy y Game Boy Color. Sin
                juegos ni BIOS incluidos.
              </p>
              <div className="retro-catalog" aria-label="Sistemas retro">
                <div className="retro-catalog-head">
                  <b>Consolas</b>
                  <button
                    type="button"
                    aria-pressed={systemFilter === "all"}
                    onClick={() => setSystemFilter("all")}
                  >
                    Todas
                  </button>
                </div>
                <div className="retro-systems">
                  {RETRO_SYSTEMS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={systemFilter === s.id}
                      data-ready={s.ready}
                      onClick={() => {
                        setSystemFilter(s.id);
                        setFile(null);
                        setMessage(s.ready ? "" : `${s.name}: motor aún por validar.`);
                      }}
                    >
                      <span>{s.name}</span>
                      <small>{s.ready ? s.extensions : "Próximamente"}</small>
                    </button>
                  ))}
                </div>
              </div>
              <label className="retro-file">
                <Upload size={22} />
                <b>{file ? file.name : "Seleccionar cartucho"}</b>
                <span>GBA · GB · GBC · solo lectura</span>
                <input
                  aria-label="Archivo de cartucho"
                  type="file"
                  accept={
                    systemFilter === "gba"
                      ? ".gba"
                      : systemFilter === "gb"
                        ? ".gb"
                        : systemFilter === "gbc"
                          ? ".gbc"
                          : ".gba,.gb,.gbc"
                  }
                  disabled={phase !== "idle" || systemFilter === "nds" || systemFilter === "psp"}
                  onChange={(e) => choose(e.target.files?.[0])}
                />
              </label>
              <label className="retro-check">
                <input
                  type="checkbox"
                  checked={authorized}
                  onChange={(e) => setAuthorized(e.target.checked)}
                  disabled={phase !== "idle"}
                />
                Confirmo que puedo usar este archivo.
              </label>
              <Button
                className="retro-primary"
                disabled={!authorized || !file || phase !== "idle"}
                onClick={() => void start()}
              >
                <Play size={17} /> {phase === "starting" ? "Iniciando…" : "Iniciar juego"}
              </Button>
            </>
          ) : (
            <>
              <p className="retro-name">{file?.name}</p>
              <div className="retro-toolbar">
                <Button variant="outline" onClick={() => void expand()}>
                  <Maximize2 size={16} /> Pantalla ampliada
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => void close()}>
                  <X size={16} /> Cerrar
                </Button>
              </div>
              <p>
                El sonido comienza desactivado. Usa la pantalla con el teclado o los controles
                táctiles.
              </p>
            </>
          )}
          {message && (
            <p className="retro-message" role="status">
              {message}
            </p>
          )}
        </article>
        <article className="retro-panel retro-config">
          <div className="retro-panel-heading">
            <HardDrive size={19} />
            <h2>Partidas locales</h2>
          </div>
          {active ? (
            <div className="retro-slots">
              {slots.map((slot) => (
                <div className="retro-slot" key={slot.slot}>
                  <div>
                    <b>Ranura {slot.slot + 1}</b>
                    <small>
                      {slot.savedAt ? new Date(slot.savedAt).toLocaleString() : "Vacía"}
                    </small>
                  </div>
                  <div className="retro-slot-actions">
                    <button disabled={busy} onClick={() => void save(slot.slot)}>
                      {confirmSlot === slot.slot ? "Confirmar" : "Guardar"}
                    </button>
                    <button disabled={!slot.savedAt || busy} onClick={() => load(slot.slot)}>
                      Cargar
                    </button>
                    <button
                      aria-label={`Exportar ranura ${slot.slot + 1}`}
                      disabled={!slot.savedAt || busy}
                      onClick={() => void download(slot.slot)}
                    >
                      <Download size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p>
              Al iniciar un juego puedes guardar y recuperar hasta cuatro partidas de esta copia, en
              este navegador.
            </p>
          )}
          <p>
            Sin sincronización con tu pareja. Si borras los datos del navegador puedes perder las
            partidas.
          </p>
        </article>
        <article className="retro-panel retro-config retro-guide">
          <div className="retro-panel-heading">
            <LockKeyhole size={19} />
            <h2>Tu partida es tuya</h2>
          </div>
          <p>
            La ROM vive en memoria durante la sesión. Los guardados se quedan en el dispositivo,
            separados por cuenta y archivo. No se envían al servidor.
          </p>
          <p>
            Motor{" "}
            <a href="/retro/mgba-0.3.1/NOTICE.txt" target="_blank" rel="noreferrer">
              mGBA · código abierto MPL-2.0
            </a>
            . Sin afiliación con Nintendo ni The Pokémon Company.
          </p>
          <details>
            <summary>Controles de teclado</summary>
            <p>
              Flechas: dirección · X: A · Z: B · A/S: L/R · Enter: START · Shift derecho: SELECT.
              Enfoca la pantalla para jugar.
            </p>
          </details>
        </article>
      </aside>
    </div>
  );
}
