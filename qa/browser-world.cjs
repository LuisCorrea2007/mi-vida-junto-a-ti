const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("fs");
const path = require("path");
const out = process.env.QA_OUTPUT_DIR || __dirname;
fs.mkdirSync(out, { recursive: true });
const app = process.env.QA_APP_URL || "http://127.0.0.1:18774";
const mockOrigin = process.env.QA_BACKEND_ORIGIN || "http://127.0.0.1:18775";
const user = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "qa-a@example.invalid",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "email" },
  user_metadata: { name: "Persona QA A" },
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};
const partner = "22222222-2222-4222-8222-222222222222",
  couple = "33333333-3333-4333-8333-333333333333";
const jwt =
  [
    { alg: "HS256", typ: "JWT" },
    {
      sub: user.id,
      aud: "authenticated",
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
    },
  ]
    .map((x) => Buffer.from(JSON.stringify(x)).toString("base64url"))
    .join(".") + ".synthetic";
const session = {
  access_token: jwt,
  refresh_token: "synthetic-refresh",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user,
};
const profiles = [
  {
    id: user.id,
    name: "Persona QA A",
    email: user.email,
    avatar_url: null,
    anniversary_date: "2024-02-14",
    location: null,
    latitude: null,
    longitude: null,
    location_shares_until: null,
    location_updated_at: null,
  },
  {
    id: partner,
    name: "Persona QA B",
    email: "qa-b@example.invalid",
    avatar_url: null,
    anniversary_date: "2024-02-14",
    location: null,
    latitude: null,
    longitude: null,
    location_shares_until: null,
    location_updated_at: null,
  },
];
const reqs = [],
  writes = [],
  errors = [],
  blocked = [],
  results = [],
  records = new Map();
const appState={version:2,name:"Nuestro rincón de primavera",garden:{
  "3,3":"tree","7,3":"tree","23,3":"tree","4,11":"tree","24,12":"tree",
  "6,14":"rosebush","7,14":"flowers","9,14":"flowers","8,6":"flowers","9,7":"rosebush","18,7":"rosebush","18,8":"flowers","19,6":"sunflower","20,7":"flowers",
  "3,16":"flowers","5,16":"rosebush","6,17":"flowers","17,16":"rosebush","18,18":"flowers","20,12":"flowers","8,9":"bench","18,14":"lamp","7,7":"lamp","9,18":"plant","18,11":"plant","16,13":"plant","8,17":"cat","17,17":"heart","10,15":"flowers"
},home:{"8,7":"sofa","15,6":"bed","10,12":"rug","18,10":"bookshelf","20,16":"plant","6,13":"fireplace","14,10":"table","19,13":"chair","9,17":"plant","6,6":"plant"}};
let worldRow={couple_id:couple,updated_at:"2026-12-27T20:00:00.000Z",world:structuredClone(appState)};
let version=0;
let holdSave=false,saveArrived=false,releaseSave;
let presenceWrites=0,presenceReads=0,failPresence=false; const appAssets=[];
const versionString=()=>new Date(Date.UTC(2026,11,27,20,1,version++)).toISOString();

