"use strict";
const el=id=>document.getElementById(id);
const maxSize=256*1024*1024;
const pressed=new Map();
const padInputs=new Set();
const reservedInputs=new Set([0,1,2,3,4,5,6,7,8,9,10,11]);
function sendInput(index,value){window.EJS_emulator?.gameManager?.simulateInput(0,index,value);}
function releasePointer(id){const index=pressed.get(id);if(index===undefined)return;pressed.delete(id);if(!Array.from(pressed.values()).includes(index)&&!padInputs.has(index))sendInput(index,0);}
for(const button of document.querySelectorAll("button[data-input]")){
 const index=Number(button.dataset.input);
 button.addEventListener("pointerdown",event=>{if(!active)return;event.preventDefault();button.setPointerCapture(event.pointerId);pressed.set(event.pointerId,index);sendInput(index,1);});
 for(const type of ["pointerup","pointercancel","lostpointercapture"])button.addEventListener(type,event=>releasePointer(event.pointerId));
 button.addEventListener("keydown",event=>{if(event.key===" "||event.key==="Enter"){event.preventDefault();event.stopPropagation();if(!event.repeat){pressed.set("button:"+index,index);sendInput(index,1);}}});
 button.addEventListener("keyup",event=>{if(event.key===" "||event.key==="Enter"){event.preventDefault();event.stopPropagation();releasePointer("button:"+index);}});
}
const keyboardInputs={ArrowUp:4,ArrowDown:5,ArrowLeft:6,ArrowRight:7,KeyZ:8,KeyX:0,KeyA:9,KeyS:1,KeyQ:10,KeyE:11,Enter:3,KeyV:2};
window.addEventListener("keydown",event=>{
 if(!active||!window.EJS_emulator?.started||!el("game").contains(event.target)||!Object.hasOwn(keyboardInputs,event.code)||event.altKey||event.ctrlKey||event.metaKey)return;
 event.preventDefault();event.stopPropagation();if(event.repeat)return;
 const index=keyboardInputs[event.code];pressed.set("key:"+event.code,index);sendInput(index,1);
},true);
window.addEventListener("keyup",event=>{
 const key="key:"+event.code;if(!pressed.has(key))return;
 event.preventDefault();event.stopPropagation();releasePointer(key);
},true);
function applyPadInputs(inputs){
 const next=new Set(inputs);
 for(const input of padInputs)if(!next.has(input)&&!Array.from(pressed.values()).includes(input))sendInput(input,0);
 for(const input of next)if(!padInputs.has(input))sendInput(input,1);
 padInputs.clear();for(const input of next)padInputs.add(input);
}
window.addEventListener("message",event=>{
 if(event.source!==window.parent||event.origin!==new URL(document.URL).origin||!active||!window.EJS_emulator?.started)return;
 const data=event.data;
 if(!data||data.type!=="ne-nds-pad-v1"||!Array.isArray(data.inputs)||data.inputs.length>12||data.inputs.some(i=>!reservedInputs.has(i)))return;
 applyPadInputs(data.inputs);
});
window.addEventListener("blur",()=>{applyPadInputs([]);for(const id of [...pressed.keys()])releasePointer(id);});
document.addEventListener("visibilitychange",()=>{if(document.hidden){applyPadInputs([]);for(const id of [...pressed.keys()])releasePointer(id);}});
// Do not request device wake-lock from an embedded emulator.
try { Object.defineProperty(navigator,"wakeLock",{value:undefined,configurable:false}); } catch {}
const stateMagic = "NE_NDS_STATE_V1";
const stateMax = 64*1024*1024;
const coreIdentity = "desmume-own-dfb29e35df5de7fcea6bfd3f8fb5ef47114d04cd43f1218e5f8bd8e31d82bcf5"; // replaced with own-core artifact hash before release
function stateEngine(){return coreIdentity+":"+(window.NE_NDS_ACTIVE_CORE||"unknown");}
let romDigest = null;
let stateBusy=false;
function lockState(busy){stateBusy=busy;el("state-file").disabled=busy;el("export-state").disabled=busy;}
async function getRomDigest(){
 if(!file)throw new Error("Selecciona primero la ROM autorizada.");
 if(!romDigest){
  if(!window.crypto?.subtle)throw new Error("Este navegador no permite validar la partida local.");
  const digest=await crypto.subtle.digest("SHA-256",await file.arrayBuffer());
  romDigest=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,"0")).join("");
 }
 return romDigest;
}
function startDownload(blob){
 const url=URL.createObjectURL(blob);
 const link=document.createElement("a");link.href=url;link.download="partida.nds.ne-nds-state";document.body.appendChild(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
el("export-state").addEventListener("click",async()=>{
 if(stateBusy)return;lockState(true);
 try{
  const manager=window.EJS_emulator?.gameManager;
  if(!manager)throw new Error("Primero inicia el juego.");
  const state=manager.getState(); if(!state?.byteLength||state.byteLength>stateMax)throw new Error("Partida demasiado grande.");
  const hash=await getRomDigest();
  const header=new TextEncoder().encode(JSON.stringify({format:stateMagic,core:stateEngine(),rom:hash,length:state.byteLength})+"\n");
  startDownload(new Blob([header,state],{type:"application/octet-stream"}));status("Partida preparada para descargar en este dispositivo.");
 }catch(err){status(err instanceof Error?err.message:"No se pudo exportar la partida.");}
 finally{lockState(false);}
});
el("state-file").addEventListener("change",async()=>{
 if(stateBusy)return;const selectedFile=el("state-file").files?.[0];lockState(true);
 try{
  const selected=selectedFile;
  if(!selected||selected.size>stateMax+1024)throw new Error("Archivo de partida demasiado grande.");
  const bytes=new Uint8Array(await selected.arrayBuffer());const split=bytes.slice(0,1024).indexOf(10);
  if(split<=0)throw new Error("Archivo de partida inválido.");
  const header=JSON.parse(new TextDecoder().decode(bytes.slice(0,split)));
  if(header.format!==stateMagic||header.core!==stateEngine()||header.rom!==await getRomDigest()||header.length!==bytes.length-split-1)throw new Error("Esta partida no corresponde a la ROM o versión de motor seleccionada.");
  const manager=window.EJS_emulator?.gameManager;if(!manager)throw new Error("Primero inicia el juego.");
  manager.loadState(bytes.slice(split+1));status("Partida importada. Comprueba que el juego regresó al estado esperado.");
 }catch(err){status(err instanceof Error?err.message:"No se pudo importar la partida.");}
 finally{el("state-file").value="";lockState(false);}
});
let file=null;
let active=false;
const compactLandscape=matchMedia("(max-height: 520px) and (min-width: 480px)");
function applyLayout(){
 document.body.classList.toggle("compact-landscape",compactLandscape.matches);
 if(window.EJS_emulator?.started){
   window.EJS_emulator.gameManager?.setVariable("desmume_screens_layout",compactLandscape.matches?"left/right":"top/bottom");
 }
}
compactLandscape.addEventListener("change",applyLayout);
applyLayout();
el("fullscreen").addEventListener("click",async()=>{
 if(document.fullscreenElement){await document.exitFullscreen?.();return;}
 if(document.body.classList.contains("expanded-view")){document.body.classList.remove("expanded-view");el("fullscreen").textContent="Ampliar";status("Vista normal. Partida local.");return;}
 try{if(document.documentElement.requestFullscreen){await document.documentElement.requestFullscreen();return;}}catch{}
 document.body.classList.add("expanded-view");el("fullscreen").textContent="Reducir";status("Vista ampliada dentro de la consola.");window.scrollTo(0,0);
});
document.addEventListener("fullscreenchange",()=>{el("fullscreen").textContent=document.fullscreenElement?"Salir de pantalla completa":"Ampliar";applyLayout();});
function refreshStart(){el("start").disabled=active||!file||!el("authorized").checked;}
el("authorized").addEventListener("change",refreshStart);
let timeout;
function status(text){el("status").textContent=text;}
function loadScript(src){return new Promise((resolve,reject)=>{const script=document.createElement("script");script.src=src;script.onload=resolve;script.onerror=()=>reject(new Error("No se pudo cargar el motor local"));document.head.appendChild(script);});}
async function checkFile(candidate){
 if(!candidate||!/\.nds$/i.test(candidate.name)||candidate.size<512||candidate.size>maxSize)return false;
 const h=new DataView(await candidate.slice(0,512).arrayBuffer());
 const a9=h.getUint32(0x20,true),s9=h.getUint32(0x2c,true),a7=h.getUint32(0x30,true),s7=h.getUint32(0x3c,true);
 return a9>=512 && a7>=512 && s9>0 && s7>0 && a9+s9<=candidate.size && a7+s7<=candidate.size;
}
let checkSeq=0;
el("rom").addEventListener("change",async()=>{
 const seq=++checkSeq;
 file=null;romDigest=null;el("start").disabled=true;
 const candidate=el("rom").files?.[0];
 try{const valid=await checkFile(candidate);if(seq!==checkSeq)return;if(!valid){status("Archivo NDS inválido o superior a 256 MiB.");return;}file=candidate;status("Archivo preparado. El juego se abre solo al pulsar Jugar.");refreshStart();}catch{if(seq===checkSeq)status("No se pudo leer el archivo.");}
});
el("start").addEventListener("click",async()=>{
 if(!file||active||!el("authorized").checked)return;
 active=true;refreshStart();el("rom").disabled=true;el("authorized").disabled=true;el("restart").hidden=false;status("Iniciando motor local…");
 timeout=setTimeout(()=>status("No se pudo verificar el inicio. Intenta con otro archivo autorizado o vuelve a abrir la consola."),45000);
 try{
  await loadScript("data/assets.js");
  Object.assign(window,{EJS_player:"#game",EJS_core:"desmume",EJS_gameUrl:file,EJS_gameName:"NDS-local",EJS_pathtodata:new URL("data/",document.baseURI).href,EJS_language:"en-US",EJS_disableAutoLang:false,EJS_DEBUG_XX:true,EJS_startOnLoaded:true,EJS_threads:false,EJS_defaultOptions:{desmume_pointer_type:navigator.maxTouchPoints>0?"touch":"mouse",desmume_screens_layout:compactLandscape.matches?"left/right":"top/bottom"},EJS_disableDatabases:true,EJS_disableLocalStorage:true,EJS_noAutoFocus:true,EJS_volume:0,EJS_Buttons:{netplay:false,cheat:false,saveState:false,loadState:false,screenRecord:false,exitEmulation:false},EJS_onGameStart:()=>{clearTimeout(timeout);status("Emulación iniciada. Partida local; guarda antes de salir.");delete window.NE_NDS_ASSETS;document.body.classList.add("playing");el("setup").hidden=true;el("active-name").textContent=file?.name?.slice(0,80)||"ROM local";el("active-name").hidden=false;el("fullscreen").hidden=false;el("touch-controls").hidden=false;el("state-controls").hidden=false;window.EJS_emulator?.toggleVirtualGamepad?.(false);window.EJS_emulator?.menu?.close?.();applyLayout();requestAnimationFrame(()=>{window.EJS_emulator?.elements?.parent?.focus?.({preventScroll:true});window.scrollTo(0,0);});}});
  await loadScript("data/loader.js");
 }catch(err){clearTimeout(timeout);status(err instanceof Error?err.message:"No se pudo iniciar el motor.");}
});
el("restart").addEventListener("click",()=>{el("exit-confirm").hidden=false;el("cancel-exit").focus();});
el("cancel-exit").addEventListener("click",()=>{el("exit-confirm").hidden=true;el("restart").focus();});
el("confirm-exit").addEventListener("click",()=>location.reload());
window.addEventListener("pagehide",()=>{clearTimeout(timeout);applyPadInputs([]);file=null;});
