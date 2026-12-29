// Local-only synthetic fixture. Compare the same script against before/after builds.
// QA_BASELINE=1 records the old behaviour without requiring the improved thresholds.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const app = process.env.QA_APP_URL || "http://127.0.0.1:18941";
const backend = "http://127.0.0.1:18765";
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(app)) throw Error("Loopback only");
const out = process.env.QA_OUTPUT_DIR || "/tmp/ne-perf";
fs.mkdirSync(out, {recursive: true});
const user = {
  id: "11111111-1111-4111-8111-111111111111", email: "qa-a@example.invalid",
  aud: "authenticated", role: "authenticated", user_metadata: {name: "QA A"}, app_metadata: {provider:"email"},
  created_at: "2026-01-01T00:00:00Z",
};
const partner = "22222222-2222-4222-8222-222222222222", couple = "33333333-3333-4333-8333-333333333333";
const jwt = [{alg:"HS256",typ:"JWT"},{sub:user.id,aud:"authenticated",role:"authenticated",exp:Math.floor(Date.now()/1000)+3600}]
 .map(x => Buffer.from(JSON.stringify(x)).toString("base64url")).join(".")+".synthetic";
const session = {access_token:jwt,refresh_token:"synthetic-refresh",token_type:"bearer",expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
const profile = (id,name) => ({id,name,email:"qa@example.invalid",avatar_url:null,anniversary_date:"2024-02-14",location:null,latitude:null,longitude:null,location_updated_at:null,location_shares_until:null,location_accuracy:null});
const results=[], errors=[], blocked=[], reads=[], writes=[], failures=[];
let marker = 0, membershipPhase="paired";
let pendingMembership=[];
function releaseMembership(next) {
  membershipPhase=next;
  const waiters=pendingMembership;pendingMembership=[];
  for(const resolve of waiters)resolve();
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,args:["--mute-audio","--disable-background-networking"]});
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
 await ctx.routeWebSocket("**/*", ws=>ws.close());
 await ctx.addInitScript(()=>{
  const real=window.fetch.bind(window);
  window.__qaPerfEvents=[];
  function record(e){window.__qaPerfEvents.push({...e,t:performance.now()});}
  window.fetch=(input,init)=>{
   const u=new URL(input instanceof Request?input.url:String(input),location.href);
   const term=[...u.searchParams.values()].find(v=>v.startsWith("ilike."));
   if(term&&u.hostname==="127.0.0.1"&&u.port==="18765"){
    const signal=init?.signal || (input instanceof Request ? input.signal : undefined);
    const table=u.pathname.split("/").at(-1);
    record({e:"start",term,table});
    signal?.addEventListener("abort",()=>record({e:"abort",term,table}),{once:true});
   }
   return real(input,init);
  };
  document.addEventListener("input",e=>{if(e.target?.getAttribute("aria-label")==="Buscar en Nuestro Espacio")record({e:"input",value:e.target.value});},true);
 });
 await ctx.route("**/*",async route=>{
  const req=route.request(), u=new URL(req.url());
  if(u.origin===app && ["GET","HEAD"].includes(req.method()))return route.continue();
  if(u.origin!==backend){blocked.push(u.origin+" "+req.method());return route.abort();}
  const headers={"access-control-allow-origin":app,"access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,PATCH,DELETE,OPTIONS","access-control-expose-headers":"content-range","content-range":"0-0/0"};
  if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
  if(u.pathname==="/auth/v1/token")return route.fulfill({status:200,headers,json:session});
  if(u.pathname==="/auth/v1/user")return route.fulfill({status:200,headers,json:user});
  if(u.pathname==="/auth/v1/logout")return route.fulfill({status:204,headers});
  if(u.pathname.startsWith("/rest/v1/") && ["GET","HEAD"].includes(req.method()))reads.push({t:Date.now(),table:u.pathname.split("/").at(-1),marker});
  else if(req.method()!=="GET"&&req.method()!=="HEAD")writes.push({method:req.method(),path:u.pathname});
  if(u.pathname.includes("/rpc/"))return route.fulfill({status:200,headers,json:null});
  let rows=[];
  const table=u.pathname.split("/").at(-1);
  if(table==="profiles") rows=[profile(user.id,"QA A"),profile(partner,"QA B")].filter(p=>!u.searchParams.has("id")||u.searchParams.get("id").includes(p.id));
  if(table==="couple_members"){
    if(membershipPhase==="hold")await new Promise(resolve=>pendingMembership.push(resolve));
    if(membershipPhase==="error")return route.fulfill({status:503,headers,json:{message:"Synthetic membership unavailable"}});
    rows=membershipPhase==="paired"?[{ id: "44444444-4444-4444-8444-444444444441", couple_id: couple, user_id: user.id },{ id: "44444444-4444-4444-8444-444444444442", couple_id: couple, user_id: partner }]:[];
  }
  if(table==="couples")rows=[{id:couple,code:"synthetic",created_by:user.id}];
  const term=[...u.searchParams.values()].find(v=>v.startsWith("ilike."));
  if(term){
    if(term.includes("viejo")||term.includes("cerrar"))await new Promise(r=>setTimeout(r,1100));
    if(table==="notes")rows=[{id:"aaaaaaaa-aaaa-4aaa-8aaa-000000000001",title:membershipPhase==="solo"?"Resultado propio QA":term.includes("nuevo")?"Resultado nuevo QA":"Resultado viejo QA",category:"general"}];
  }
  if(req.method()==="HEAD")return route.fulfill({status:200,headers,body:""});
  try { await route.fulfill({status:200,headers,json:(req.headers().accept||"").includes("vnd.pgrst.object")?rows[0]||null:rows}); }
  catch(e){ if(!term)throw e; } // canceled fixture requests can no longer receive their mock response
 });
 const page=await ctx.newPage();
 page.setDefaultTimeout(20000);
 page.on("pageerror",e=>errors.push(e.message));
 page.on("requestfailed",r=>{const u=new URL(r.url());if(u.origin===backend&&u.search.includes("ilike"))failures.push({t:Date.now(),failure:r.failure()?.errorText});});
 const test=async(name,fn)=>{try{const metric=await fn();results.push({name,pass:true,...(metric||{})});}catch(e){results.push({name,pass:false,error:e.message});await page.screenshot({path:path.join(out,"fail-"+results.length+".png")}).catch(()=>{});} console.log(JSON.stringify(results.at(-1)));};
 try{
 await test("Synthetic login and panel",async()=>{
  await page.goto(app+"/auth");
  await page.locator("#li-email").fill(user.email);await page.locator("#li-pass").fill("Synthetic1234!");
  await page.locator("form").filter({has:page.locator("#li-email")}).locator("button[type=submit]").click();
  await page.waitForURL("**/panel");await page.locator("main[data-screen]").waitFor();
  await page.getByRole("button",{name:"Buscar en todo"}).waitFor();
 });
 await test("Same-session sign-in broadcasts do not replay global reads",async()=>{
  await page.waitForTimeout(1500);
  const key=await page.evaluate(()=>Object.keys(localStorage).find(k=>k.endsWith("-auth-token")));
  assert(key,"Synthetic auth channel storage key missing");
  async function event(event,s=session){
    await page.evaluate(({key,event,session})=>{const c=new BroadcastChannel(key);c.postMessage({event,session});c.close();},{key,event,session:s});
    await page.waitForTimeout(450);
  }
  marker=1;
  for(let i=0;i<4;i++)await event("SIGNED_IN");
  const duplicateReads=reads.filter(r=>r.marker===1).length;
  marker=2;await event("USER_UPDATED");
  const userUpdatedReads=reads.filter(r=>r.marker===2).length;
  assert(userUpdatedReads>0,"Explicit user update must still refresh");
  if(!process.env.QA_BASELINE)assert.equal(duplicateReads,0);
  marker=3;await event("SIGNED_IN",{...session,access_token:session.access_token+"-changed"});
  const changedTokenReads=reads.filter(r=>r.marker===3).length;
  assert(changedTokenReads>0,"New session token must still refresh");
  marker=4;
  return {duplicateReads,userUpdatedReads,changedTokenReads,broadcasts:4};
 });
 await test("Obsolete global search aborts immediately, keeps debounce and latest result",async()=>{
  await page.getByRole("button",{name:"Buscar en todo"}).click();
  const field=page.getByRole("textbox",{name:"Buscar en Nuestro Espacio"});
  await field.fill("viejo QA");
  await page.waitForFunction(()=>window.__qaPerfEvents.filter(x=>x.e==="start"&&x.term.includes("viejo")).length===24);
  await field.fill("nuevo QA");
  await page.getByRole("button",{name:/Resultado nuevo QA/}).waitFor();
  const e=await page.evaluate(()=>window.__qaPerfEvents);
  const changed=e.find(x=>x.e==="input"&&x.value==="nuevo QA").t;
  const aborts=e.filter(x=>x.e==="abort"&&x.term.includes("viejo"));
  const newStarts=e.filter(x=>x.e==="start"&&x.term.includes("nuevo"));
  assert.equal(aborts.length,24);assert.equal(newStarts.length,24);
  assert.equal(await page.getByRole("button",{name:/Resultado viejo QA/}).count(),0);
  const maxAbortMs=Math.max(...aborts.map(a=>a.t-changed)), firstNewStartMs=Math.min(...newStarts.map(a=>a.t-changed));
  if(!process.env.QA_BASELINE)assert(maxAbortMs<150,"Obsolete requests remained active until debounce");
  assert(firstNewStartMs>=190,"Debounce bypassed");
  return {obsoleteAborted:aborts.length,maxAbortMs,firstNewStartMs};
 });
 await test("Closing search cancels pending work and mode sections stays local",async()=>{
  const field=page.getByRole("textbox",{name:"Buscar en Nuestro Espacio"});
  await field.fill("cerrar QA");
  await page.waitForFunction(()=>window.__qaPerfEvents.filter(x=>x.e==="start"&&x.term.includes("cerrar")).length===24);
  await page.keyboard.press("Escape");
  await field.waitFor({state:"hidden"});
  await page.waitForTimeout(300);
  const aborts=await page.evaluate(()=>window.__qaPerfEvents.filter(x=>x.e==="abort"&&x.term.includes("cerrar")).length);
  if(!process.env.QA_BASELINE)assert.equal(aborts,24);
  await page.getByRole("button",{name:"Buscar en todo"}).click();
  await page.getByRole("button",{name:"Secciones",exact:true}).click();await field.fill("notas");
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(()=>window.__qaPerfEvents.filter(x=>x.e==="start"&&x.term.includes("notas")).length),0);
  assert(await page.getByRole("button",{name:/Notas/i}).first().isVisible());
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  return {closeAborted:aborts};
 });
 if(!process.env.QA_BASELINE)await test("Private search hides content during membership revalidation and after unlink or error",async()=>{
  // The previous case left the dialog open in local sections.
  await page.getByRole("button",{name:"Todo",exact:true}).click();
  const field=page.getByRole("textbox",{name:"Buscar en Nuestro Espacio"});
  await field.fill("nuevo QA");
  await page.getByRole("button",{name:/Resultado nuevo QA/}).waitFor();
  const key=await page.evaluate(()=>Object.keys(localStorage).find(k=>k.endsWith("-auth-token")));
  const revalidate=()=>page.evaluate(({key,session})=>{
    const c=new BroadcastChannel(key);c.postMessage({event:"USER_UPDATED",session});c.close();
  },{key,session});
  membershipPhase="hold";
  await revalidate();
  try {
    await page.getByText("Comprobando tu espacio privado…").waitFor();
    assert.equal(await page.getByRole("button",{name:/Resultado nuevo QA/}).count(),0);
    assert(pendingMembership.length>0,"Controlled membership read must still be pending");
  } finally {releaseMembership("solo");}
  await page.getByRole("button",{name:/Resultado propio QA/}).waitFor();
  assert.equal(await page.getByRole("button",{name:/Resultado nuevo QA/}).count(),0);
  membershipPhase="error";await revalidate();
  await page.getByText("No pudimos comprobar tu espacio compartido.").waitFor();
  assert.equal(await page.getByRole("button",{name:/Resultado propio QA/}).count(),0);
  await page.getByRole("button",{name:"Secciones",exact:true}).click();
  await field.fill("notas");
  assert(await page.getByRole("button",{name:/Notas/i}).first().isVisible());
  return {oldPartnerHiddenDuringPending:true,soloResultAfterRevalidation:true,errorHidesContent:true,sectionsAvailable:true};
 });
 }finally{releaseMembership("solo");await browser.close();}
 fs.writeFileSync(path.join(out,"performance-results.json"),JSON.stringify({results,errors,blocked,reads:reads.length,writes,failures},null,2));
 if(results.some(x=>!x.pass)||errors.length||blocked.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exit(1);});