(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--mute-audio", "--disable-background-networking", "--disable-features=MediaRouter"],
  });
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    serviceWorkers: "block",
    permissions: [],
  });
  await ctx.routeWebSocket("**/*", ws => ws.close());
  await ctx.route("**/*", async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if (u.origin === app) {
      appAssets.push(u.pathname);
      if (req.method() !== "GET" && req.method() !== "HEAD") {
        blocked.push("local non-GET " + u.pathname);
        return route.fulfill({ status: 200, json: { sent: 0 } });
      }
      return route.continue();
    }
    if (u.origin !== mockOrigin) {
      blocked.push(u.hostname);
      return route.abort();
    }
    reqs.push(req.method() + " " + u.pathname);
    const headers = {
      "access-control-allow-origin": app,
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "access-control-expose-headers": "content-range",
      "content-range": "0-0/0",
    };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (u.pathname === "/auth/v1/token")
      return route.fulfill({ status: 200, headers, json: session });
    if (u.pathname === "/auth/v1/user") return route.fulfill({ status: 200, headers, json: user });
    if (u.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers });
    if (u.pathname.includes("/storage/v1/object/sign/") && req.method() === "POST")
      return route.fulfill({
        status: 200,
        headers,
        json: { signedURL: "/object/sign/media/qa-image.jpg?token=synthetic" },
      });
    if (u.pathname.includes("/storage/v1/object/sign/") && req.method() === "GET")
      return route.fulfill({
        status: 200,
        headers: { ...headers, "content-type": "image/jpeg" },
        body: fs.readFileSync(path.join(__dirname, "../src/assets/arcade-room.jpg")),
      });
    if (u.pathname.includes("/rpc/")) return route.fulfill({ status: 200, headers, json: null });
    const tab = u.pathname.split("/").pop();
    let data = records.get(tab) || [];
    if (tab === "profiles")
      data = u.searchParams.has("id")
        ? profiles.filter((p) => u.searchParams.get("id").includes(p.id))
        : profiles;
    if (tab === "couple_members")
      data = [
        { couple_id: couple, user_id: user.id },
        { couple_id: couple, user_id: partner },
      ];
    if (tab === "couples") data = [{ id: couple, code: "synthetic", created_by: user.id }];
    if(tab==="couple_worlds"){
      if(req.method()==="PATCH"){
        writes.push("PATCH couple_worlds");saveArrived=true;
        const body=req.postDataJSON(),expected=u.searchParams.get("updated_at");
        if(holdSave)await new Promise(resolve=>{releaseSave=resolve;});
        if(expected!=="eq."+worldRow.updated_at)data=[];
        else {worldRow={...worldRow,world:structuredClone(body.world),updated_at:versionString()};data=[{updated_at:worldRow.updated_at}];}
      }else if(req.method()==="GET")data=[structuredClone(worldRow)];
      else throw Error("Unexpected world mutation: "+req.method());
    }else if(tab==="couple_world_players"){
      if(req.method()==="POST"){presenceWrites++;writes.push("POST couple_world_players");data=[];}
      else {presenceReads++;data=[];}
      if(failPresence)return route.fulfill({status:404,headers,json:{code:"PGRST205",message:"synthetic unavailable"}});
    }
    if (req.method() === "HEAD") return route.fulfill({ status: 200, headers, body: "" });
    const single = (req.headers().accept || "").includes("vnd.pgrst.object");
    return route.fulfill({ status: 200, headers, json: single ? data[0] || null : data });
  });
  await ctx.addInitScript(() => localStorage.setItem("ne-visual-appearance-v1", "glass"));
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) =>
    errors.push({ url: page.url().replace(app, ""), message: e.message.slice(0, 300) }),
  );
  async function test(name, fn) {
    try {
      await fn();
      results.push({ name, success: true });
    } catch (e) {
      results.push({ name, success: false, detail: e.message.slice(0, 350) });
      await page
        .screenshot({ path: path.join(out, "failure-" + results.length + ".png") })
        .catch(() => {});
    }
    console.log(JSON.stringify(results.at(-1)));
  }
  await test("Login sintético", async () => {
    await page.goto(app + "/auth");
    await page.locator("#li-email").fill(user.email);
    await page.locator("#li-pass").fill("Synthetic1234!");
    await page
      .locator("form")
      .filter({ has: page.locator("#li-email") })
      .locator("button[type=submit]")
      .click();
    await page.waitForURL("**/panel");
    if(appAssets.some(url=>url.includes("world-phaser-engine")))throw Error("Phaser loaded before opening world");
  });

  const map=page.locator(".pixel-viewport");
  const ready=async()=>{await page.locator('[data-engine="phaser-3.90"] canvas').waitFor({state:"visible",timeout:15000});};
  const readLocal=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)), "ne-world-"+couple);
  const dirty=()=>page.evaluate(key=>localStorage.getItem(key), "ne-world-"+couple+":dirty");
  const stateText=()=>page.locator(".pixel-status-bar").innerText();
  const steps=async()=>Number((await page.getByTestId("world-steps").innerText()).match(/\d+/)[0]);
  const tile=async(x,y)=>{const b=await map.locator("canvas").boundingBox();if(!b)throw Error("Canvas bounding box missing");await page.mouse.click(b.x+b.width*(x+.5)/28,b.y+b.height*(y+.5)/20);};
  const check=async(fn,timeout=5000)=>{
    const t=Date.now();while(!await fn()){if(Date.now()-t>timeout)throw Error("Timed out waiting for state");await page.waitForTimeout(70);}
  };
  await test("Phaser 3.90: boot real del motor y un solo canvas",async()=>{
    await page.goto(app+"/mundo");await ready();
    await page.getByText("Conexión compartida disponible").waitFor();
    if(await map.locator("canvas").count()!==1)throw Error("Duplicate game canvas");
    if(!appAssets.some(url=>url.includes("world-phaser-engine")))throw Error("Missing isolated Phaser asset");
    const box=await map.boundingBox();const nav=await page.getByRole("navigation",{name:"Navegación principal"}).boundingBox().catch(()=>null);
    if(box&&nav&&box.x<nav.x+nav.width-2&&box.x+box.width>nav.x+2&&box.y<nav.y+nav.height-2&&box.y+box.height>nav.y+2)throw Error("Desktop map overlaps navigation");
    await page.screenshot({path:path.join(out,"world-desktop.png")});
  });
  await test("Movimiento sostenido de teclado, suelta y frena",async()=>{
    await map.focus();
    const before=await steps();
    await page.keyboard.down("ArrowRight");await page.waitForTimeout(505);await page.keyboard.up("ArrowRight");
    const after=await steps();if(after-before<2)throw Error("No sustained movement");
    await page.waitForTimeout(350);if(await steps()!==after)throw Error("Movement not stopped");
  });
  await test("Puerta activa una ruta hasta la casa y permite salir",async()=>{
    await page.getByRole("button",{name:"Entrar a casa",exact:true}).click();
    await page.getByRole("button",{name:"Volver al jardín",exact:true}).waitFor();
    await page.screenshot({path:path.join(out,"world-home.png")});
    await page.getByRole("button",{name:"Volver al jardín",exact:true}).click();
    await page.getByRole("button",{name:"Entrar a casa",exact:true}).waitFor();
  });
  await test("Editor coloca, retira, deshace y rehace sin perder otros objetos",async()=>{
    await page.getByRole("button",{name:"Decorar",exact:true}).click();
    await page.getByRole("button",{name:"Flores",exact:true}).click();
    await map.scrollIntoViewIfNeeded();await tile(2,2);
    await check(async()=>(await readLocal())?.garden["2,2"]==="flowers");
    await page.getByRole("button",{name:"Retirar",exact:true}).click();await map.scrollIntoViewIfNeeded();await tile(2,2);
    await check(async()=>!(await readLocal())?.garden["2,2"]);
    await page.getByRole("button",{name:"Deshacer",exact:true}).click();
    await check(async()=>(await readLocal())?.garden["2,2"]==="flowers");
    await page.getByRole("button",{name:"Rehacer",exact:true}).click();
    await check(async()=>!(await readLocal())?.garden["2,2"]);
    if((await readLocal()).garden["3,3"]!=="tree")throw Error("Unrelated decor lost");
    await page.screenshot({path:path.join(out,"world-editor.png")});
  });
  await test("ACK de guardado conserva una edición nueva en vuelo",async()=>{
    const input=page.getByLabel("Nombre de su mundo", {exact:true});
    await input.fill("Versión enviada QA");
    holdSave=true;saveArrived=false;
    await page.getByRole("button",{name:"Guardar cambios",exact:true}).click();
    await check(()=>saveArrived&&typeof releaseSave==="function");
    await input.fill("Edición posterior QA");
    holdSave=false;releaseSave();
    await check(async()=>await page.getByRole("button",{name:"Guardar cambios",exact:true}).isEnabled());
    if(worldRow.world.name!=="Versión enviada QA"||await dirty()!=="1"||(await readLocal()).name!=="Edición posterior QA")throw Error("Lost in-flight edit");
    await page.getByRole("button",{name:"Guardar cambios",exact:true}).click();
    await check(async()=>await dirty()==="0");
    if(worldRow.world.name!=="Edición posterior QA")throw Error("Second save missing");
  });
  await test("Conflicto bloquea guardado hasta combinar y preserva cambios remotos",async()=>{
    const input=page.getByLabel("Nombre de su mundo",{exact:true});
    await input.fill("Nombre local QA");
    worldRow={...worldRow,updated_at:versionString(),world:{...worldRow.world,garden:{...worldRow.world.garden,"2,3":"flowers"}}};
    await page.getByRole("button",{name:"Guardar cambios",exact:true}).click();
    await page.getByRole("button",{name:"Combinar cambios",exact:true}).waitFor({timeout:10000});
    if(!(await page.getByRole("button",{name:"Guardar cambios",exact:true}).isDisabled()))throw Error("Conflict save not blocked");
    await page.getByRole("button",{name:"Combinar cambios",exact:true}).click();
    await check(async()=>(await readLocal()).garden["2,3"]==="flowers");
    await page.getByRole("button",{name:"Guardar cambios",exact:true}).click();
    await check(async()=>await dirty()==="0");
    if(worldRow.world.name!=="Nombre local QA"||worldRow.world.garden["2,3"]!=="flowers")throw Error("Merge lost changes");
    await page.getByRole("button",{name:"Terminar decoración",exact:true}).click();
    await page.reload();await ready();await check(async()=>(await readLocal())?.garden["2,3"]==="flowers");
    if((await readLocal()).name!=="Nombre local QA")throw Error("Saved world not preserved after reload");
  });
  await test("Avatar y gestos actualizan apariencia y preferencias locales",async()=>{
    await page.getByRole("button",{name:"Personaje",exact:true}).click();
    await page.getByRole("button",{name:"Atuendo Menta",exact:true}).click();
    await page.getByRole("button",{name:"Largo",exact:true}).click();
    await page.getByRole("button",{name:/Enviar corazón/}).click();
    if(await page.getByRole("button",{name:"Atuendo Menta",exact:true}).getAttribute("aria-pressed")!=="true")throw Error("Style not selected");
    if(await page.evaluate(id=>localStorage.getItem("ne-world-hair-"+id),user.id)!=="long")throw Error("Style not persisted");
  });
  await test("390 px y 320 px sin overflow: zoom en ambos extremos",async()=>{
    for(const width of [390,320]){
      await page.setViewportSize({width,height:844});await page.waitForTimeout(150);
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("Document overflow @ "+width);
      await page.getByRole("button",{name:"Acercar mapa",exact:true}).click();
      const box=await map.boundingBox();const canvas=await map.locator("canvas").boundingBox();
      if(!box||!canvas||canvas.width>box.width+1||canvas.height>box.height+1)throw Error("Game overflows viewport");
      await page.screenshot({path:path.join(out,"world-mobile-"+width+".png")});
    }
    await page.getByRole("button",{name:"Alejar mapa",exact:true}).click();
  });
  await test("Controles táctiles mantienen y detienen movimiento",async()=>{
    const button=page.getByRole("button",{name:"Derecha",exact:true});await button.evaluate(el=>el.scrollIntoView({block:"center",inline:"nearest"}));await page.waitForTimeout(170);const box=await button.boundingBox();if(!box)throw Error("Missing control");
    if(!await button.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}))throw Error("D-pad center obscured by another control");
    const before=await steps();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.waitForTimeout(450);await page.mouse.up();const after=await steps();
    if(after<=before)throw Error("Touch control did not move");if(!page.url().endsWith("/mundo"))throw Error("Unexpected navigation");await page.waitForTimeout(350);if(await steps()!==after)throw Error("Touch control failed to stop");
  });
  await test("Pestaña oculta detiene lecturas/escrituras de presencia",async()=>{
    await page.waitForTimeout(200);
    await page.evaluate(()=>{Object.defineProperty(document,"visibilityState",{configurable:true,get:()=>"hidden"});document.dispatchEvent(new Event("visibilitychange"));});
    await page.waitForTimeout(120);const read=presenceReads,write=presenceWrites;
    await page.waitForTimeout(2100);
    if(presenceReads!==read||presenceWrites!==write)throw Error("Hidden poll");
    await page.evaluate(()=>{delete document.visibilityState;document.dispatchEvent(new Event("visibilitychange"));});
  });
  await test("Presencia con tabla no disponible: reintentos espaciados",async()=>{
    failPresence=true;const before=presenceReads;
    await check(()=>presenceReads>before,5000);const first=presenceReads;
    await page.waitForTimeout(2800);if(presenceReads!==first)throw Error("Presence read retried before backoff");failPresence=false;
  });
  await test("Pesca: fallo temprano y captura válida acumulan progreso una sola vez",async()=>{
    await page.setViewportSize({width:1366,height:900});
    const zoomOut=page.getByRole("button",{name:"Alejar mapa",exact:true});
    for(let i=0;i<3&&await zoomOut.isEnabled();i++)await zoomOut.click();
    await map.scrollIntoViewIfNeeded();await tile(19,14);
    const launch=page.getByRole("button",{name:"Lanzar caña",exact:true});
    await check(()=>launch.isEnabled(),10000);
    await launch.click();await page.getByRole("button",{name:/Esperando/}).click();await page.getByText("Se escapó, vuelve a intentarlo.",{exact:true}).waitFor();
    await launch.click();await page.getByRole("button",{name:/¡Picó! Recoger/}).click({timeout:5000});
    await page.getByText("¡Conseguiste un pez!",{exact:true}).waitFor();
    await check(async()=>await page.evaluate(id=>JSON.parse(localStorage.getItem("ne-world-progress-"+id)||"{}").caught,user.id)===1);
  });
  await test("Muestra RAF con render y movimiento (sin prometer FPS fijo)",async()=>{
    await page.setViewportSize({width:1366,height:900});await map.scrollIntoViewIfNeeded();await map.focus();
    const sample=page.evaluate(async()=>{const d=[];let last=performance.now();for(let i=0;i<60;i++)await new Promise(resolve=>requestAnimationFrame(t=>{d.push(t-last);last=t;resolve();}));const sorted=d.slice(1).sort((a,b)=>a-b);return {medianMs:sorted[Math.floor(sorted.length/2)],p95Ms:sorted[Math.floor(sorted.length*.95)],frames:sorted.length};});
    await page.keyboard.down("ArrowLeft");await page.waitForTimeout(570);await page.keyboard.up("ArrowLeft");const metrics=await sample;
    fs.writeFileSync(path.join(out,"world-frame-sample.json"),JSON.stringify(metrics,null,2));if(metrics.frames<55||!Number.isFinite(metrics.p95Ms))throw Error("No valid frame sample");
  });
  await test("Preferencia de movimiento reducido mantiene canvas y acción",async()=>{
    await page.emulateMedia({reducedMotion:"reduce"});await ready();const prev=await steps();await map.focus();await page.keyboard.press("ArrowDown");
    if(await steps()<prev)throw Error("Steps regressed");await page.screenshot({path:path.join(out,"world-reduced-motion.png")});
  });
  console.log(JSON.stringify({results,errors,requests:reqs.length,writes,blocked},null,2));
  fs.writeFileSync(path.join(out,"world-results.json"),JSON.stringify({results,errors,requests:reqs.length,writes,blocked},null,2));
  await browser.close();
  process.exitCode=results.some(r=>!r.success)||errors.length?1:0;
})().catch(e=>{console.error(e);process.exit(1)});
