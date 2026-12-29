/* Navegación Fluida: synthetic app entry, real keyboard/touch/viewport geometry. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { mockHistory, sampleMessages } = require("./aurora-chat/mock-history.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const app = process.env.QA_APP_URL || "http://127.0.0.1:18764";
const backend = process.env.QA_BACKEND_URL || "http://127.0.0.1:18765";
const output = process.env.QA_OUTPUT_DIR || "/tmp/qa-navegacion-fluida";
const ids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
const key = (i) => "ne-visual-appearance-v2:" + ids[i],
  legacy = "ne-visual-appearance-v1";
const users = ids.map((id, i) => ({
  id,
  email: "visual-qa-" + i + "@example.invalid",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "email" },
  user_metadata: { name: "Persona QA " + i },
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
}));
const sessions = users.map((user) => ({
  user,
  access_token:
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
      .join(".") + ".synthetic",
  refresh_token: "synthetic-" + user.id,
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
}));
const profiles = users.map((u) => ({
  id: u.id,
  name: u.user_metadata.name,
  email: u.email,
  avatar_url: null,
  anniversary_date: "2024-02-14",
  created_at: "2026-01-01T00:00:00Z",
  location: null,
  latitude: null,
  longitude: null,
  location_shares_until: null,
  location_updated_at: null,
}));
let who = 0;
const errors = [],
  writes = [],
  blocked = [],
  results = [],
  expiryCleanup = [];
async function login(page, i) {
  await page.goto(app + "/auth");
  await page.locator("#li-email").fill(users[i].email);
  await page.locator("#li-pass").fill("Synthetic1234!");
  await page
    .locator("form")
    .filter({ has: page.locator("#li-email") })
    .locator("button[type=submit]")
    .click();
  await page.waitForURL("**/panel");
  await page.locator("main[data-screen=panel]").waitFor();
  await page.waitForFunction(() => document.documentElement.dataset.neVisual === "1");
}

