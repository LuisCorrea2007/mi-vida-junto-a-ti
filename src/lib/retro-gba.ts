export const ROM_MAX_BYTES = 32 * 1024 * 1024;
export const ROM_MIN_BYTES = 192;
export const RETRO_ENGINE = "/retro/mgba-0.3.1/";
export const CONTROLS = {up:"ArrowUp",down:"ArrowDown",left:"ArrowLeft",right:"ArrowRight",a:"KeyX",b:"KeyZ",l:"KeyA",r:"KeyS",start:"Enter",select:"ShiftRight"} as const;
export type GbaControl = keyof typeof CONTROLS;
export const syntheticCode = (control:GbaControl) => `RetroGba_${control}`;
export function validateRomFile(file: Pick<File,"name"|"size">){
  if(!/\.gba$/i.test(file.name)) return 'Selecciona un archivo .gba, sin comprimir.';
  if(file.size < ROM_MIN_BYTES || file.size > ROM_MAX_BYTES) return 'El archivo debe tener entre 192 bytes y 32 MB.';
  return null;
}
export function validateRomBytes(bytes:ArrayBuffer){
  if(bytes.byteLength < ROM_MIN_BYTES || bytes.byteLength > ROM_MAX_BYTES) return false;
  const h=new Uint8Array(bytes); // GBA fixed header byte; no proprietary logo supplied or reproduced.
  return h[0xb2]===0x96;
}
export async function romNamespace(userId:string, bytes:ArrayBuffer){
  const digest=async (data:BufferSource)=> Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('');
  return `ne-retro-${await digest(new TextEncoder().encode(userId))}-${await digest(bytes)}`;
}
export function controlFromKey(code:string):GbaControl|undefined{return (Object.keys(CONTROLS) as GbaControl[]).find(k=>CONTROLS[k]===code);}
export type RetroSlot={slot:number;savedAt:Date|null;locked:boolean};
export type RetroPlay={
  system:'gba'|'gb'; storagePath:string; states:{list:()=>RetroSlot[];save:(slot:number)=>Promise<void>;load:(slot:number)=>boolean};
  setControls:(value:{keys:Record<GbaControl,string>})=>void;
  pause:(owner:string)=>void;resume:(owner:string)=>void;destroy:()=>Promise<void>;flushSaves:()=>Promise<void>;
  settings:{write:(key:string,value:number|boolean)=>unknown};
  onFrames:(listener:(count:number)=>void)=>()=>void;
};
type RetroSdk={options:(v:Record<string,unknown>)=>RetroSdk;assets:(v:Record<string,unknown>)=>RetroSdk;storage:(v:Record<string,unknown>)=>RetroSdk;mount:(el:HTMLElement)=>RetroSdk;start:()=>Promise<RetroPlay>};
export async function startRetro(bytes:ArrayBuffer, namespace:string, canvas:HTMLCanvasElement){
  // Exact same-origin, vendored MPL build. No ROM URL, remote CDN or BIOS.
  const path=RETRO_ENGINE+'mgba.sdk.js';
  const {default:Sdk}=await import(/* @vite-ignore */ path) as {default:new()=>RetroSdk};
  const play=await new Sdk().options({system:'gba',skipBios:true,aspect:'native',renderFilter:'pixelated',volume:0,gamepads:false,logLevel:'off'}).assets({rom:()=>bytes}).storage({namespace,persist:'opfs'}).mount(canvas).start();
  if(play.system!=='gba'){await play.destroy();throw new Error('Formato no compatible');}
  play.setControls({keys:Object.fromEntries(Object.keys(CONTROLS).map(k=>[k,syntheticCode(k as GbaControl)])) as Record<GbaControl,string>});
  return play;
}
export async function localSaveFile(play:RetroPlay, slot:number){
  let dir=await navigator.storage.getDirectory();
  for(const name of play.storagePath.split('/')) dir=await dir.getDirectoryHandle(name);
  return (await dir.getFileHandle(`slot_${slot}.state`)).getFile();
}
