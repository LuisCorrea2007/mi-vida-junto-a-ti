const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const app=process.env.QA_APP_URL||"http://127.0.0.1:18894",backend="http://127.0.0.1:18765",out=process.env.QA_OUTPUT_DIR||"/tmp/ne-aurora-chat-browser";
fs.mkdirSync(out,{recursive:true});
const user={id:"11111111-1111-4111-8111-111111111111",email:"qa-a@example.invalid",aud:"authenticated",role:"authenticated",app_metadata:{provider:"email"},user_metadata:{name:"QA A"},created_at:"2026-01-01T00:00:00Z",updated_at:"2026-01-01T00:00:00Z"};
const partner="22222222-2222-4222-8222-222222222222",space="33333333-3333-4333-8333-333333333333";
const jwt=[{alg:"HS256",typ:"JWT"},{sub:user.id,aud:"authenticated",role:"authenticated",exp:Math.floor(Date.now()/1000)+3600}].map(x=>Buffer.from(JSON.stringify(x)).toString("base64url")).join(".")+".synthetic";
const session={access_token:jwt,refresh_token:"synthetic-refresh",token_type:"bearer",expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
const records=Array.from({length:62},(_,i)=>({id:"aaaaaaaa-aaaa-4aaa-8aaa-"+String(i).padStart(12,"0"),user_id:partner,recipient_id:user.id,space_id:space,content:i===0?"antiguo tesoro %":"Mensaje sintético "+i,created_at:new Date(1700000000000+i*60000).toISOString(),reply_to:null,read_at:null,edited_at:null,attachment_path:null,attachment_size:null,attachment_kind:null,attachment_mime:null}));
const attempts=[],notices=[],uploads=[],blocked=[],errors=[],results=[];
let failOnce=true,videoBuffer,audioBuffer;
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==","base64");
(async()=>{
const browser=await chromium.launch({executablePath:"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,args:["--mute-audio","--disable-background-networking","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block",permissions:["microphone"]});
await ctx.route("**/*",async route=>{
 const req=route.request(),u=new URL(req.url());
 if(u.origin===app){if(req.method()!=="GET"&&req.method()!=="HEAD")return route.fulfill({status:200,json:{}});return route.continue();}
 if(u.origin!==backend){blocked.push(u.hostname);return route.abort();}
 const h={"access-control-allow-origin":app,"access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,PUT,PATCH,DELETE,OPTIONS","access-control-expose-headers":"content-range","content-range":"0-0/0"};
 if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:h});
 let p;try{p=req.postDataJSON()}catch{}
 if(u.pathname==="/auth/v1/token")return route.fulfill({status:200,headers:h,json:session});
 if(u.pathname==="/auth/v1/user")return route.fulfill({status:200,headers:h,json:user});
 if(u.pathname.endsWith("/rpc/ne_chat_history_v1")){
  let rows=records.filter(m=>!p.p_query||m.content.toLowerCase().includes(p.p_query.toLowerCase()));
  if(p.p_before_time)rows=rows.filter(m=>m.created_at<p.p_before_time||(m.created_at===p.p_before_time&&m.id<p.p_before_id));
  rows=rows.sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id)).slice(0,50);
  return route.fulfill({status:200,headers:h,json:rows});
 }
 if(u.pathname.endsWith("/rpc/ne_chat_send_v1")){
  attempts.push(p);const duplicate=records.some(m=>m.id===p.p_id);
  if(!duplicate)records.push({id:p.p_id,user_id:user.id,recipient_id:p.p_recipient,space_id:p.p_space,content:p.p_content,reply_to:p.p_reply,read_at:null,created_at:new Date().toISOString(),edited_at:null,attachment_kind:p.p_kind,attachment_mime:p.p_mime,attachment_path:p.p_path,attachment_size:p.p_size});
  if(failOnce){failOnce=false;return route.fulfill({status:503,headers:h,json:{message:"synthetic lost response"}});}
  return route.fulfill({status:200,headers:h,json:!duplicate});
 }
 if(u.pathname.includes("/storage/v1/object/aurora-chat-private/")&&req.method()==="POST"){uploads.push(u.pathname);return route.fulfill({status:200,headers:h,json:{Key:u.pathname.slice(19)}});}
 if(u.pathname.includes("/storage/v1/object/")&&req.method()==="GET"&&u.pathname.includes("aurora-chat-private")){
 const m=records.find(x=>x.attachment_path&&u.pathname.endsWith(x.attachment_path));
 return route.fulfill({status:200,headers:h,contentType:m?.attachment_mime||"image/png",body:m?.attachment_kind==="video"?videoBuffer:m?.attachment_kind==="audio"?audioBuffer:png});
 }
 let data=[];const table=u.pathname.split("/").pop();
 if(table==="profiles")data=[{id:user.id,name:"QA A",email:user.email,avatar_url:null,anniversary_date:"2024-02-14"},{id:partner,name:"QA B",avatar_url:null,anniversary_date:"2024-02-14"}];
 if(table==="couple_members")data=[{couple_id:space,user_id:user.id},{couple_id:space,user_id:partner}];
 if(table==="couples")data=[{id:space,code:"synthetic",created_by:user.id}];
 if(table==="notifications"&&req.method()==="POST"){notices.push(p);return route.fulfill({status:201,headers:h,json:[]});}
 if(table==="private_messages"&&req.method()==="PATCH"&&p?.content!==undefined){const id=u.searchParams.get("id")?.replace("eq.","");const m=records.find(m=>m.id===id);if(m){m.content=p.content;m.edited_at=new Date().toISOString();}return route.fulfill({status:200,headers:h,json:[]});}
 if(req.method()==="HEAD")return route.fulfill({status:200,headers:h,body:""});
 return route.fulfill({status:200,headers:h,json:(req.headers().accept||"").includes("vnd.pgrst.object")?data[0]||null:data});
});
await ctx.addInitScript(()=>{
 // Native MediaRecorder with a synthetic WebAudio stream, not the physical microphone.
 // The Mac headless fake-device permission promise was separately observed to remain pending.
 navigator.mediaDevices.getUserMedia=async()=>{
  if(window.__qaMicDenied)throw new DOMException("Synthetic denial","NotAllowedError");
  if(window.__qaMicPending)await new Promise(resolve=>{window.__qaMicResolve=resolve;});
  const audio=new AudioContext();await audio.resume();
  const dest=audio.createMediaStreamDestination(),osc=audio.createOscillator(),gain=audio.createGain();
  osc.frequency.value=370;gain.gain.value=0.01;osc.connect(gain);gain.connect(dest);osc.start();
  for(const track of dest.stream.getTracks()){const stop=track.stop.bind(track);track.stop=()=>{stop();osc.stop();void audio.close();};}
  window.__qaAudioStream=dest.stream;return dest.stream;
 };
});
await ctx.addInitScript(s=>{localStorage.setItem("sb-127-auth-token",JSON.stringify(s));localStorage.setItem("ne-visual-appearance-v1","glass");},session);
const page=await ctx.newPage();page.setDefaultTimeout(45000);page.on("pageerror",e=>errors.push(e.message));
async function test(name,fn){try{await fn();results.push({name,ok:true});}catch(e){results.push({name,ok:false,error:e.message});}console.log(JSON.stringify(results.at(-1)));}
try{
 await page.goto(app+"/mensajes");
 await test("historical search from actual route",async()=>{await page.getByText("Mensaje sintético 61",{exact:true}).waitFor();assert.equal(await page.getByText("antiguo tesoro %",{exact:true}).count(),0);await page.getByRole("textbox",{name:"Buscar mensajes"}).fill("tesoro %");await page.getByText("antiguo tesoro %",{exact:true}).waitFor();await page.getByRole("button",{name:"Limpiar búsqueda de mensajes"}).click();await page.getByText("Mensaje sintético 61",{exact:true}).waitFor();});
 await test("retry after committed/lost response uses same UUID",async()=>{await page.getByRole("textbox",{name:"Escribir mensaje"}).fill("reintento privado QA");await page.getByRole("button",{name:"Enviar",exact:true}).click();await page.getByRole("button",{name:"Reintentar envío"}).waitFor();await page.getByRole("button",{name:"Reintentar envío"}).click();await page.getByText("reintento privado QA",{exact:true}).waitFor();assert.equal(attempts.length,2);assert.equal(attempts[0].p_id,attempts[1].p_id);assert.equal(records.filter(x=>x.content==="reintento privado QA").length,1);assert.equal(notices.length,0);});
 await test("edit own message",async()=>{await page.getByRole("button",{name:"Editar mensaje"}).last().click();await page.getByRole("textbox",{name:"Escribir mensaje"}).fill("editado QA");await page.getByRole("button",{name:"Guardar edición"}).click();await page.getByText("editado QA",{exact:true}).waitFor();});
 await test("reject fake SVG and send private image",async()=>{const input=page.locator('input[type=file][aria-label="Seleccionar archivo"]');await input.setInputFiles({name:"bad.svg",mimeType:"image/svg+xml",buffer:Buffer.from("<svg/>")});await page.getByText(/Formato o tamaño no permitido/).first().waitFor();assert.equal(uploads.length,0);await input.setInputFiles({name:"original.png",mimeType:"image/png",buffer:png});await page.getByText(/Foto ·/).waitFor();await page.getByRole("button",{name:"Enviar",exact:true}).click();await page.getByRole("button",{name:"Ver foto"}).waitFor();assert.equal(uploads.length,1);assert(!uploads[0].includes("original.png"));await page.getByRole("button",{name:"Ver foto"}).click();await page.getByAltText("Foto adjunta").waitFor();assert((await page.getByAltText("Foto adjunta").getAttribute("src")).startsWith("blob:"));assert(notices.every(n=>n.message==="Tienes un mensaje privado."));});
 await test("microphone denial exposes clear fallback",async()=>{await page.evaluate(()=>window.__qaMicDenied=true);await page.getByRole("button",{name:"Grabar nota de voz"}).click();await page.getByRole("alert").filter({hasText:/No se pudo acceder al micrófono/}).waitFor();await page.evaluate(()=>window.__qaMicDenied=false);});
 await test("cancel pending microphone request stops late stream",async()=>{await page.evaluate(()=>window.__qaMicPending=true);await page.getByRole("button",{name:"Grabar nota de voz"}).click();await page.getByRole("button",{name:"Cancelar permiso"}).click();await page.evaluate(()=>{window.__qaMicPending=false;window.__qaMicResolve();});await page.waitForFunction(()=>window.__qaAudioStream?.getTracks().every(t=>t.readyState==="ended"));});
 await test("voice record stop + send with synthetic stream / native MediaRecorder",async()=>{await page.getByRole("button",{name:"Grabar nota de voz"}).click();await page.getByRole("button",{name:"Terminar grabación"}).waitFor();await page.waitForTimeout(1200);await page.getByRole("button",{name:"Terminar grabación"}).click();await page.getByText(/Audio ·/).waitFor();audioBuffer=Buffer.from(await page.getByLabel("Vista previa de nota de voz").evaluate(async el=>Array.from(new Uint8Array(await (await fetch(el.src)).arrayBuffer()))));await page.getByRole("button",{name:"Enviar",exact:true}).click();await page.getByRole("button",{name:"Escuchar audio"}).waitFor();await page.getByRole("button",{name:"Escuchar audio"}).click();await page.waitForFunction(()=>[...document.querySelectorAll("audio")].some(a=>a.readyState>=1));assert.equal(attempts.at(-1).p_kind,"audio");assert(await page.evaluate(()=>window.__qaAudioStream.getTracks().every(t=>t.readyState==="ended")));});
 await test("original synthetic video attachment",async()=>{const bytes=await page.evaluate(async()=>{const c=document.createElement("canvas");c.width=32;c.height=32;const g=c.getContext("2d");g.fillStyle="#5599cc";g.fillRect(0,0,32,32);const stream=c.captureStream(10),r=new MediaRecorder(stream,{mimeType:"video/webm"}),parts=[];r.ondataavailable=e=>parts.push(e.data);const done=new Promise(resolve=>r.onstop=resolve);r.start();for(let i=0;i<5;i++){g.fillStyle=i%2?"#5599cc":"#bb77aa";g.fillRect(0,0,32,32);await new Promise(resolve=>setTimeout(resolve,100));}r.stop();await done;stream.getTracks().forEach(t=>t.stop());return Array.from(new Uint8Array(await new Blob(parts).arrayBuffer()));});videoBuffer=Buffer.from(bytes);await page.locator('input[type=file][aria-label="Seleccionar archivo"]').setInputFiles({name:"synthetic.webm",mimeType:"video/webm",buffer:videoBuffer});await page.getByText(/Video ·/).waitFor();await page.getByRole("button",{name:"Enviar",exact:true}).click();await page.getByRole("button",{name:"Ver video"}).waitFor();await page.getByRole("button",{name:"Ver video"}).click();await page.waitForFunction(()=>[...document.querySelectorAll("video")].some(v=>v.readyState>=1));assert.equal(attempts.at(-1).p_kind,"video");});
 await test("no horizontal overflow 320 & desktop and visible controls",async()=>{for(const width of [320,390,1366]){await page.setViewportSize({width,height:width===1366?900:740});await page.waitForTimeout(250);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert(await page.getByRole("textbox",{name:"Escribir mensaje"}).isVisible());await page.screenshot({path:path.join(out,"chat-"+width+".png")});}});
 await test("no persisted sensitive draft",async()=>{await page.getByRole("textbox",{name:"Escribir mensaje"}).fill("never-persist-this-qa");assert(await page.evaluate(()=>![...Object.values(localStorage),...Object.values(sessionStorage)].some(v=>v.includes("never-persist-this-qa"))));});
}finally{await browser.close();}
fs.writeFileSync(path.join(out,"results.json"),JSON.stringify({results,errors,blocked,attempts:attempts.map(p=>({id:p.p_id,kind:p.p_kind})),uploads:uploads.length,notices:notices.length},null,2));
if(results.some(r=>!r.ok)||errors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exit(1)});
