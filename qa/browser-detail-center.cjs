/* Detail Center: exact app entry on synthetic loopback; no personal rows or writes. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const out = process.env.QA_OUTPUT_DIR || "/tmp/qa-centro-detalles";
const app = process.env.QA_APP_URL || "http://127.0.0.1:18764";
const backend = process.env.QA_BACKEND_URL || "http://127.0.0.1:18765";
const ids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
const today = new Date();
const date = (offset) => {
  const d = new Date(today);
  d.setDate(d.getDate() + offset);
  return (
    d.getFullYear() +
    "-" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getDate()).padStart(2, "0")
  );
};
const results = [],
  errors = [],
  writes = [],
  blocked = [];
const fixtures = {
  events: [
    {
      id: "event-a",
      user_id: ids[0],
      title: "Cita sintética",
      date: date(1),
      time: "12:30:00",
      location: "Parque ficticio",
      category: "cita",
      created_at: today.toISOString(),
    },
  ],
  couple_tasks: [
    {
      id: "task-a",
      user_id: ids[0],
      title: "Pendiente vencido",
      category: "casa",
      assigned_to: ids[0],
      due_date: date(-2),
      is_done: false,
    },
    {
      id: "task-b",
      user_id: ids[1],
      title: "Pendiente próximo",
      category: "compras",
      assigned_to: ids[1],
      due_date: date(1),
      is_done: false,
    },
  ],
  notifications: [
    {
      id: "notice-a",
      user_id: ids[0],
      title: "Actividad sintética",
      message: "Texto de prueba",
      link: "/mensajes",
      created_at: today.toISOString(),
      type: "message",
      is_read: true,
    },
  ],
};
const profiles = ids.map((id, i) => ({
  id,
  name: "QA Persona " + (i + 1),
  email: "qa" + i + "@example.invalid",
  avatar_url: null,
  anniversary_date: "2024-02-14",
  location: null,
  latitude: null,
  longitude: null,
  location_shares_until: null,
  location_updated_at: null,
  created_at: "2024-01-01T00:00:00Z",
}));
function userData(i) {
  const user = {
    id: ids[i],
    email: profiles[i].email,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: { provider: "email" },
    user_metadata: { name: profiles[i].name },
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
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
  return {
    user,
    session: {
      access_token: jwt,
      refresh_token: "synthetic-refresh",
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user,
    },
  };
}
async function createContext(browser, i, saved, options = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    serviceWorkers: "block",
    permissions: [],
    ...options,
  });
  const { user, session } = userData(i);
  const reads = [];
  if (saved)
    await ctx.addInitScript(({ key, value }) => {
      localStorage.setItem(key, value);
    }, saved);
  await ctx.route("**/*", async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if (u.origin === app) {
      if (req.method() !== "GET" && req.method() !== "HEAD") {
        writes.push("app " + req.method() + " " + u.pathname);
        return route.fulfill({ json: {} });
      }
      return route.continue();
    }
    if (u.origin !== backend) {
      blocked.push(u.origin);
      return route.abort();
    }
    const headers = {
      "access-control-allow-origin": app,
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "access-control-expose-headers": "content-range",
      "content-range": "0-0/0",
    };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (u.pathname === "/auth/v1/token") return route.fulfill({ json: session, headers });
    if (u.pathname === "/auth/v1/user") return route.fulfill({ json: user, headers });
    if (u.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers });
    if (u.pathname.includes("/rpc/")) { writes.push(req.method()+" "+u.pathname); return route.fulfill({json:null,headers}); }
    const tab = u.pathname.split("/").pop();
    if (req.method() === "HEAD") return route.fulfill({ status: 200, headers, body: "" });
    if (req.method() !== "GET") {
      writes.push(req.method() + " " + u.pathname);
      return route.fulfill({ json: [], headers });
    }
    let from="";try{from=new URL(req.frame().url()).pathname;}catch{}
    reads.push({tab,from,path:u.pathname,query:u.search});
    let data = fixtures[tab] ?? [];
    if (tab === "profiles")
      data = u.searchParams.has("id")
        ? profiles.filter((p) => u.searchParams.get("id").includes(p.id))
        : profiles;
    if (tab === "couple_members")
      data = ids.map((id, i) => ({ id: i === 0 ? "44444444-4444-4444-8444-444444444441" : "44444444-4444-4444-8444-444444444442", couple_id: "33333333-3333-4333-8333-333333333333", user_id: id }));
    if (tab === "couples") data = [{ id: "33333333-3333-4333-8333-333333333333", code: "synthetic", created_by: ids[0] }];
    if (tab === "notifications") data = data.filter((x) => x.user_id === user.id);
    const single = (req.headers().accept || "").includes("vnd.pgrst.object");
    return route.fulfill({ json: single ? (data[0] ?? null) : data, headers });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12_000);
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 300)));
  return { ctx, page, reads, user };
}
async function login(page, user) {
  await page.goto(app + "/auth");
  await page.locator("#li-email").fill(user.email);
  await page.locator("#li-pass").fill("Synthetic1234!");
  await page
    .locator("form")
    .filter({ has: page.locator("#li-email") })
    .locator("button[type=submit]")
    .click();
  await page.waitForURL("**/panel");
  await page.getByRole("button", { name: "Personalizar inicio" }).waitFor();
}
async function test(name, task) {
  try {
    await task();
    results.push({ name, pass: true });
  } catch (e) {
    results.push({ name, pass: false, error: String(e.stack || e).slice(0, 2000) });
  }
  console.log(JSON.stringify(results.at(-1)));
}

