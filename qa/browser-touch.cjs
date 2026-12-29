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
    viewport: { width: Number(process.env.QA_WIDTH), height: Number(process.env.QA_HEIGHT) },
    deviceScaleFactor: Number(process.env.QA_DPR),
    isMobile: Number(process.env.QA_WIDTH) < 1000,
    hasTouch: Number(process.env.QA_WIDTH) < 1000,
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

  const w = Number(process.env.QA_WIDTH),
    h = Number(process.env.QA_HEIGHT),
    dpr = Number(process.env.QA_DPR);
  for (const r of ["panel", "mensajes", "galeria"]) {
    await page.goto(app + "/" + r);
    await page.locator("main[data-screen=" + r + "]").waitFor();
    await page.waitForTimeout(450);
    if (r === "mensajes" && h === 320)
      await page.locator(".chat-composer").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, "touch-" + w + "-" + r + ".png"), scale: "css" });
    const info = await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
      dpr: devicePixelRatio,
      coarse: matchMedia("(pointer: coarse)").matches,
      blur: getComputedStyle(document.querySelector(".glass-header")).backdropFilter,
      nav: document.querySelector(".area-nav").getBoundingClientRect().toJSON(),
      main: document.querySelector("main").getBoundingClientRect().toJSON(),
      composer: document.querySelector(".chat-composer")?.getBoundingClientRect().toJSON(),
    }));
    console.log(JSON.stringify({ w, r, ...info }));
    if (info.width !== w || info.dpr !== dpr || info.coarse !== w < 1000)
      throw Error("incorrect emulation");
    if (
      r === "mensajes" &&
      h === 320 &&
      !(info.composer.x > info.nav.right && info.composer.bottom <= h + 2)
    )
      throw Error("landscape controls not reachable");
  }
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
