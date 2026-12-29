/* Three requested panel hero visual fixes: actual app, synthetic local fixture only. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const out = process.env.QA_OUTPUT_DIR || "/tmp/qa-panel-hero";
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
let photoEnabled=true;
const signRequests=[];
const syntheticPath="photos/11111111-1111-4111-8111-111111111111/qa-synthetic-cover.svg";
const syntheticCover='<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500" viewBox="0 0 400 500"><rect width="400" height="500" fill="#d9d3ed"/><circle cx="190" cy="180" r="95" fill="#b4d7e3"/><path d="M0 340L180 210 400 350V500H0Z" fill="#435b7d"/><circle cx="310" cy="90" r="40" fill="#f1d3a4"/></svg>';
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
  anniversary_date: new Date(Date.now()-552*86400000).toISOString().slice(0,10),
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
    if (u.pathname === "/storage/v1/object/sign/media/"+syntheticPath && req.method()==="POST") {
      signRequests.push(u.pathname);
      return route.fulfill({json:{signedURL:"/object/sign/media/"+syntheticPath+"?token=synthetic"},headers});
    }
    if (u.pathname === "/storage/v1/object/sign/media/"+syntheticPath && req.method()==="GET" && u.searchParams.get("token")==="synthetic")
      return route.fulfill({status:200,headers:{...headers,"content-type":"image/svg+xml"},body:syntheticCover});
    if (u.pathname.includes("/rpc/")) { writes.push(req.method()+" "+u.pathname); return route.fulfill({json:null,headers}); }
    const tab = u.pathname.split("/").pop();
    if (req.method() === "HEAD") return route.fulfill({ status: 200, headers, body: "" });
    if (req.method() !== "GET") {
      writes.push(req.method() + " " + u.pathname);
      return route.fulfill({ json: [], headers });
    }
    reads.push(tab);
    let data = fixtures[tab] ?? [];
    if (tab === "photos") data=photoEnabled?[{id:"99999999-9999-4999-8999-999999999999",user_id:ids[0],caption:"Composición geométrica sintética",file_path:syntheticPath,created_at:today.toISOString()}]:[];
    if (tab === "profiles")
      data = u.searchParams.has("id")
        ? profiles.filter((p) => u.searchParams.get("id").includes(p.id))
        : profiles;
    if (tab === "couple_members")
      data = ids.map((id) => ({ couple_id: "couple-fake", user_id: id }));
    if (tab === "couples") data = [{ id: "couple-fake", code: "synthetic", created_by: ids[0] }];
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

const expectedQuotes=JSON.parse("["+fs.readFileSync(path.join(__dirname,"../src/lib/content.ts"),"utf8").match(/ROMANTIC_QUOTES: string\[\] = \[([\s\S]*?)\];/)[1].trim().replace(/,\s*$/,"")+"]");
const quoteOfDay=()=>expectedQuotes[Math.floor(Date.now()/86400000)%expectedQuotes.length];
const near=(a,b,tolerance=1.5)=>Math.abs(a-b)<=tolerance;
const rgb=s=>s.match(/[\d.]+/g).slice(0,3).map(Number);
const contrast=(a,b)=>{
  const lum=c=>rgb(c).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
  const [x,y]=[lum(a),lum(b)].sort((x,y)=>y-x);return (x+.05)/(y+.05);
};
async function geometry(page,spec){
  await page.locator(".lumen-elapsed-number").waitFor();
  await page.evaluate(()=>document.fonts.ready);
  if(spec.photo)await page.waitForFunction(()=>{const img=document.querySelector(".glass-hero-art.has-photo img");return img?.complete&&img.naturalWidth===400;});
  const hero=page.locator(".glass-panel-hero");
  await hero.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).filter(a=>a.effect?.getTiming()?.iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
  const g=await hero.evaluate(el=>{
    const $=s=>el.querySelector(s), rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height};},style=e=>getComputedStyle(e);
    const row=$(".glass-hero-row"),copy=$(".glass-hero-copy"),num=$(".lumen-elapsed-number"),unit=$(".lumen-elapsed-unit"),clock=$(".lumen-clock"),q=$(".hero-quote"),art=$(".glass-hero-art"),img=$(".glass-cover");
    const cells=[...clock.children].map(c=>({rect:rect(c),b:rect(c.querySelector("b")),small:rect(c.querySelector("small")),scroll:c.scrollWidth,client:c.clientWidth}));
    const rs=style(el),ns=style(num),us=style(unit),qs=style(q),as=style(art);
    const marks=[...q.querySelectorAll(".hero-quote-mark")].map(m=>({hidden:m.getAttribute("aria-hidden"),color:style(m).color}));
    return {view:innerWidth,dpr:devicePixelRatio,doc:document.documentElement.scrollWidth,hero:rect(el),row:rect(row),copy:rect(copy),clock:rect(clock),cells,num:rect(num),unit:rect(unit),numFont:ns.fontFamily,numSize:parseFloat(ns.fontSize),unitFont:us.fontFamily,unitSize:parseFloat(us.fontSize),numColor:ns.color,unitColor:us.color,
      count:num.textContent.trim(),label:unit.textContent.trim(),clockLabel:clock.getAttribute("aria-label"),quote:rect(q),quoteText:$(".hero-quote-text").textContent,quoteAlign:qs.textAlign,quoteColor:qs.color,marks,heroColor:rs.color,
      panel:style(document.documentElement).getPropertyValue("--ne-visual-panel").trim(),canvas:style(document.documentElement).getPropertyValue("--ne-visual-canvas").trim(),
      art:rect(art),artDisplay:as.display,artWidth:parseFloat(as.width),artHeight:parseFloat(as.height),artTransform:as.transform,objectFit:img?style(img).objectFit:null,artSrc:img?.src||null,
      reduced:matchMedia("(prefers-reduced-motion:reduce)").matches,heroAnimation:rs.animationName};
  });
  assert.equal(g.dpr,spec.dpr);assert.equal(g.view,spec.width);assert(g.doc<=g.view+1,JSON.stringify(g));
  assert.equal(g.count,"552");assert.equal(g.label,"días juntos");
  assert(g.numFont.includes("Fraunces")&&g.unitFont.includes("Figtree")&&g.numSize>g.unitSize*1.5,JSON.stringify(g));
  assert(g.clockLabel.includes("horas")&&g.clockLabel.includes("minutos")&&g.clockLabel.includes("segundos"));
  assert(near(g.clock.x,g.copy.x)&&near(g.clock.right,g.copy.right),JSON.stringify(g));
  assert.equal(g.cells.length,3);
  assert(g.cells.every(c=>near(c.rect.w,g.cells[0].rect.w)&&c.scroll<=c.client+1&&c.b.x>=c.rect.x-1&&c.b.right<=c.rect.right+1&&c.small.x>=c.rect.x-1&&c.small.right<=c.rect.right+1),JSON.stringify(g.cells));
  assert(near(g.cells[0].rect.x,g.clock.x)&&near(g.cells[2].rect.right,g.clock.right),JSON.stringify(g));
  assert(g.quote.y>=g.row.bottom-1&&near(g.quote.x,g.row.x)&&near(g.quote.right,g.row.right)&&g.quoteAlign==="center",JSON.stringify(g));
  assert.equal(g.quoteText,quoteOfDay());assert(g.marks.length===2&&g.marks.every(x=>x.hidden==="true"));
  // Existing semantic text remains AA on both palette endpoints (not just gold decoration).
  for(const hex of [g.panel,g.canvas]){
    assert(/^#[a-fA-F0-9]{6}$/.test(hex),hex);
    const bg="rgb("+[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)).join(",")+")";
    for(const ink of [g.numColor,g.unitColor,g.quoteColor]) assert(contrast(ink,bg)>=4.5,JSON.stringify({ink,bg,ratio:contrast(ink,bg)}));
  }
  if(spec.photo){
    assert(g.artDisplay!=="none"&&g.artSrc.includes("qa-synthetic-cover.svg")&&g.objectFit==="cover",JSON.stringify(g));
    if(spec.width>359)assert(g.art.x>=g.copy.right-6&&near(g.artHeight/g.artWidth,1.25,.05),JSON.stringify(g));
    else assert(g.art.y>=g.copy.bottom-1&&near(g.art.w,g.row.w)&&near(g.art.h,94),JSON.stringify(g));
  }else assert.equal(g.artSrc,null);
  if(spec.reduced)assert(g.reduced&&g.heroAnimation==="none",JSON.stringify(g));
  await hero.scrollIntoViewIfNeeded(); await hero.screenshot({path:path.join(out,`${spec.width}-dpr${spec.dpr}-text${spec.text}-${spec.night?"night":"day"}-${spec.photo?"cover":"no-cover"}.png`)});
  return g;
}
(async()=>{
  assert(new URL(app).hostname==="127.0.0.1"&&new URL(backend).hostname==="127.0.0.1");
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,args:["--mute-audio","--disable-background-networking","--disable-features=MediaRouter"]});
  const audit=[];
  try{
    for(const spec of [
      {width:280,height:640,dpr:4,text:100,night:false,photo:true},
      {width:320,height:720,dpr:3,text:200,night:true,photo:true,reduced:true},
      {width:360,height:780,dpr:3,text:200,night:false,photo:true},
      {width:390,height:844,dpr:3,text:200,night:true,photo:true},
      {width:702,height:556,dpr:1,text:100,night:false,photo:true},
      {width:702,height:556,dpr:1,text:100,night:true,photo:true},
      {width:768,height:1024,dpr:2,text:100,night:false,photo:true},
      {width:1366,height:900,dpr:1,text:100,night:true,photo:true,reduced:true},
      {width:390,height:844,dpr:3,text:100,night:false,photo:false},
    ]){
      photoEnabled=spec.photo;
      const {ctx,page,user}=await createContext(browser,0,null,{viewport:{width:spec.width,height:spec.height},deviceScaleFactor:spec.dpr,hasTouch:spec.width<500,timezoneId:"UTC",reducedMotion:spec.reduced?"reduce":"no-preference"});
      try{await test(JSON.stringify(spec),async()=>{
        await login(page,user);
        if(spec.night){
          await page.goto(app+"/ajustes");
          await page.getByRole("group",{name:"Tema de color"}).getByRole("button",{name:"Noche",exact:true}).click();
          await page.getByRole("button",{name:"Aplicar",exact:true}).click();
          await page.waitForFunction(()=>document.documentElement.dataset.neScheme==="dark");
          await page.goto(app+"/panel");await page.locator(".glass-panel-hero").waitFor();
        }
        if(spec.text===200)await page.addStyleTag({content:"html{font-size:200%!important}"});
        audit.push({spec,geometry:await geometry(page,spec)});
      });}finally{await ctx.close();}
    }
  }finally{
    await browser.close();
    fs.writeFileSync(path.join(out,"hero-results.json"),JSON.stringify({results,errors,writes,blocked,signRequests,audit},null,2));
  }
  console.log("SUMMARY",results.filter(x=>x.pass).length,results.filter(x=>!x.pass).length,"errors",errors.length,"writes",writes.length,"blocked",blocked.length,"synthetic sign requests",signRequests.length);
  if(results.some(x=>!x.pass)||errors.length||writes.length||blocked.length||!signRequests.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exit(1)});