const routes=["/cartas","/cupones","/cumplidos","/sorpresas","/dedicatorias","/promesas"];
const detailTables=["love_letters","coupons","coupon_redemptions","compliments","surprises","dedications","promises"];
const visibleRoutes=async(page)=>page.locator(".detail-center-list a").evaluateAll(els=>els.map(x=>new URL(x.href).pathname));
const queryBox=page=>page.getByLabel("Buscar tipo de detalle",{exact:true});
const filter=async(page,name,expected)=>{
  const b=page.getByRole("button",{name,exact:true});await b.click();assert.equal(await b.getAttribute("aria-pressed"),"true");
  assert.deepEqual(await visibleRoutes(page),expected);
};
async function bounds(page,spec) {
  const value=await page.locator(".detail-center").evaluate(el=>{
    const r=el.getBoundingClientRect(),controls=[...el.querySelectorAll("button,input,a")].map(x=>{const b=x.getBoundingClientRect();return {text:x.textContent.trim().slice(0,25)||x.getAttribute("aria-label")||x.tagName,x:b.x,right:b.right,h:b.height,w:b.width};});
    return {x:r.x,right:r.right,width:innerWidth,doc:document.documentElement.scrollWidth,dpr:devicePixelRatio,controls};
  });
  assert(value.dpr===spec.dpr&&value.doc<=spec.width+1&&value.x>=-1&&value.right<=spec.width+1,JSON.stringify(value));
  assert(value.controls.every(x=>x.x>=value.x-1&&x.right<=value.right+1&&x.h>=43&&x.w>0),JSON.stringify(value));
  return value;
}
(async()=>{
  assert(new URL(app).hostname==="127.0.0.1"&&new URL(backend).hostname==="127.0.0.1");
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,args:["--mute-audio","--disable-background-networking","--disable-features=MediaRouter"]});
  try{
    for(const spec of [{width:390,height:844,dpr:3,text:100,night:false},{width:280,height:640,dpr:4,text:200,night:true},{width:1366,height:900,dpr:1,text:100,night:true}]){
      const {ctx,page,reads,user}=await createContext(browser,0,null,{viewport:{width:spec.width,height:spec.height},deviceScaleFactor:spec.dpr,hasTouch:spec.width<500});
      try{
        await login(page,user);
        if(spec.night){await page.goto(app+"/ajustes");await page.getByRole("group",{name:"Tema de color"}).getByRole("button",{name:"Noche",exact:true}).click();await page.getByRole("button",{name:"Aplicar",exact:true}).click();await page.waitForFunction(()=>document.documentElement.dataset.neScheme==="dark");}
        const visit=async()=>{
          await page.goto(app+"/nosotros");await page.locator(".detail-center").waitFor();
          if(spec.text===200)await page.addStyleTag({content:"html{font-size:200%!important}"});
        };
        await test(spec.width+" default all six links and no detail content query",async()=>{
          await visit();
          assert.equal(await page.getByRole("heading",{name:"Detalles de amor",exact:true}).count(),1);
          assert.deepEqual(await visibleRoutes(page),routes);
          assert.equal(await page.locator(".detail-center-link[data-recommended=true]").count(),0);
          assert.equal(await page.locator(".detail-center-scheduled").getAttribute("href"),"/notas");
          await bounds(page,spec);
          assert.equal(reads.filter(x=>x.from==="/nosotros"&&detailTables.includes(x.tab)).length,0);
          await page.locator(".detail-center").scrollIntoViewIfNeeded();
          await page.screenshot({path:path.join(out,spec.width+"-"+spec.text+"-detail-default.png")});
        });
        await test(spec.width+" four intent filters and recommendations",async()=>{
          await visit();
          for(const [label,expected,best] of [
            ["Expresar cariño",["/cartas","/cumplidos","/dedicatorias"],"/cartas"],
            ["Regalar una experiencia",["/cupones","/sorpresas"],"/cupones"],
            ["Recordar un compromiso",["/promesas"],"/promesas"],
            ["Preparar una sorpresa",["/sorpresas"],"/sorpresas"],
          ]){
            await filter(page,label,expected);
            assert.equal(await page.locator(".detail-center-link[data-recommended=true]").getAttribute("href"),best);
            await bounds(page,spec);
          }
          await filter(page,"Todos",routes);
          await filter(page,"Expresar cariño",["/cartas","/cumplidos","/dedicatorias"]);
          await page.locator(".detail-center-intent-heading").scrollIntoViewIfNeeded();
          await page.screenshot({path:path.join(out,spec.width+"-"+spec.text+"-intent.png")});
        });
        await test(spec.width+" accent-aware local search, intersection, clear focus, empty reset and privacy",async()=>{
          await visit();
          await queryBox(page).fill("CUPÓN canjear");assert.deepEqual(await visibleRoutes(page),["/cupones"]);
          await filter(page,"Expresar cariño",[]);
          await page.getByRole("button",{name:"Ver los seis detalles",exact:true}).click();assert.deepEqual(await visibleRoutes(page),routes);
          assert(await queryBox(page).evaluate(el=>document.activeElement===el));
          const sentinel="qa-private-search-not-persisted";
          await queryBox(page).fill(sentinel);
          await page.getByRole("heading",{name:"No encontramos un tipo de detalle",exact:true}).waitFor();
          assert.equal(new URL(page.url()).search,"");
          assert.equal(reads.filter(x=>x.query.includes(sentinel)||x.path.includes(sentinel)).length,0);
          assert(await page.evaluate(s=>!JSON.stringify({...localStorage,...sessionStorage}).includes(s),sentinel));
          await page.getByRole("button",{name:"Limpiar búsqueda"}).click();
          assert(await queryBox(page).evaluate(el=>document.activeElement===el));
          assert.deepEqual(await visibleRoutes(page),routes);
          await bounds(page,spec);
          assert.equal(reads.filter(x=>x.from==="/nosotros"&&detailTables.includes(x.tab)).length,0);
        });
        if(spec.width===1366){
          for(const route of routes)await test("existing route "+route+" activation and browser Back",async()=>{
            await visit();
            const link=page.locator('.detail-center-link[href="'+route+'"]');
            await link.focus();await page.keyboard.press("Enter");
            await page.waitForURL(u=>u.pathname===route);
            await page.locator("main[data-screen]").waitFor();
            await page.goBack();await page.waitForURL(u=>u.pathname==="/nosotros");await page.locator(".detail-center").waitFor();
            assert.deepEqual(await visibleRoutes(page),routes);
          });
          await test("optional note guidance opens actual Notes; no scheduling action",async()=>{
            await visit();await page.locator(".detail-center-scheduled").click();
            await page.waitForURL(u=>u.pathname==="/notas");await page.getByRole("button",{name:"Para una fecha",exact:true}).waitFor();
          });
          await test("forced colors and reduced motion preserve filter and bounds",async()=>{
            await page.emulateMedia({forcedColors:"active",reducedMotion:"reduce"});
            await visit();await filter(page,"Preparar una sorpresa",["/sorpresas"]);await bounds(page,spec);
            await page.locator(".detail-center").scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,"forced-detail.png")});
          });
        }
      }finally{await ctx.close();}
    }
  }finally{
    await browser.close();
    fs.writeFileSync(path.join(out,"detail-results.json"),JSON.stringify({results,errors,writes,blocked},null,2));
  }
  console.log("SUMMARY",results.filter(x=>x.pass).length,results.filter(x=>!x.pass).length,"errors",errors.length,"writes",writes.length,"blocked",blocked.length);
  if(results.some(x=>!x.pass)||errors.length||writes.length||blocked.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exit(1);});
