import {createStore,get,update} from "idb-keyval";
import {detectRetroSystem,validateRomBytes,validateRomFile} from "./retro-gba";

export const MAX_LIBRARY_ITEMS = 12;
export const MAX_LIBRARY_BYTES = 128 * 1024 * 1024;
export type LocalRom = {
  id:string; name:string; size:number; system:"gba"|"gb"|"gbc"; bytes:Blob;
};
async function digest(bytes:BufferSource) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
}
export async function libraryKey(userId:string) {
  if (!userId) throw Error("Cuenta no disponible");
  return "local-roms-v1:"+await digest(new TextEncoder().encode(userId));
}
export async function romEntry(file:File):Promise<LocalRom> {
  const system=detectRetroSystem(file.name);
  if(system!=="gba"&&system!=="gb"&&system!=="gbc") throw Error("Formato no compatible");
  if(validateRomFile(file)) throw Error("Tamaño no permitido");
  const bytes=await file.arrayBuffer();
  if(!validateRomBytes(bytes,system)) throw Error("Encabezado de cartucho inválido");
  return {id:await digest(bytes),name:file.name.slice(0,180),size:bytes.byteLength,system,bytes:new Blob([bytes])};
}
export function mergeLibrary(previous:readonly LocalRom[],entry:LocalRom) {
  const next=[entry,...previous.filter(e=>e.id!==entry.id)];
  if(next.length>MAX_LIBRARY_ITEMS||next.reduce((n,e)=>n+e.size,0)>MAX_LIBRARY_BYTES)
    throw Error("Biblioteca llena. Quita un cartucho antes de añadir otro.");
  return next;
}
export function decodeLibrary(value:unknown):LocalRom[]{
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>MAX_LIBRARY_ITEMS)throw Error("Biblioteca local inválida");
  const ids=new Set<string>();let size=0;
  for(const entry of value){
    if(!entry||typeof entry!=="object"||typeof entry.id!=="string"||!/^[a-f0-9]{64}$/.test(entry.id)||ids.has(entry.id)||
      typeof entry.name!=="string"||entry.name.length>180||!(entry.bytes instanceof Blob)||
      entry.size!==entry.bytes.size||!Number.isSafeInteger(entry.size)||
      validateRomFile({name:entry.name,size:entry.size})!==null||entry.system!==detectRetroSystem(entry.name))
      throw Error("Biblioteca local inválida");
    ids.add(entry.id);size+=entry.size;
    if(size>MAX_LIBRARY_BYTES)throw Error("Biblioteca local inválida");
  }
  return value as LocalRom[];
}
function store(){return createStore("nuestro-espacio-retro-local-v1","roms")}
export async function readLocalLibrary(userId:string):Promise<LocalRom[]> {
  return decodeLibrary(await get(await libraryKey(userId),store()));
}
export async function addLocalRom(userId:string,file:File) {
  const entry=await romEntry(file);
  await update<LocalRom[]>(await libraryKey(userId),p=>mergeLibrary(decodeLibrary(p),entry),store());
}
export async function removeLocalRom(userId:string,id:string) {
  await update<LocalRom[]>(await libraryKey(userId),p=>decodeLibrary(p).filter(e=>e.id!==id),store());
}
export async function localRomFile(entry:LocalRom) {
  if(entry.bytes.size!==entry.size||entry.size>32*1024*1024)throw Error("Archivo local dañado");
  const file=new File([entry.bytes],entry.name);
  const checked=await romEntry(file);
  if(checked.id!==entry.id||checked.system!==entry.system)throw Error("Archivo local dañado");
  return file;
}
