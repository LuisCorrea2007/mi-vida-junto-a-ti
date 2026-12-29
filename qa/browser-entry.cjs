const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const fs=require("node:fs"),path=require("node:path");
const app=process.env.QA_APP_URL||"http://127.0.0.1:18764",backend=process.env.QA_BACKEND_URL||"http://127.0.0.1:18765",out=process.env.QA_OUTPUT_DIR||__dirname;
fs.mkdirSync(out,{recursive:true});
const user={id:"11111111-1111-4111-8111-111111111111",email:"qa-a@example.invalid",aud:"authenticated",role:"authenticated",app_metadata:{provider:"email"},user_metadata:{name:"Persona QA A"},created_at:"2026-01-01T00:00:00Z",updated_at:"2026-01-01T00:00:00Z"};
const partner="22222222-2222-4222-8222-222222222222",couple="33333333-3333-4333-8333-333333333333";
const jwt=[{alg:"HS256",typ:"JWT"},{sub:user.id,aud:"authenticated",role:"authenticated",exp:Math.floor(Date.now()/1000)+3600}].map(x=>Buffer.from(JSON.stringify(x)).toString("base64url")).join(".")+".synthetic";
const session={access_token:jwt,refresh_token:"synthetic-refresh",token_type:"bearer",expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
const requests=[],results=[],errors=[],blocked=[];
const assert=(condition,description)=>{if(!condition)throw Error(description)};
(async()=>{
const b=await chromium.launch({executablePath:process.env.CHROME_PATH||"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,args:["--mute-audio","--disable-background-networking"]});
async function context(){
 const ctx=await b.newContext({viewport:{width:1366,height:900},serviceWorkers:"block",permissions:[]});
 await ctx.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin===app){ if(u.pathname==="/~oauth/initiate"){requests.push({method:req.method(),path:u.pathname,provider:u.searchParams.get("provider"),redirect:u.searchParams.get("redirect_uri"),hasState:!!u.searchParams.get("state")});return route.fulfill({status:200,contentType:"text/html",body:"<h1>Broker Google simulado</h1>"})} if(req.method()!=="GET"&&req.method()!=="HEAD"){blocked.push("app non-GET "+u.pathname);return route.fulfill({status:200,json:{}})}return route.continue();}
  if(u.origin!==backend){blocked.push(u.hostname);return route.abort();}
  const h={"access-control-allow-origin":app,"access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,PUT,PATCH,DELETE,OPTIONS","access-control-expose-headers":"content-range","content-range":"0-0/0"};
  if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:h});
  let payload;try{payload=req.postDataJSON()}catch{}
  requests.push({method:req.method(),path:u.pathname,payload:payload?{email:payload.email,hasPassword:typeof payload.password==="string",correctNewPassword:payload.password==="SyntheticNew123!",provider:payload.provider}:undefined,query:u.pathname==="/auth/v1/recover"?u.search:undefined});
  if(u.pathname==="/auth/v1/token"){
   if(payload?.password==="Incorrect123!")return route.fulfill({status:400,headers:h,json:{error:"invalid_grant",error_description:"Invalid login credentials"}});
   return route.fulfill({status:200,headers:h,json:session});
  }
  if(u.pathname==="/auth/v1/signup")return route.fulfill({status:200,headers:h,json:{...user,email:payload?.email||user.email,identities:[]}});
  if(u.pathname==="/auth/v1/recover")return route.fulfill({status:200,headers:h,json:{}});
  if(u.pathname==="/auth/v1/user")return route.fulfill({status:200,headers:h,json:user});
  if(u.pathname==="/auth/v1/logout")return route.fulfill({status:204,headers:h});
  let data=[];const table=u.pathname.split("/").pop();
  if(table==="profiles")data=[{id:user.id,name:"Persona QA A",email:user.email,avatar_url:null,anniversary_date:"2024-02-14"},{id:partner,name:"Persona QA B",avatar_url:null,anniversary_date:"2024-02-14"}];
  if(table==="couple_members")data=[{id:"44444444-4444-4444-8444-444444444441",couple_id:couple,user_id:user.id},{id:"44444444-4444-4444-8444-444444444442",couple_id:couple,user_id:partner}];
  if(table==="couples")data=[{id:couple,code:"synthetic",created_by:user.id}];
  if(req.method()==="HEAD")return route.fulfill({status:200,headers:h,body:""});
  const single=(req.headers().accept||"").includes("vnd.pgrst.object");
  return route.fulfill({status:200,headers:h,json:single?data[0]||null:data});
 });
 const page=await ctx.newPage();const cdp=await ctx.newCDPSession(page);await cdp.send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-transparency",value:"no-preference"}]});page.on("pageerror",e=>errors.push(e.message.slice(0,250)));return {ctx,page};
}
async function test(name,fn){try{await fn();results.push({name,success:true})}catch(e){results.push({name,success:false,error:e.message.slice(0,350)})}console.log(JSON.stringify(results.at(-1)))}
const {ctx,page}=await context();
try{
for(const [w,h] of [[320,640],[390,844],[768,1024],[1024,768],[1366,900],[1920,1080]]){
 await test("Landing "+w,async()=>{
 await page.setViewportSize({width:w,height:h});await page.goto(app+"/");await page.locator(".entry-hero h1").waitFor();
 assert(await page.getByRole("link",{name:"Crear nuestro espacio"}).isVisible(),"CTA ausente");
 const visual=await page.getByRole("link",{name:"Crear nuestro espacio"}).evaluate(link=>{
   const body=getComputedStyle(document.body),style=getComputedStyle(link),badge=document.getElementById("lovable-badge");
   return{margin:body.margin,font:body.fontFamily,decoration:style.textDecorationLine,badgeVisible:!!badge&&getComputedStyle(badge).display!=="none"&&badge.getBoundingClientRect().width>0};
 });
 assert(visual.margin==="0px"&&visual.font.includes("Figtree")&&visual.decoration==="none"&&!visual.badgeVisible,"Landing CSS visual reset/CTA/badge regression "+JSON.stringify(visual));
 assert(await page.locator("[data-ne-brand=lazo]").first().evaluate(e=>e.complete&&e.naturalWidth>0),"logo no carga");
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"overflow landing");
 await page.waitForTimeout(650);await page.screenshot({path:path.join(out,"landing-"+w+".png"),fullPage:true});
 await page.getByRole("link",{name:"Crear nuestro espacio"}).click();await page.waitForURL("**/auth?mode=signup");await page.locator("#su-email").waitFor();
 assert(await page.getByRole("tab",{name:"Crear cuenta"}).getAttribute("aria-selected")==="true","registro no seleccionado");
 await page.getByRole("tab",{name:"Entrar",exact:true}).click();await page.locator("#li-email").waitFor();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"overflow acceso");
 await page.waitForTimeout(650);await page.screenshot({path:path.join(out,"login-"+w+".png"),fullPage:true});
 });
}
await test("Mostrar y ocultar contraseña sin cambiar contenido",async()=>{await page.locator("#li-pass").fill("Synthetic1234!");await page.getByRole("button",{name:"Mostrar contraseña"}).click();assert(await page.locator("#li-pass").getAttribute("type")==="text","no visible");await page.getByRole("button",{name:"Ocultar contraseña"}).click();assert(await page.locator("#li-pass").getAttribute("type")==="password","no oculta");assert(await page.locator("#li-pass").inputValue()==="Synthetic1234!","contenido alterado")});
await test("Solicitud de recuperación sintética sin revelar existencia de usuario",async()=>{await page.getByRole("button",{name:"Olvidé mi contraseña"}).click();await page.locator("#reset-email").fill(user.email);await page.getByRole("button",{name:"Enviar enlace"}).click();await page.getByText("Si la cuenta existe", {exact:false}).waitFor();assert(requests.some(r=>r.path==="/auth/v1/recover"&&r.payload?.email===user.email),"sin petición recover")});
await test("Registro que necesita confirmación no entra al área privada",async()=>{await page.goto(app+"/auth?mode=signup");await page.locator("#su-name").fill("Persona ficticia");await page.locator("#su-email").fill("qa-new@example.invalid");await page.locator("#su-pass").fill("Synthetic1234!");let visited=false;const listener=f=>{if(new URL(f.url()).pathname==="/panel")visited=true};page.on("framenavigated",listener);await page.locator("form").filter({has:page.locator("#su-email")}).getByRole("button",{name:"Crear cuenta"}).click();await page.getByText(/revisa tu bandeja/i).waitFor();await page.waitForTimeout(350);page.off("framenavigated",listener);assert(!visited&&new URL(page.url()).pathname==="/auth"&&await page.locator("#li-email").isVisible(),"registro pendiente navegó o no volvió a login");});
await test("Login incorrecto permite reintentar, login correcto y nuevo logo interior",async()=>{await page.goto(app+"/auth?mode=login");await page.locator("#li-email").fill(user.email);await page.locator("#li-pass").fill("Incorrect123!");await page.locator("form").filter({has:page.locator("#li-email")}).getByRole("button",{name:"Entrar"}).click();await page.getByText("No pudimos entrar: revisa el correo y la contraseña").waitFor();await page.locator("#li-pass").fill("Synthetic1234!");await page.getByRole("checkbox",{name:/Recordar mi nombre y correo/}).check();await page.locator("form").filter({has:page.locator("#li-email")}).getByRole("button",{name:"Entrar"}).click();await page.waitForURL("**/panel");await page.locator("main[data-screen=panel]").waitFor();assert(await page.locator("header [data-ne-brand=lazo]").evaluate(e=>e.complete&&e.naturalWidth>0),"logo interior no carga");});
await test("Cierre de sesión, cuenta recordada y eliminación sin contraseña guardada",async()=>{await page.goto(app+"/ajustes");await page.getByRole("button",{name:"Cerrar sesión"}).click();await page.waitForURL("**/auth");await page.getByText("Cuentas recordadas en este dispositivo").waitFor();const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem("ne-saved-accounts")));assert(saved.length===1&&!JSON.stringify(saved).includes("Synthetic1234!"),"secreto recordado");await page.getByRole("button",{name:/Persona QA A/}).click();await page.locator("#pk-pass").waitFor();await page.getByRole("button",{name:"Elegir otra cuenta"}).click();await page.getByRole("button",{name:"Olvidar cuenta"}).click();await page.locator("#li-email").waitFor();assert(await page.evaluate(()=>JSON.parse(localStorage.getItem("ne-saved-accounts")).length===0),"no se olvidó");});
await test("Enlace de recuperación sintético: verifica sesión, pide nueva clave y solo actualiza al confirmar",async()=>{const {ctx:c,page:p}=await context();try{
 await p.goto(app+"/auth#access_token="+jwt+"&refresh_token=synthetic-refresh&expires_in=3600&token_type=bearer&type=recovery");
 await p.locator("#re-new").waitFor({timeout:12000});await p.locator("#re-new").fill("SyntheticNew123!");await p.locator("#re-confirm").fill("SyntheticWrong123!",{timeout:10000});
 await p.getByRole("button",{name:"Actualizar contraseña"}).click();await p.getByText("Las contraseñas deben coincidir", {exact:false}).waitFor();
 assert(!requests.some(r=>r.method==="PUT"&&r.path==="/auth/v1/user"),"actualiza clave sin coincidencia");
 await p.locator("#re-confirm").fill("SyntheticNew123!");await p.getByRole("button",{name:"Actualizar contraseña"}).click();await p.waitForURL("**/panel");
 assert(requests.some(r=>r.method==="PUT"&&r.path==="/auth/v1/user"&&r.payload?.correctNewPassword),"no actualiza tras confirmación");
 }finally{await c.close()}});
