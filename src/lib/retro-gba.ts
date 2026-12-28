export const ROM_MAX_BYTES = 32 * 1024 * 1024;
export const ROM_MIN_BYTES = 192;
export type RetroSystem = "gba" | "gb" | "gbc" | "nds" | "psp" | "unknown";
export const RETRO_SYSTEMS = [
  { id: "gba", name: "Game Boy Advance", extensions: ".gba", ready: true, core: "mGBA" },
  { id: "gb", name: "Game Boy", extensions: ".gb", ready: true, core: "mGBA" },
  { id: "gbc", name: "Game Boy Color", extensions: ".gbc", ready: true, core: "mGBA" },
  {
    id: "nds",
    name: "Nintendo DS",
    extensions: ".nds",
    ready: false,
    core: "melonDS · por validar",
  },
  {
    id: "psp",
    name: "PSP",
    extensions: ".iso / .cso / .pbp",
    ready: false,
    core: "PPSSPP · por validar",
  },
] as const;
export function detectRetroSystem(name: string): RetroSystem {
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "gba" || ext === "gb" || ext === "gbc" || ext === "nds") return ext;
  if (["iso", "cso", "pbp"].includes(ext || "")) return "psp";
  return "unknown";
}
export const RETRO_ENGINE = "/retro/mgba-0.3.1/";
export const CONTROLS = {
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  a: "KeyX",
  b: "KeyZ",
  l: "KeyA",
  r: "KeyS",
  start: "Enter",
  select: "ShiftRight",
} as const;
export type GbaControl = keyof typeof CONTROLS;
export const syntheticCode = (control: GbaControl) => `RetroGba_${control}`;
export function validateRomFile(file: Pick<File, "name" | "size">) {
  const system = detectRetroSystem(file.name);
  if (system === "nds" || system === "psp")
    return "Esta plataforma todavía no tiene un motor validado en el navegador.";
  if (system === "unknown") return "Selecciona un archivo .gba, .gb o .gbc, sin comprimir.";
  const min = system === "gba" ? 192 : 0x150,
    max = system === "gba" ? ROM_MAX_BYTES : 8 * 1024 * 1024;
  if (file.size < min || file.size > max)
    return `El archivo debe tener entre ${min} bytes y ${max / 1024 / 1024} MB.`;
  return null;
}
export function validateRomBytes(bytes: ArrayBuffer, system: RetroSystem = "gba") {
  if (system === "gba") {
    if (bytes.byteLength < ROM_MIN_BYTES || bytes.byteLength > ROM_MAX_BYTES) return false;
    return new Uint8Array(bytes)[0xb2] === 0x96;
  }
  if (system !== "gb" && system !== "gbc") return false;
  if (bytes.byteLength < 0x150 || bytes.byteLength > 8 * 1024 * 1024) return false;
  const h = new Uint8Array(bytes);
  let chk = 0;
  for (let i = 0x134; i <= 0x14c; i++) chk = (chk - (h[i] ?? 0) - 1) & 255;
  return chk === h[0x14d] && (system !== "gbc" || ((h[0x143] ?? 0) & 0x80) !== 0);
}
export async function romNamespace(userId: string, bytes: ArrayBuffer) {
  const digest = async (data: BufferSource) =>
    Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
  return `ne-retro-${await digest(new TextEncoder().encode(userId))}-${await digest(bytes)}`;
}
export function controlFromKey(code: string): GbaControl | undefined {
  return (Object.keys(CONTROLS) as GbaControl[]).find((k) => CONTROLS[k] === code);
}
export type RetroSlot = { slot: number; savedAt: Date | null; locked: boolean };
export type RetroPlay = {
  system: "gba" | "gb";
  storagePath: string;
  states: {
    list: () => RetroSlot[];
    save: (slot: number) => Promise<void>;
    load: (slot: number) => boolean;
  };
  setControls: (value: { keys: Record<GbaControl, string> }) => void;
  pause: (owner: string) => void;
  resume: (owner: string) => void;
  destroy: () => Promise<void>;
  flushSaves: () => Promise<void>;
  settings: { write: (key: string, value: number | boolean) => unknown };
  onFrames: (listener: (count: number) => void) => () => void;
};
type RetroSdk = {
  options: (v: Record<string, unknown>) => RetroSdk;
  assets: (v: Record<string, unknown>) => RetroSdk;
  storage: (v: Record<string, unknown>) => RetroSdk;
  mount: (el: HTMLElement) => RetroSdk;
  start: () => Promise<RetroPlay>;
};
export async function startRetro(
  bytes: ArrayBuffer,
  namespace: string,
  canvas: HTMLCanvasElement,
  system: RetroSystem = "gba",
) {
  if (system !== "gba" && system !== "gb" && system !== "gbc") throw Error("Motor no disponible");
  const coreSystem = system === "gba" ? "gba" : "gb";
  // Exact same-origin, vendored MPL build. No ROM URL, remote CDN or BIOS.
  const path = RETRO_ENGINE + "mgba.sdk.js";
  const { default: Sdk } = (await import(/* @vite-ignore */ path)) as {
    default: new () => RetroSdk;
  };
  const play = await new Sdk()
    .options({
      system: coreSystem,
      gbModel: system === "gbc" ? "cgb" : system === "gb" ? "dmg" : "auto",
      skipBios: true,
      aspect: "native",
      renderFilter: "pixelated",
      volume: 0,
      gamepads: false,
      logLevel: "off",
    })
    .assets({ rom: () => bytes })
    .storage({ namespace, persist: "opfs" })
    .mount(canvas)
    .start();
  if (play.system !== coreSystem) {
    await play.destroy();
    throw new Error("Formato no compatible");
  }
  play.setControls({
    keys: Object.fromEntries(
      Object.keys(CONTROLS).map((k) => [k, syntheticCode(k as GbaControl)]),
    ) as Record<GbaControl, string>,
  });
  return play;
}
export async function localSaveFile(play: RetroPlay, slot: number) {
  let dir = await navigator.storage.getDirectory();
  for (const name of play.storagePath.split("/")) dir = await dir.getDirectoryHandle(name);
  return (await dir.getFileHandle(`slot_${slot}.state`)).getFile();
}
