const {mockHistory,sampleMessages}=require("./aurora-chat/mock-history.cjs");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("fs");
const path = require("path");
const out = process.env.QA_OUTPUT_DIR || __dirname;
fs.mkdirSync(out, { recursive: true });
const app = process.env.QA_APP_URL || "http://127.0.0.1:18764";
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
  results = [];
const routes = [
  "panel",
  "nosotros",
  "recuerdos",
  "planes",
  "juntos",
  "mundo",
  "mensajes",
  "conexion",
  "cartas",
  "cupones",
  "cumplidos",
  "sorpresas",
  "dedicatorias",
  "libros",
  "rituales",
  "cuidarnos",
  "promesas",
  "calendario",
  "cerca",
  "metas",
  "tareas",
  "deseos",
  "lugares",
  "recetas",
  "pelis",
  "notas",
  "galeria",
  "videos",
  "diario",
  "canciones",
  "capsulas",
  "libro",
  "estadisticas",
  "juegos",
  "dados",
  "ruleta",
  "retos",
  "diversion",
  "trivia",
  "ajustes",
  "cine",
  "consejero",
  "consejero/qa",
  "citas",
  "fotos",
  "notas/44444444-4444-4444-8444-444444444444",
];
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
  await ctx.route("**/*", async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if (u.origin === app) {
      if (req.method() !== "GET" && req.method() !== "HEAD") {
        blocked.push("local non-GET " + u.pathname);
        return route.fulfill({ status: 200, json: { sent: 0 } });
      }
      return route.continue();
    }
    if (u.origin !== (process.env.QA_BACKEND_URL || "http://127.0.0.1:18765")) {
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

    if(u.pathname.endsWith("/rpc/ne_chat_history_v1")) return route.fulfill({status:200,headers,json:mockHistory(sampleMessages(user,partner),req.postDataJSON())});
    if (u.pathname.includes("/rpc/")) return route.fulfill({ status: 200, headers, json: null });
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
    const tab = u.pathname.split("/").pop();
    let data = [];
    if (tab === "profiles")
      data = u.searchParams.has("id")
        ? profiles.filter((p) => u.searchParams.get("id").includes(p.id))
        : profiles;
    if (tab === "couple_members")
      data = [
        { id: "44444444-4444-4444-8444-444444444441", couple_id: couple, user_id: user.id },
        { id: "44444444-4444-4444-8444-444444444442", couple_id: couple, user_id: partner },
      ];
    if (tab === "couples") data = [{ id: couple, code: "synthetic", created_by: user.id }];
    if (tab === "private_messages")
      data = [
        {
          id: "77777777-7777-4777-8777-777777777777",
          user_id: partner,
          content: "¿Ya tienes un plan para este fin de semana?",
          reply_to: null,
          read_at: "2026-12-27T20:00:00Z",
          created_at: "2026-12-27T19:58:00Z",
        },
        {
          id: "88888888-8888-4888-8888-888888888888",
          user_id: user.id,
          content: "Sí, tengo una idea para los dos.",
          reply_to: null,
          read_at: null,
          created_at: "2026-12-27T20:00:00Z",
        },
      ];
    if (tab === "private_message_reactions") data = [];
    if (tab === "photos")
      data = [
        {
          id: "99999999-9999-4999-8999-999999999999",
          user_id: user.id,
          file_path: "qa-image.jpg",
          caption: "Imagen de laboratorio",
          is_favorite: true,
          album_id: null,
          created_at: "2026-12-27T19:00:00Z",
        },
      ];
    if (tab === "notes" && !u.searchParams.has("id"))
      data = [
        {
          id: "44444444-4444-4444-8444-444444444444",
          user_id: user.id,
          title: "Una nota de laboratorio",
          content: "Texto ficticio para verificar el lector.",
          category: "general",
          created_at: "2026-12-27T19:00:00Z",
          is_archived: false,
        },
      ];
    if (tab === "notes" && u.searchParams.has("id"))
      data = [
        {
          id: "44444444-4444-4444-8444-444444444444",
          user_id: user.id,
          title: "Una nota de laboratorio",
          content: "Texto ficticio para verificar el lector.",
          category: "general",
          created_at: "2026-12-27T19:00:00Z",
          is_archived: false,
        },
      ];
    if (req.method() !== "GET" && req.method() !== "HEAD") {
      writes.push(req.method() + " " + tab);
      let body;
      try {
        body = req.postDataJSON();
      } catch {}
      data = Array.isArray(body)
        ? body
        : body
          ? [{ id: "44444444-4444-4444-8444-444444444444", ...body }]
          : [];
    }
    headers["content-range"]=data.length?`0-${data.length-1}/${data.length}`:"*/0";
    if (req.method() === "HEAD") return route.fulfill({ status: 200, headers, body: "" });
    const single = (req.headers().accept || "").includes("vnd.pgrst.object");
    return route.fulfill({ status: 200, headers, json: single ? data[0] || null : data });
  });
  const page = await ctx.newPage();
  const initialMedia = await ctx.newCDPSession(page);
  await initialMedia.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-transparency", value: "no-preference" }],
  });
  page.on("pageerror", (e) =>
    errors.push({ url: page.url().replace(app, ""), message: e.message.slice(0, 300) }),
  );
  async function test(name, fn) {
    try {
      await fn();
      results.push({ name, success: true });
    } catch (e) {
      results.push({ name, success: false, detail: e.message.slice(0, 350) });
    }
    console.log(JSON.stringify(results.at(-1)));
  }
  await test("Sesión sintética", async () => {
    await page.goto(app + "/auth");
    await page.locator("#li-email").fill(user.email);
    await page.locator("#li-pass").fill("Synthetic1234!");
    await page
      .locator("form")
      .filter({ has: page.locator("#li-email") })
      .locator("button[type=submit]")
      .click();
    await page.waitForURL("**/panel");
    await page.locator('main[data-screen="panel"]').waitFor();
  });

  const active = routes.filter(
    (r) => !["mundo", "consejero", "consejero/qa", "citas", "fotos"].includes(r),
  );
  const configuredSizes = process.env.QA_CHAT_DOCK_ONLY ? [[280,640,4,2],[320,720,3,2],[390,844,3,1],[568,320,3,1],[768,1024,2,2],[1366,900,1,1]] : process.env.QA_TEXT_ONLY ? [[320,720,3,2]] : [
    [280, 640, 3, 1],
    [320, 720, 4, 1.25],
    [360, 780, 3, 1],
    [412, 892, 2.625, 1],
    [568, 320, 3, 1],
    [768, 1024, 2, 1],
    [1366, 900, 1, 1],
    [1920, 1080, 1, 1],
  ];
  // Optional split by viewport to run identical checks in fresh browser contexts.
  const sizes = configuredSizes.filter(([width]) =>
    !process.env.QA_WIDTHS || process.env.QA_WIDTHS.split(",").includes(String(width)),
  );
  if (!sizes.length) throw new Error("QA_WIDTHS does not match a configured viewport");
  const metrics = [];
  const cdp = await ctx.newCDPSession(page);
  for (const [width, height, dpr, fontScale] of sizes) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: dpr,
      mobile: width < 1000,
      screenWidth: width,
      screenHeight: height,
    });
    for (const r of active) {
      if((process.env.QA_CHAT_DOCK_ONLY||process.env.QA_CHAT_MATRIX)&&r!=="mensajes")continue;
      if (
        process.env.QA_FOCUS &&
        ![
          "panel",
          "nosotros",
          "recuerdos",
          "planes",
          "juntos",
          "mensajes",
          "galeria",
          "conexion",
          "calendario",
          "metas",
          "mundo",
          "ajustes",
          "trivia",
        ].includes(r)
      )
        continue;
      await test(width + "@" + dpr + " font " + fontScale + " /" + r, async () => {
        await page.goto(app + "/" + r, { waitUntil: "domcontentloaded", timeout: 12000 });
        const key = r.startsWith("notas/") ? "nota" : r;
        await page.locator('main[data-screen="' + key + '"]').waitFor({ timeout: 12000 });
        if (fontScale !== 1)
          await page.addStyleTag({
            content: "html{font-size:" + fontScale * 100 + "%!important;}",
          });
        await page.waitForTimeout(300);
        const m = await page.evaluate(() => {
          const width = document.documentElement.clientWidth,
            main = document.querySelector("main"),
            nav = document.querySelector(".area-nav");
          const rect = (e) => {
            const r = e.getBoundingClientRect();
            return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
          };
          const mr = rect(main),
            nr = rect(nav);
          const isScroller = (e) => {
            for (let a = e.parentElement; a && a !== main; a = a.parentElement) {
              const x = getComputedStyle(a).overflowX;
              if (x === "auto" || x === "scroll" || x === "hidden" || x === "clip") return true;
            }
            return false;
          };
          const overflow = [...main.querySelectorAll("button,a[href],input,select,textarea")]
            .filter((e) => {
              const t = rect(e),
                cs = getComputedStyle(e);
              return (
                t.w > 0 &&
                t.h > 0 &&
                cs.visibility !== "hidden" &&
                !isScroller(e) &&
                (t.right > width + 2 || t.x < -2)
              );
            })
            .map((e) => ({
              tag: e.tagName,
              c: e.className?.toString().slice(0, 70),
              txt: (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 45),
              rect: rect(e),
            }))
            .slice(0, 8);
          const compositor = document.querySelector(".chat-composer");
          return {
            width,
            scale: devicePixelRatio,
            doc: document.documentElement.scrollWidth,
            main: mr,
            nav: nr,
            overflow,
            composer: compositor ? rect(compositor) : null,
            blur: [...document.querySelectorAll("body *")].filter(
              (e) => getComputedStyle(e).backdropFilter !== "none",
            ).length,
            animations: document.getAnimations().length,
          };
        });
        metrics.push({ r, width, height, dpr, fontScale, ...m });
        if (m.width !== width || Math.abs(m.scale - dpr) > 0.001)
          throw Error("Incorrect viewport/DPR emulation");
        if (
          m.doc > m.width + 1 ||
          m.overflow.length ||
          m.nav.right > m.width + 2 ||
          m.main.right > m.width + 2
        )
          throw Error(JSON.stringify(m).slice(0, 340));
        if (r === "mensajes" && m.composer && width >= 540 && height <= 500) {
          await page.locator(".chat-composer").scrollIntoViewIfNeeded();
          const c = await page.locator(".chat-composer").boundingBox(),
            n = await page.locator(".area-nav").boundingBox();
          if (!c || !n || c.x < n.x + n.width - 2 || c.y + c.height > height + 2 || c.y < 0)
            throw Error("Composer not reachable beside rail " + JSON.stringify({ c, n }));
        } else if (
          r === "mensajes" &&
          m.composer &&
          width < 1100 &&
          m.composer.bottom > m.nav.y + 3&&
          !(process.env.QA_CHAT_DOCK_ONLY&&await page.locator(".chat-page").getAttribute("data-chat-layout")==="scroll")
        )
          throw Error("Composer behind navigation " + JSON.stringify(m.composer));
        if(r==="mensajes"&&process.env.QA_CHAT_DOCK_ONLY&&width>=1100){
          if(await page.locator(".chat-page").getAttribute("data-chat-layout")!=="rail")throw Error("Desktop rail changed");
          await page.locator(".chat-composer").scrollIntoViewIfNeeded();
          const c=await page.locator(".chat-composer").boundingBox(),n=await page.locator(".area-nav").boundingBox();
          if(!c||!n||c.x<n.x+n.width-2||c.y<0||c.y+c.height>height+2)throw Error("Desktop composer not reachable alongside rail");
          if(!await page.getByRole("button",{name:"Enviar",exact:true}).isVisible())throw Error("Desktop send control unreachable");
        }
        if(r==="mensajes"&&width<1100&&(process.env.QA_CHAT_DOCK_ONLY||fontScale>=2)&&!(width>=540&&height<=500)){
          const mode=await page.locator(".chat-page").getAttribute("data-chat-layout");
          const geometry=()=>page.evaluate(()=>{const c=document.querySelector(".chat-composer").getBoundingClientRect(),n=document.querySelector(".area-nav").getBoundingClientRect(),pane=document.querySelector(".chat-reading");return {bottom:c.bottom,top:c.top,nav:n.top,pane:pane.clientHeight,scroll:pane.scrollHeight};});
          if(mode==="dock"){
            const initial=await geometry();
            if(initial.bottom>initial.nav+3)throw Error("Measured compositor overlaps dock");
            const reading=page.locator(".chat-reading");
            await reading.evaluate(el=>{el.scrollTop=0;});
            const search=page.getByRole("textbox",{name:"Buscar mensajes"});await search.focus();
            await page.locator(".chat-thread").scrollIntoViewIfNeeded();
            const after=await geometry();
            if(after.bottom>after.nav+3||Math.abs(initial.bottom-after.bottom)>3)throw Error("Composer moved behind dock during reading scroll");
          }else if(mode==="scroll"){
            await page.locator(".chat-composer").evaluate(el=>el.scrollIntoView({block:"end"}));
            const after=await geometry();if(after.bottom>after.nav+3||after.top<0)throw Error("Scroll fallback does not reach compositor");
          }else throw Error("Horizontal dock measurement missing");
          if(process.env.QA_CHAT_DOCK_ONLY&&width===320&&fontScale===2){
            // Simulated visual keyboard shrink and restore; no actual IME or
            // personal content. Composer must remain reachable via safe flow.
            await cdp.send("Emulation.setDeviceMetricsOverride",{width,height:340,deviceScaleFactor:dpr,mobile:true,screenWidth:width,screenHeight:340});
            await page.locator('.chat-page[data-chat-layout="scroll"]').waitFor();
            await page.locator(".chat-composer").evaluate(el=>el.scrollIntoView({block:"end"}));
            const short=await geometry();if(short.bottom>short.nav+3||short.top<0)throw Error("Keyboard shrink hides Composer");
            await cdp.send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:dpr,mobile:true,screenWidth:width,screenHeight:height});
            await page.evaluate(()=>window.scrollTo(0,0));
            await page.locator('.chat-page[data-chat-layout="dock"]').waitFor();
            const restored=await geometry();if(restored.bottom>restored.nav+3)throw Error("Keyboard recovery overlap");
          }
        }
      });
    }
  }
  const frames = [];
  for (let i = 0; i < 3; i++) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 3,
      mobile: true,
      screenWidth: 390,
      screenHeight: 844,
    });
    await page.goto(app + "/panel");
    await page.locator("main[data-screen=panel]").waitFor();
    await page.waitForTimeout(350);
    const run = page.evaluate(
      () =>
        new Promise((resolve) => {
          const start = performance.now();
          let prev = start;
          const ds = [];
          function frame(now) {
            ds.push(now - prev);
            prev = now;
            if (now - start < 1000) requestAnimationFrame(frame);
            else resolve(ds.slice(1));
          }
          requestAnimationFrame(frame);
        }),
    );
    await page
      .getByRole("navigation", { name: "Navegación principal" })
      .getByRole("link", { name: "Nosotros" })
      .click();
    await page.waitForURL("**/nosotros");
    const ds = await run;
    const sorted = [...ds].sort((a, b) => a - b);
    frames.push({
      count: ds.length,
      p95: sorted[Math.floor(sorted.length * 0.95)],
      long: ds.filter((x) => x > 25).length,
    });
  }
  await browser.close();
  fs.writeFileSync(
    path.join(out, "responsive-results.json"),
    JSON.stringify(
      { results, metrics, frames, pageErrors: errors, requests: reqs.length },
      null,
      2,
    ),
  );
  console.log(
    "SUMMARY",
    results.filter((r) => r.success).length,
    results.filter((r) => !r.success).length,
    "pageerrors",
    errors.length,
    JSON.stringify(frames),
  );
  if (results.some((r) => !r.success) || errors.length) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
