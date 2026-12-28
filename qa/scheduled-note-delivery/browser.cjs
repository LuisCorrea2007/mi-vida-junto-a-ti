// Source-only QA harness, run later against isolated compiled app + mocked
// Supabase URLs. Never connect to real accounts, media, or notifications.
const { chromium }=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const app=process.env.QA_APP_URL||"http://127.0.0.1:18924", backend=process.env.QA_BACKEND_URL||"http://127.0.0.1:18765";
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(app)&&/^http:\/\/127\.0\.0\.1:\d+$/.test(backend));
const out=process.env.QA_OUTPUT_DIR||"/tmp/ne-scheduled-note-browser";fs.mkdirSync(out,{recursive:true});
const me="11111111-1111-4111-8111-111111111111", partner="22222222-2222-4222-8222-222222222222", couple="33333333-3333-4333-8333-333333333333";
const ownerMember="44444444-4444-4444-8444-444444444444", partnerMember="55555555-5555-4555-8555-555555555555";
const binding={couple_id:couple,owner_member_id:ownerMember,recipient_member_id:partnerMember,recipient_id:partner};
const user={id:me,email:"qa-scheduled@example.invalid",aud:"authenticated",role:"authenticated",app_metadata:{provider:"email"},user_metadata:{name:"QA"},created_at:"2026-01-01T00:00:00Z",updated_at:"2026-01-01T00:00:00Z"};
const jwt=[{alg:"HS256",typ:"JWT"},{sub:me,aud:"authenticated",role:"authenticated",exp:Math.floor(Date.now()/1000)+3600}].map(x=>Buffer.from(JSON.stringify(x)).toString("base64url")).join(".")+".synthetic";
const session={access_token:jwt,refresh_token:"synthetic-refresh",token_type:"bearer",expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
let activeBinding=binding, released=false, failReads=false, stale=false, loseFirstAck=true, holdNextOwned=false;
let heldResolve, releaseHeld, heldDoneResolve;
const heldReached=new Promise(r=>heldResolve=r),heldRelease=new Promise(r=>releaseHeld=r),heldDone=new Promise(r=>heldDoneResolve=r);
const bUser={...user,id:partner,email:"qa-account-b@example.invalid"};
const bJwt=[{alg:"HS256",typ:"JWT"},{sub:partner,aud:"authenticated",role:"authenticated",exp:Math.floor(Date.now()/1000)+3600}].map(x=>Buffer.from(JSON.stringify(x)).toString("base64url")).join(".")+".synthetic";
const bSession={...session,access_token:bJwt,user:bUser};
const rpc=[],forbidden=[],external=[],errors=[],owned=[],requests=new Map(),readMethods=new Set();
const serverNow="2027-11-07T07:00:00Z", future="2028-11-05T05:30:00Z", future2="2028-11-05T06:30:00Z", local="2028-11-05T01:30";
const received={id:"66666666-6666-4666-8666-666666666666",revision:1,title:"QA recibió ahora",content:"QA RECIPIENT CANARY",category:"amor",release_at:"2027-11-07T06:00:00Z",original_release_at:"2027-11-07T06:00:00Z",local_time:"2027-11-07T01:00:00",zone_name:"America/New_York",created_at:"2027-10-01T00:00:00Z",updated_at:"2027-10-01T00:00:00Z",status:"available",is_owner:false};
const legacy={id:"77777777-7777-4777-8777-777777777777",user_id:me,title:"QA legacy visible",content:"legacy only",category:"amor",is_favorite:false,is_archived:false,created_at:"2026-01-01T00:00:00Z",scheduled_date:"2028-11-05"};
const rows={profiles:[{id:me,name:"QA owner"},{id:partner,name:"QA pareja"}], couple_members:[{id:ownerMember,couple_id:couple,user_id:me},{id:partnerMember,couple_id:couple,user_id:partner}],couples:[{id:couple,code:"qa"}],notes:[legacy]};
const summary=({content,...rest})=>rest;
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,args:["--mute-audio","--disable-background-networking"]});
 const ctx=await browser.newContext({viewport:{width:280,height:740},deviceScaleFactor:4,hasTouch:true,isMobile:true,serviceWorkers:"block"});
 let page;
 try {
 await ctx.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url()),method=req.method();
  if(u.origin===app)return ["GET","HEAD"].includes(method)?route.continue():route.fulfill({status:200,json:{}});
  if(u.origin!==backend){external.push(u.origin);return route.abort();}
  const headers={"access-control-allow-origin":app,"access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,PATCH,DELETE,OPTIONS","access-control-expose-headers":"content-range","content-range":"0-0/0"};
  const ok=json=>route.fulfill({status:200,headers,json});
  const reject=(status,code)=>route.fulfill({status,headers,json:{code,message:"Synthetic failure"}});
  if(method==="OPTIONS")return route.fulfill({status:204,headers});
  if(u.pathname==="/auth/v1/token")return ok(session);
  if(u.pathname==="/auth/v1/user")return ok(user);
  if(u.pathname.includes("/storage/")){forbidden.push(u.pathname);return reject(403,"42501");}
  if(u.pathname.includes("/rpc/")){
    const name=u.pathname.split("/").pop(),args=req.postDataJSON()||{};
    if(!name.startsWith("scheduled_note_"))return ok(null);
    const bearer=req.headers().authorization;
    // Assert actual synthetic wire identity; never log the header/token.
    assert(bearer==="Bearer "+jwt||bearer==="Bearer "+bJwt,"scheduled RPC must send explicit authenticated JWT");
    rpc.push({name,args,actor:bearer==="Bearer "+jwt?"A":"B"});
    if(failReads&&["scheduled_note_binding_v1","scheduled_note_list_v1","scheduled_note_get_v1"].includes(name))return reject(503,"XX000");
    // A and B have distinct principal-owned lists. Do not let the mock
    // accidentally return A's private rows to B's correctly pinned token.
    if(bearer==="Bearer "+bJwt){
      if(name==="scheduled_note_binding_v1")return ok(activeBinding?{couple_id:couple,owner_member_id:partnerMember,recipient_member_id:ownerMember,recipient_id:me}:null);
      if(name==="scheduled_note_list_v1")return ok({server_now:serverNow,items:[]});
      if(name==="scheduled_note_get_v1")return ok(null);
      return reject(403,"42501");
    }
    if(name==="scheduled_note_binding_v1")return ok(activeBinding);
    if(name==="scheduled_note_time_v1"){assert.equal(args.local_time,local);assert.equal(args.zone_name,"America/New_York");return ok([{instant:future,offset_minutes:-240},{instant:future2,offset_minutes:-300}]);}
    if(name==="scheduled_note_list_v1"){
      if(holdNextOwned&&args.box==="owned"&&bearer==="Bearer "+jwt){
        holdNextOwned=false;heldResolve();await heldRelease;
        try{return await ok({server_now:serverNow,items:[{...summary(owned[0]),title:"LATE WRONG ACCOUNT CANARY"}]});}catch{return;}finally{heldDoneResolve();}
      }
      return ok({server_now:serverNow,items:args.box==="owned"?owned.map(summary):activeBinding&&released?[summary(received)]:[]});
    }
    if(name==="scheduled_note_get_v1")return ok(owned.find(x=>x.id===args.note_id)||(activeBinding&&released&&args.note_id===received.id?received:null));
    if(name==="scheduled_note_create_v1"){
      if(!activeBinding||args.owner_member!==ownerMember||args.recipient_member!==partnerMember)return reject(403,"42501");
      const existing=requests.get(args.request_id); if(existing)return ok({id:existing.id,revision:existing.revision});
      const note={id:"88888888-8888-4888-8888-"+String(owned.length+1).padStart(12,"0"),revision:1,title:args.note_title,content:args.note_content,category:args.note_category,
        release_at:args.instant,original_release_at:args.instant,local_time:args.local_time+":00",zone_name:args.zone_name,created_at:serverNow,updated_at:serverNow,status:"pending",is_owner:true,recipient_id:partner};
      owned.push(note);requests.set(args.request_id,note);if(loseFirstAck){loseFirstAck=false;return route.abort("failed");}return ok({id:note.id,revision:1});
    }
    if(name==="scheduled_note_edit_v1"||name==="scheduled_note_transition_v1"){
      const target=owned.find(x=>x.id===args.note_id);
      if(!target)return reject(403,"42501");
      if(stale||target.revision!==args.expected_revision){stale=false;return reject(409,"40001");}
      target.revision++;
      if(name==="scheduled_note_edit_v1"){target.title=args.note_title;target.content=args.note_content;target.category=args.note_category;target.local_time=args.local_time+":00";target.zone_name=args.zone_name;target.original_release_at=args.instant;target.release_at=args.instant;}
      else if(args.action==="cancel")target.status="cancelled";else {target.status="available";target.release_at=serverNow;}
      return ok({id:target.id,revision:target.revision});
    }
    throw Error("Unexpected scheduled RPC: "+name);
  }
  const table=u.pathname.split("/").pop();
  if(["notes","note_replies","note_reactions","note_attachments","notifications","scheduled_notes_v1"].includes(table)){
    if(!["GET","HEAD"].includes(method)){forbidden.push({table,method});return reject(403,"42501");}
    readMethods.add(method+" "+table);
  }
  if(table==="scheduled_notes_v1"){forbidden.push("direct table read");return reject(403,"42501");}
  const data=(rows[table]||[]).filter(r=>[...u.searchParams.entries()].every(([k,v])=>v.startsWith("eq.")?String(r[k])===v.slice(3):v.startsWith("ilike.")?String(r[k]??"").toLowerCase().includes(v.slice(6).replace(/^%|%$/g,"").toLowerCase()):true));
  return ok((req.headers().accept||"").includes("vnd.pgrst.object")?data[0]??null:data);
 });
 page=await ctx.newPage();page.setDefaultTimeout(12000);page.on("pageerror",e=>errors.push(String(e)));
 const btn=name=>page.getByRole("button",{name,exact:true});
 await page.goto(app+"/auth");
 await page.locator("#li-email").fill(user.email);await page.locator("#li-pass").fill("Synthetic1234!");
 await page.locator("form").filter({has:page.locator("#li-email")}).locator("button[type=submit]").click();await page.waitForURL("**/panel");
 await page.goto(app+"/notas");await page.getByText(legacy.title,{exact:true}).waitFor();
 assert.equal(rpc.length,0,"legacy remains without scheduled RPC");
 await btn("Para una fecha").click();await page.getByRole("heading",{name:"Notas para una fecha"}).waitFor();
 await btn("Programar nota").click();let d=page.getByRole("dialog");
 await d.locator("#sn-title").fill("QA nota futura");await d.locator("#sn-content").fill("QA OWNER CANARY");
 await d.locator("#sn-local").fill(local);await d.locator("#sn-zone").fill("America/New_York");
 assert.equal(rpc.filter(x=>x.name==="scheduled_note_time_v1").length,0,"no per-keystroke preview");
 // Visibility-only hide must not discard draft or selected time fields.
 await page.evaluate(()=>{Object.defineProperty(document,"visibilityState",{configurable:true,get:()=>"hidden"});document.dispatchEvent(new Event("visibilitychange"));});
 await page.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>b.textContent.includes("Verificar fecha")&&b.disabled));
 assert.equal(await d.locator("#sn-title").inputValue(),"QA nota futura");
 assert.equal(await d.locator("#sn-content").inputValue(),"QA OWNER CANARY");
 await page.evaluate(()=>{delete document.visibilityState;document.dispatchEvent(new Event("visibilitychange"));});
 // Click waits for fresh verified binding to re-enable preview.
 await d.getByRole("button",{name:"Verificar fecha"}).click();
 await d.getByText(/UTC-04:00/).waitFor();await d.getByText(/UTC-05:00/).waitFor();
 assert(await d.getByRole("button",{name:"Confirmar fecha y guardar"}).isDisabled(),"fold explicit choice");
 await d.getByRole("radio").nth(1).check();
 await page.evaluate(()=>{document.documentElement.style.fontSize="200%";});
 const geometry=await d.evaluate(el=>({scroll:el.scrollWidth,client:el.clientWidth}));
 assert(geometry.scroll<=geometry.client+1,JSON.stringify(geometry));
 await d.getByRole("button",{name:"Confirmar fecha y guardar"}).scrollIntoViewIfNeeded();
 assert(await d.getByRole("button",{name:"Confirmar fecha y guardar"}).isVisible(),"confirmation reachable at text200");
 await page.screenshot({path:out+"/form-280-text200.png"});await page.evaluate(()=>{document.documentElement.style.fontSize="";});
 await page.screenshot({path:out+"/form-280-normal.png"});
 const layouts=[];
 for(const size of [{width:568,height:320},{width:1366,height:768}]){
   await page.setViewportSize(size);
   const measured=await d.evaluate(el=>({scroll:el.scrollWidth,client:el.clientWidth,docScroll:document.documentElement.scrollWidth,docClient:document.documentElement.clientWidth}));
   assert(measured.scroll<=measured.client+1&&measured.docScroll<=measured.docClient+1,JSON.stringify({size,measured}));
   layouts.push({...size,...measured});
   await page.screenshot({path:out+"/form-"+size.width+".png"});
 }
 await page.setViewportSize({width:280,height:740});

 await d.getByRole("button",{name:"Confirmar fecha y guardar"}).click();
 await d.getByText("No se confirmó el cambio.",{exact:false}).waitFor();
 assert.equal(owned.length,1,"mock server committed despite lost ACK");
 await ctx.setOffline(true);
 await d.getByText(/Verificando el vínculo/).waitFor();
 assert.equal(await d.locator("#sn-title").inputValue(),"QA nota futura");
 assert.equal(await d.locator("#sn-content").inputValue(),"QA OWNER CANARY");
 assert(await d.getByRole("button",{name:"Reintentar"}).isDisabled());
 await ctx.setOffline(false);
 await d.getByRole("button",{name:"Reintentar"}).click();
 await page.getByText("QA nota futura",{exact:true}).waitFor();
 const create=rpc.filter(x=>x.name==="scheduled_note_create_v1");
 assert.equal(create.length,2);assert.equal(create[0].args.request_id,create[1].args.request_id);
 assert.equal(owned.length,1,"exact same idempotency key retained across offline retry");
 assert.equal(create[0].args.instant,future2);assert.equal(create[0].args.owner_member,ownerMember);assert.equal(create[0].args.recipient_member,partnerMember);
 await page.getByText("QA nota futura",{exact:true}).click();d=page.getByRole("dialog");await d.getByText("QA OWNER CANARY").waitFor();
 await d.getByRole("button",{name:"Cancelar publicación",exact:true}).click();
 stale=true;await d.getByRole("button",{name:"Confirmar cancelación",exact:true}).click();await d.getByRole("alert").waitFor();
 await d.getByRole("button",{name:"Cerrar",exact:true}).last().click();
 // Successful owner edit updates only the exact revision, then explicit
 // publication removes future edit/cancel affordances.
 await page.getByText("QA nota futura",{exact:true}).click();d=page.getByRole("dialog");
 await d.getByRole("button",{name:"Editar nota",exact:true}).click();d=page.getByRole("dialog");
 await d.locator("#sn-title").fill("QA nota editada");await d.locator("#sn-content").fill("QA OWNER EDITED");
 await d.getByRole("button",{name:"Verificar fecha"}).click();await d.getByRole("radio").first().check();
 await d.getByRole("button",{name:"Guardar cambios"}).click();
 await page.getByText("QA nota editada",{exact:true}).waitFor();
 assert.equal(owned[0].revision,2);assert.equal(owned[0].content,"QA OWNER EDITED");
 await page.getByText("QA nota editada",{exact:true}).click();d=page.getByRole("dialog");
 await d.getByRole("button",{name:"Publicar ahora",exact:true}).click();
 await d.getByRole("button",{name:"Confirmar publicación",exact:true}).click();
 await d.getByText("Disponible",{exact:true}).waitFor();
 assert.equal(owned[0].revision,3);assert.equal(await d.getByRole("button",{name:"Editar nota",exact:true}).count(),0);
 await d.getByRole("button",{name:"Cerrar",exact:true}).last().click();
 // Separate pending note soft cancelled and retained by owner.
 await btn("Programar nota").click();d=page.getByRole("dialog");
 await d.locator("#sn-title").fill("QA nota cancelada");await d.locator("#sn-content").fill("QA OWNER CANCELLED");
 await d.locator("#sn-local").fill(local);await d.locator("#sn-zone").fill("America/New_York");
 await d.getByRole("button",{name:"Verificar fecha"}).click();await d.getByRole("radio").first().check();
 await d.getByRole("button",{name:"Confirmar fecha y guardar"}).click();
 await page.getByText("QA nota cancelada",{exact:true}).click();d=page.getByRole("dialog");
 await d.getByRole("button",{name:"Cancelar publicación",exact:true}).click();
 await d.getByRole("button",{name:"Confirmar cancelación",exact:true}).click();
 await d.getByText("Cancelada",{exact:true}).waitFor();await d.getByText("QA OWNER CANCELLED",{exact:true}).waitFor();
 assert.equal(owned[1].status,"cancelled");assert.equal(owned[1].revision,2);
 await d.getByRole("button",{name:"Cerrar",exact:true}).last().click();
 await btn("Recibidas").click();await page.getByText("Todavía no hay notas disponibles.",{exact:true}).waitFor();
 assert.equal(await page.getByText("QA RECIPIENT CANARY",{exact:true}).count(),0);
 released=true;await btn("Actualizar").click();await page.getByText(received.title,{exact:true}).waitFor();await page.getByText(received.title,{exact:true}).click();
 await page.getByText("QA RECIPIENT CANARY",{exact:true}).waitFor();
 activeBinding=null;await page.evaluate(()=>window.dispatchEvent(new Event("online")));await page.getByText("QA RECIPIENT CANARY",{exact:true}).waitFor({state:"hidden",timeout:30000});
 await page.getByText(received.title,{exact:true}).waitFor({state:"hidden",timeout:30000});
 activeBinding=binding;failReads=true;await page.evaluate(()=>window.dispatchEvent(new Event("online")));await page.getByRole("alert").waitFor({timeout:30000});
 assert.equal(await page.getByText("QA RECIPIENT CANARY",{exact:true}).count(),0);
 // Deterministic browser ABA: hold A owned-list request at intercepted wire,
 // perform B→A synthetic cross-tab auth events before releasing late payload.
 failReads=false;activeBinding=binding;
 await btn("Mis programadas").click();await page.getByText("QA nota editada",{exact:true}).waitFor();
 // Detect even a transient DOM insertion, not only the final screen.
 await page.evaluate(()=>{
   window.__qaLateWrongSeen=false;
   const check=()=>{if(document.body.textContent.includes("LATE WRONG ACCOUNT CANARY"))window.__qaLateWrongSeen=true;};
   new MutationObserver(check).observe(document.body,{childList:true,subtree:true,characterData:true});check();
 });
 holdNextOwned=true;await btn("Actualizar").click();await heldReached;
 await page.evaluate(async({a,b})=>{
   const key=Object.keys(localStorage).find(k=>{try{return JSON.parse(localStorage.getItem(k)||"null")?.access_token===a.access_token;}catch{return false;}});
   if(!key)throw Error("synthetic session key unavailable");
   const channel=new BroadcastChannel(key),observer=new BroadcastChannel(key);
   const observed=new Promise((resolve,reject)=>{
     let count=0;
     const timeout=setTimeout(()=>reject(Error("synthetic broadcast barrier timeout")),3000);
     observer.onmessage=()=>{if(++count===2){clearTimeout(timeout);resolve();}};
   });
   localStorage.setItem(key,JSON.stringify(b));channel.postMessage({event:"SIGNED_IN",session:b});
   localStorage.setItem(key,JSON.stringify(a));channel.postMessage({event:"SIGNED_IN",session:a});
   await observed;observer.close();channel.close();
 },{a:session,b:bSession});
 // Both synthetic auth broadcasts acknowledged by independent observer.
 releaseHeld();
 await heldDone; // the delayed mock was delivered or its aborted request was discarded
 assert.equal(await page.getByText("LATE WRONG ACCOUNT CANARY",{exact:true}).count(),0,"late ABA content must not render");
 assert.equal(await page.evaluate(()=>window.__qaLateWrongSeen),false,"late ABA text never appeared");
 // Existing auth lifecycle may navigate to panel on account change.
 // Reenter Notes through the public route, or retry if it remained open.
 // Assert observer before any reload; there was no stale body inserted.
 const actorResetRoute=new URL(page.url()).pathname;
 if(actorResetRoute!=="/notas"){
   await page.goto(app+"/notas");
   await page.getByText(legacy.title,{exact:true}).waitFor();
   await btn("Para una fecha").click();
 }else await btn("Actualizar").click();
 await page.getByText("QA nota editada",{exact:true}).waitFor({timeout:15000});
 assert.equal(await page.getByText("LATE WRONG ACCOUNT CANARY",{exact:true}).count(),0,"canary absent on fresh recovery");
 assert.notEqual(rpc.filter(x=>x.name==="scheduled_note_list_v1").at(-1)?.actor,"B","recovery not dispatched as previous actor");
 // Separate shared search/export/timeline surfaces must not load this module.
 await page.goto(app+"/panel");await page.getByRole("button",{name:"Buscar en todo"}).waitFor();
 const scheduledBefore=rpc.length;
 await page.getByRole("button",{name:"Buscar en todo"}).click();
 await page.getByLabel("Buscar en Nuestro Espacio").fill("QA nota editada");
 await page.getByText(/No hay contenido que coincida/).waitFor();
 assert.equal(await page.getByText("QA OWNER EDITED",{exact:true}).count(),0);
 await page.goto(app+"/recuerdos");await page.getByRole("heading",{name:/Recuerdos/i}).first().waitFor();
 assert.equal(await page.getByText("QA nota editada",{exact:true}).count(),0);
 await page.goto(app+"/ajustes");await page.getByText(/notas de publicación futura de Para una fecha/).waitFor();
 assert.equal(rpc.length,scheduledBefore,"global search, timeline and backup UI must not call private scheduled RPCs");
 assert.deepEqual(forbidden,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({ok:true,rpc:rpc.map(x=>({name:x.name,actor:x.actor})),legacyWrites:forbidden,readMethods:[...readMethods],authResetRoute:actorResetRoute,external,errors,geometry,layouts},null,2));
 }catch(e){
   if(page){await page.screenshot({path:out+"/failure.png",fullPage:true}).catch(()=>{});console.error(JSON.stringify({url:page.url(),ownedCount:owned.length,readMethods:[...readMethods],rpcTail:rpc.slice(-12).map(x=>({name:x.name,actor:x.actor})),external,errors,forbidden}));}
   throw e;
 }finally{await ctx.close();await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