const menus = [
  ["/mensajes","Nosotros",["/mensajes","/conexion","/cuidarnos","/rituales","/cartas","/cupones","/cumplidos","/sorpresas","/dedicatorias","/promesas"]],
  ["/notas","Recuerdos",["/galeria","/videos","/diario","/notas","/capsulas","/canciones","/libro","/libros"]],
  ["/calendario","Planes",["/calendario","/lugares","/metas","/deseos","/tareas","/pelis","/recetas"]],
  ["/dados","Juntos",["/cine","/juegos","/dados","/ruleta","/retos","/trivia","/diversion"]],
];
const wait = async (page, route) => {
  await page.waitForURL(url=>url.pathname===route);
  await page.locator("main[data-screen]").waitFor();
};
const settle = loc => loc.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));
const openMenu = async (page, area, touch=false) => {
  const trigger=page.getByRole("button",{name:"Secciones de "+area});
  if(touch) await trigger.tap(); else {await trigger.focus();await page.keyboard.press("Enter");}
  const menu=page.locator(".feature-sections-menu");
  await menu.waitFor({state:"visible"}); await settle(menu);
  return {trigger,menu};
};
async function checkMenu(page,menu,expected,route,dpr) {
  const data=await menu.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,sw:el.scrollWidth,cw:el.clientWidth,width:innerWidth,height:innerHeight,dpr:devicePixelRatio,
      items:[...el.querySelectorAll("[role=menuitem]")].map(x=>({path:new URL(x.href).pathname,current:x.getAttribute("aria-current"),height:x.getBoundingClientRect().height,text:x.textContent.trim()}))};
  });
  assert.equal(data.dpr,dpr); assert(data.x>=-1&&data.y>=-1&&data.right<=data.width+1&&data.bottom<=data.height+1&&data.sw<=data.cw+1,JSON.stringify(data));
  assert.deepEqual(data.items.map(x=>x.path),expected);
  assert.deepEqual(data.items.filter(x=>x.current==="page").map(x=>x.path),[route.startsWith("/notas/")?"/notas":route]);
  assert(data.items.every(x=>x.height>=44&&x.text.length),JSON.stringify(data));
  return data;
}
(async()=>{
  fs.mkdirSync(output,{recursive:true});
  assert(new URL(app).hostname==="127.0.0.1"&&new URL(backend).hostname==="127.0.0.1");
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,args:["--mute-audio","--disable-background-networking","--disable-features=MediaRouter"]});
  const routeSynthetic = async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if (u.origin === app) {
      if (!["GET", "HEAD"].includes(req.method())) {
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
    if (u.pathname === "/auth/v1/token") {
      const data = req.postDataJSON();
      if (data?.email)
        who = Math.max(
          0,
          users.findIndex((u) => u.email === data.email),
        );
      return route.fulfill({ json: sessions[who], headers });
    }
    if (u.pathname === "/auth/v1/user") return route.fulfill({ json: users[who], headers });
    if (u.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers });
    if (u.pathname.endsWith("/rpc/ne_chat_history_v1"))
      return route.fulfill({
        json: mockHistory(sampleMessages(users[who], ids[1 - who]), req.postDataJSON()),
        headers,
      });
    if (u.pathname.includes("/rpc/")) {
      // Match only read RPCs used on these routes; any additional mutation fails.
      if (["/rest/v1/rpc/ne_chat_history_v1"].includes(u.pathname)) return route.fulfill({ json: null, headers });
      writes.push(req.method() + " " + u.pathname);
      return route.fulfill({ json: null, headers });
    }
    if (req.method() === "HEAD") return route.fulfill({ status: 200, headers, body: "" });
    if (req.method() === "DELETE" && u.pathname === "/rest/v1/chat_messages") {
      const owner = u.searchParams.get("user_id"),
        expiry = u.searchParams.get("expires_at"),
        cutoff = expiry?.startsWith("lt.") ? expiry.slice(3) : "";
      const keys = [...u.searchParams.keys()].sort(),
        stamp = Date.parse(cutoff),
        now = Date.now();
      let from = "";
      try {
        from = new URL(req.frame().url()).pathname;
      } catch {}
      if (
        from === "/cerca" &&
        owner === "eq." + ids[who] &&
        keys.join(",") === "expires_at,user_id" &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(cutoff) &&
        Number.isFinite(stamp) &&
        stamp <= now &&
        now - stamp < 60000
      ) {
        expiryCleanup.push({
          method: req.method(),
          path: u.pathname,
          owner: ids[who],
          cutoff,
          observedAt: new Date(now).toISOString(),
          route: from,
          forwarded: false,
        });
        return route.fulfill({ json: [], headers });
      }
    }
    if (req.method() !== "GET") {
      writes.push(req.method() + " " + u.pathname);
      return route.fulfill({ json: [], headers });
    }
    const tab = u.pathname.split("/").pop();
    let data =
      tab === "profiles"
        ? profiles
        : tab === "couple_members"
          ? ids.map((id, i) => ({ id: i === 0 ? "44444444-4444-4444-8444-444444444441" : "44444444-4444-4444-8444-444444444442", couple_id: "33333333-3333-4333-8333-333333333333", user_id: id }))
          : tab === "couples"
            ? [{ id: "33333333-3333-4333-8333-333333333333", code: "synthetic", created_by: ids[0] }]
            : [];
    if (tab === "notes")
      data = [
        {
          id: "44444444-4444-4444-8444-444444444444",
          user_id: ids[who],
          title: "Nota sintética nocturna",
          content: "Contenido sintético no privado",
          category: "general",
          created_at: "2026-01-01T12:00:00Z",
          updated_at: "2026-01-01T12:00:00Z",
          is_archived: false,
        },
      ];
    if (tab === "events")
      data = [
        {
          id: "55555555-5555-4555-8555-555555555555",
          user_id: ids[who],
          title: "Cita sintética nocturna",
          date: "2026-12-29",
          time: "12:00:00",
          category: "cita",
          created_at: "2026-12-28T12:00:00Z",
        },
      ];
    if (tab === "couple_tasks")
      data = [
        {
          id: "a1111111-1111-4111-8111-111111111111",
          user_id: ids[who],
          title: "Pendiente sintético de diseño",
          category: "casa",
          assigned_to: ids[who],
          due_date: null,
          is_done: false,
          done_by: null,
          done_at: null,
          created_at: "2026-01-01T12:00:00Z",
          updated_at: "2026-01-01T12:00:00Z",
        },
      ];
    if (tab === "profiles" && u.searchParams.has("id"))
      data = data.filter((p) => u.searchParams.get("id").includes(p.id));
    return route.fulfill({
      json: (req.headers().accept || "").includes("vnd.pgrst.object") ? (data[0] ?? null) : data,
      headers,
    });
  };

  const record=async(name,fn)=>{try{await fn();results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:String(e.stack||e)});}console.log(JSON.stringify(results.at(-1)));};
  try {
    for(const spec of [
      {width:390,height:844,dpr:3,touch:true,night:false,text:100},
      {width:280,height:640,dpr:4,touch:true,night:true,text:200},
      {width:320,height:720,dpr:3,touch:true,night:false,text:200},
      {width:568,height:320,dpr:2,touch:true,night:true,text:100},
      {width:768,height:1024,dpr:2,touch:true,night:false,text:100},
      {width:1366,height:900,dpr:1,touch:false,night:true,text:100}
    ]) {
      const ctx=await browser.newContext({viewport:{width:spec.width,height:spec.height},deviceScaleFactor:spec.dpr,hasTouch:spec.touch,serviceWorkers:"block",permissions:[]});
      await ctx.route("**/*",routeSynthetic);
      const p=await ctx.newPage();p.setDefaultTimeout(12000);p.on("pageerror",e=>errors.push(e.message));
      try{
        await login(p,0);
        if(spec.night){await p.goto(app+"/ajustes");await p.getByRole("group",{name:"Tema de color"}).getByRole("button",{name:"Noche",exact:true}).click();await p.getByRole("button",{name:"Aplicar",exact:true}).click();await p.waitForFunction(()=>document.documentElement.dataset.neScheme==="dark");}
        const textScale=async()=>{if(spec.text===200)await p.addStyleTag({content:"html{font-size:200%!important}"});};
        for(const [route,area,expected] of menus){
          await record(spec.width+" "+route+" grouped menu and viewport",async()=>{
            await p.goto(app+route);await wait(p,route);await textScale();
            const {trigger,menu}=await openMenu(p,area,spec.touch);
            await checkMenu(p,menu,expected,route,spec.dpr);
            const nav=await p.locator(".area-nav").evaluate(el=>{
              const r=el.getBoundingClientRect();return {x:r.x,right:r.right,top:r.top,bottom:r.bottom,w:innerWidth,h:innerHeight,doc:document.documentElement.scrollWidth,links:[...el.querySelectorAll("a")].map(a=>{const r=a.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})};
            });
            assert(nav.x>=-1&&nav.right<=nav.w+1&&nav.top>=-1&&nav.bottom<=nav.h+1&&nav.doc<=nav.w+1,JSON.stringify(nav));
            assert(nav.links.length===5&&nav.links.every(x=>x.w>=43&&x.h>=43),JSON.stringify(nav));
            if(route==="/mensajes")await p.screenshot({path:path.join(output,`${spec.width}-${spec.text}-menu.png`)});
            await p.keyboard.press("Escape");await menu.waitFor({state:"hidden"});assert(await trigger.evaluate(e=>document.activeElement===e));
          });
        }
        await record(spec.width+" deep link, keyboard selection, and browser back/forward",async()=>{
          const deep="/notas/44444444-4444-4444-8444-444444444444";
          await p.goto(app+deep);await wait(p,deep);await textScale();
          const {menu}=await openMenu(p,"Recuerdos");await checkMenu(p,menu,menus[1][2],deep,spec.dpr);
          await menu.getByRole("menuitem",{name:"Galería",exact:true}).focus();await p.keyboard.press("Enter");await wait(p,"/galeria");
          await p.goBack();await wait(p,deep);await p.goForward();await wait(p,"/galeria");
          assert.equal(await p.locator(".feature-sections-menu").count(),0);
        });
        await record(spec.width+" skip link focus, no modified browser history",async()=>{
          await p.goto(app+"/panel");await wait(p,"/panel");await textScale();
          await p.keyboard.press("Tab");
          assert(await p.locator(".shell-skip-link").evaluate(e=>document.activeElement===e));
          await p.keyboard.press("Enter");
          assert(await p.locator("#contenido-principal").evaluate(e=>document.activeElement===e));
          assert.equal(new URL(p.url()).hash,"");
          await p.screenshot({path:path.join(output,`${spec.width}-${spec.text}-dock.png`)});
        });
        if(spec.width===768)await record("tablet centered dock and reduced motion",async()=>{
          await p.emulateMedia({reducedMotion:"reduce"});
          const v=await p.locator(".area-nav").evaluate(el=>{const r=el.getBoundingClientRect();return {mid:r.x+r.width/2,view:innerWidth,width:r.width,transition:getComputedStyle(el.querySelector(".area-nav-list"),"::before").transitionDuration}});
          assert(Math.abs(v.mid-v.view/2)<=1&&v.width<=540,JSON.stringify(v));assert(v.transition.split(",").every(x=>parseFloat(x)===0));
          await p.emulateMedia({forcedColors:"active"});
          await p.goto(app+"/dados");await wait(p,"/dados");const {menu}=await openMenu(p,"Juntos");await checkMenu(p,menu,menus[3][2],"/dados",spec.dpr);
          await p.screenshot({path:path.join(output,"768-forced-menu.png")});
        });
      }finally{await ctx.close();}
    }
  }finally{await browser.close();fs.writeFileSync(path.join(output,"navigation-results.json"),JSON.stringify({results,errors,writes,blocked,expiryCleanup},null,2));}
  console.log("SUMMARY",results.filter(x=>x.pass).length,results.filter(x=>!x.pass).length,"pageerrors",errors.length,"unexpected writes",writes.length,"blocked",blocked.length);
  if(results.some(x=>!x.pass)||errors.length||writes.length||blocked.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exit(1)});