await test("Sin sesión y sin token nunca muestra formulario de cambio de contraseña",async()=>{const {ctx:c,page:p}=await context();try{await p.goto(app+"/auth#type=recovery");await p.getByText("Esperando la verificación", {exact:false}).waitFor();assert(await p.locator("#re-new").count()===0,"formulario sin prueba de recuperación");}finally{await c.close()}});
await test("Google inicia broker con origen correcto y state (sin iniciar sesión real)",async()=>{const {ctx:c,page:p}=await context();try{await p.goto(app+"/auth");await p.getByRole("button",{name:"Continuar con Google"}).click();await p.getByRole("heading",{name:"Broker Google simulado"}).waitFor();assert(requests.some(r=>r.path==="/~oauth/initiate"&&r.provider==="google"&&r.redirect===app&&r.hasState),"OAuth no inicia correctamente")}finally{await c.close()}});
await test("Rutas privadas bloqueadas sin sesión",async()=>{await page.goto(app+"/recuerdos");await page.waitForURL("**/auth")});
}finally{await b.close()}
fs.writeFileSync(path.join(out,"entry-results.json"),JSON.stringify({results,errors,requests,blocked:[...new Set(blocked)]},null,2));console.log("SUMMARY",results.filter(x=>x.success).length,results.filter(x=>!x.success).length,"pageerrors",errors.length,"mockAuthRequests",requests.filter(r=>r.path.startsWith("/auth")).length);if(results.some(x=>!x.success)||errors.length)process.exit(1);
})().catch(e=>{console.error(e);process.exit(1)});
